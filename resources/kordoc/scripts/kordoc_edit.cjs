#!/usr/bin/env node
"use strict";

/**
 * Kordoc document-operation bridge for HOP-Claw.
 *
 * Reads one JSON payload on stdin:
 *   { path, output?, operations: [...] }        → apply operations
 *   { path, inspect: "cells" }                   → dump table/cell inventory
 *
 * Design:
 * - Parsing/inspection, blank HWPX creation, and common text/cell/paragraph
 *   edits run on Kordoc's library API (parse → IR edit → blocksToMarkdown →
 *   patchHwpx / patchHwp), which keeps Kordoc's verified round-trip patcher as
 *   the primary engine.
 * - Kordoc's patch API intentionally does not cover granular table/layout ops
 *   (cell styling, merges, widths, images, etc.). Those operations are
 *   delegated to the repository's retained OWPML/rhwp compatibility modules
 *   (`hwpx_xml_ops.mjs`, `hwp_xml_ops.mjs`) so the existing app features keep
 *   working. Every delegated op is applied against the current bytes in a
 *   temporary file and the result is read back, so mixed batches stay atomic.
 * - If a Kordoc-native attempt is skipped (e.g. Kordoc cannot add a paragraph
 *   to a document without a body paragraph template), the op transparently
 *   falls back to the compatibility module.
 */

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const {
  loadKordoc,
  parseForLayout,
  collectFlatTables,
  dumpCells,
  writeStdoutJson,
} = require("./lib/kordoc.cjs");

const SCRIPTS_DIR = __dirname;
const BLANK_HWP_TEMPLATE = path.resolve(SCRIPTS_DIR, "..", "templates", "blank.hwp");
const HWPX_XML_OPS = path.join(SCRIPTS_DIR, "hwpx_xml_ops.mjs");
const HWP_XML_OPS = path.join(SCRIPTS_DIR, "hwp_xml_ops.mjs");

const NATIVE_OP_TYPES = new Set([
  "set_cell_text",
  "replace_text",
  "set_paragraph_text",
  "append_paragraph",
  "append_heading",
  "insert_table_row",
  "append_table_row",
  "delete_table_row",
  "place_seal",
]);

function fail(message, extra = {}) {
  writeStdoutJson({ ok: false, status: "error", engine: "kordoc", error: String(message), ...extra });
  process.exit(1);
}

function num(value, fallback) {
  if (value === undefined || value === null) return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function fitValueIntoLayout(orig, value) {
  const re = / {2,}/g;
  let best = null;
  let m;
  while ((m = re.exec(orig)) !== null) {
    if (!best || m[0].length > best.len) best = { idx: m.index, len: m[0].length };
  }
  if (!best || best.len < value.length) return value;
  const keep = best.len > value.length ? 1 : 0;
  return orig.slice(0, best.idx + keep) + value + orig.slice(best.idx + keep + value.length);
}

async function patchFromMarkdown(kordoc, bytes, isHwpx, md) {
  const patch = isHwpx
    ? await kordoc.patchHwpx(bytes, md)
    : await kordoc.patchHwp(bytes, md);
  if (!patch || patch.success === false) {
    throw new Error((patch && patch.error) || "Kordoc 패치에 실패했습니다.");
  }
  const skipped = Array.isArray(patch.skipped) ? patch.skipped : [];
  // Any non-partial skip means Kordoc could not fully honour this edit —
  // return null so the caller can delegate to the compatibility module.
  if (skipped.some((s) => !s.partial)) return null;
  if (patch.applied === 0 && skipped.length === 0) {
    return { bytes, info: { applied: 0, noop: true } };
  }
  return {
    bytes: Buffer.from(patch.data),
    info: {
      applied: patch.applied,
      skipped,
      ...(patch.warnings && patch.warnings.length ? { warnings: patch.warnings } : {}),
    },
  };
}

async function applyNativeOp(kordoc, bytes, isHwpx, op) {
  if (!op || typeof op !== "object" || !NATIVE_OP_TYPES.has(op.type)) return null;

  const type = op.type;
  if (type === "place_seal") {
    if (!isHwpx) return null;
    const source = op.source || op.sealImagePath;
    const anchor = op.anchor || op.anchorText;
    if (!source || !anchor) throw new Error("place_seal: anchor/source가 필요합니다.");
    const image = new Uint8Array(fs.readFileSync(source));
    const ext = path.extname(source).replace(/^\./, "").toLowerCase() || "png";
    const result = await kordoc.placeSealHwpx(bytes, [
      { anchor, image, ext, mode: op.mode || "auto" },
    ]);
    if (!result || !result.placed || result.placed.length === 0) return null;
    return {
      bytes: Buffer.from(new Uint8Array(result.buffer)),
      info: { placed: result.placed },
    };
  }

  if (type === "replace_text") {
    const find = op.find !== undefined ? op.find : op.query;
    const replace = op.replace !== undefined ? op.replace : op.replacement;
    if (!find) return null;
    const result = await parseForLayout(kordoc, bytes);
    const md = String(result.markdown || "");
    const nextMd = md.split(String(find)).join(String(replace ?? ""));
    if (nextMd === md) return { bytes, info: { applied: 0, noop: true } };
    return patchFromMarkdown(kordoc, bytes, isHwpx, nextMd);
  }

  if (type === "append_paragraph" || type === "append_heading") {
    const result = await parseForLayout(kordoc, bytes);
    const md = String(result.markdown || "");
    let addition;
    if (type === "append_heading") {
      const level = Math.min(6, Math.max(1, num(op.level, 1)));
      addition = `${"#".repeat(level)} ${String(op.text ?? "")}`;
    } else {
      addition = String(op.text ?? "");
    }
    const nextMd = md.replace(/\s+$/, "") + "\n\n" + addition + "\n";
    return patchFromMarkdown(kordoc, bytes, isHwpx, nextMd);
  }

  // IR-block based edits: parse once, mutate the table/paragraph block, then
  // render Markdown from the IR and invoke Kordoc's round-trip patcher.
  const result = await parseForLayout(kordoc, bytes);
  const blocks = result.blocks || [];
  const flatTables = collectFlatTables(blocks);

  if (type === "set_cell_text") {
    const tableIndex = num(op.table !== undefined ? op.table : op.tableIndex, NaN);
    const row = num(op.row, NaN);
    const col = num(op.col, NaN);
    const t = flatTables[tableIndex];
    if (!t) throw new Error(`set_cell_text: table index ${tableIndex} out of range`);
    const anchor = t.cells.find((c) => c.row === row && c.col === col);
    if (!anchor) {
      // Covered by a merged cell or out of grid — delegate for native error.
      return null;
    }
    const gridCell = t.table.cells[row] && t.table.cells[row][col];
    if (!gridCell) return null;
    let text = String(op.text ?? "");
    if (op.fit) text = fitValueIntoLayout(String(gridCell.text ?? ""), text);
    gridCell.text = text;
    const md = kordoc.blocksToMarkdown(blocks);
    return patchFromMarkdown(kordoc, bytes, isHwpx, md);
  }

  if (type === "set_paragraph_text") {
    let targetBlock = null;
    if (typeof op.target === "string" && op.target.length > 0) {
      targetBlock = blocks.find(
        (b) => b && b.type === "paragraph" && String(b.text || "").includes(op.target)
      );
    }
    if (!targetBlock) {
      const rawIndex = op.index !== undefined ? op.index : op.paraIndex;
      if (rawIndex === -1 || rawIndex === "last" || rawIndex === undefined || rawIndex === null) {
        const paraBlocks = blocks.filter((b) => b && b.type === "paragraph");
        targetBlock = paraBlocks[paraBlocks.length - 1] || null;
      } else {
        const idx = num(rawIndex, NaN);
        if (!Number.isInteger(idx) || idx < 0 || idx >= blocks.length) return null;
        if (!blocks[idx] || blocks[idx].type !== "paragraph") return null;
        targetBlock = blocks[idx];
      }
    }
    if (!targetBlock) return null;
    const oldText = String(targetBlock.text ?? "");
    const sourceMd = String(result.markdown || "");
    const replacement = String(op.text ?? "");
    // blocksToMarkdown renders paragraphs from their `spans`, not `text`, so
    // update the Markdown at the block's text position instead of mutating IR.
    if (!oldText || !sourceMd.includes(oldText)) return null;
    const nextMd = sourceMd.replace(oldText, replacement);
    if (nextMd === sourceMd) return { bytes, info: { applied: 0, noop: true } };
    return patchFromMarkdown(kordoc, bytes, isHwpx, nextMd);
  }

  if (type === "insert_table_row" || type === "append_table_row" || type === "delete_table_row") {
    const tableIndex = num(op.table !== undefined ? op.table : op.tableIndex, NaN);
    const t = flatTables[tableIndex];
    if (!t) throw new Error(`${type}: table index ${tableIndex} out of range`);
    const table = t.table;
    const grid = Array.isArray(table.cells) ? table.cells : [];
    const colCount = Math.max(num(table.cols, 0), t.colCount);

    if (type === "delete_table_row") {
      const row = num(op.row, NaN);
      if (!Number.isInteger(row) || row < 0 || row >= grid.length) return null;
      grid.splice(row, 1);
      table.rows = grid.length;
    } else {
      let at;
      if (type === "append_table_row") {
        at = grid.length;
      } else {
        const row = num(op.row, NaN);
        if (!Number.isInteger(row) || row < 0 || row >= grid.length) return null;
        const where = String(op.where || op.position || "after").toLowerCase();
        at = where === "before" || where === "above" ? row : row + 1;
      }
      at = Math.max(0, Math.min(grid.length, at));
      const cells = Array.isArray(op.cells) ? op.cells : [];
      const newRow = Array.from({ length: colCount }, (_, c) => ({
        text: String(cells[c] ?? ""),
        colSpan: 1,
        rowSpan: 1,
      }));
      grid.splice(at, 0, newRow);
      table.rows = grid.length;
    }
    const md = kordoc.blocksToMarkdown(blocks);
    return patchFromMarkdown(kordoc, bytes, isHwpx, md);
  }

  return null;
}

function runCompatModule(modulePath, tmpPath, op) {
  const child = spawnSync(process.execPath, [modulePath], {
    input: JSON.stringify({ path: tmpPath, output: tmpPath, operations: [op] }),
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    timeout: 120_000,
  });
  const stdout = (child.stdout || "").trim();
  let parsed = null;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    parsed = null;
  }
  const ok =
    child.status === 0 &&
    parsed &&
    (parsed.ok === true || parsed.status === "success");
  if (!ok) {
    const message =
      (parsed && (parsed.error || parsed.message)) ||
      (child.stderr || "").trim() ||
      `compat op failed (${op && op.type}) exit=${child.status}`;
    throw new Error(message);
  }
  return parsed;
}

function uniqueTempPath(outputPath) {
  const dir = path.dirname(outputPath);
  const ext = path.extname(outputPath) || ".tmp";
  const base = path.basename(outputPath, ext).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 32);
  return path.join(dir, `.kordoc_${base}_${process.pid}_${Date.now()}_${Math.floor(Math.random() * 1e6)}${ext}`);
}

async function main() {
  let payload;
  try {
    const raw = fs.readFileSync(0, "utf8");
    payload = JSON.parse(raw || "{}");
  } catch (err) {
    fail(`invalid JSON on stdin: ${err.message}`);
  }

  const inputPath = payload.path;
  if (!inputPath) fail("payload.path is required");
  const resolvedInput = path.resolve(inputPath);
  const outputPath = payload.output ? path.resolve(payload.output) : resolvedInput;
  const ext = path.extname(resolvedInput).toLowerCase();

  const kordoc = loadKordoc();

  try {
    const exists = fs.existsSync(resolvedInput) && fs.statSync(resolvedInput).size > 0;

    if (payload.inspect === "cells" || payload.inspect === true) {
      if (!exists) fail(`file not found: ${resolvedInput}`);
      const bytes = fs.readFileSync(resolvedInput);
      const dump = await dumpCells(kordoc, bytes);
      writeStdoutJson(dump);
      return;
    }

    const operations = Array.isArray(payload.operations) ? payload.operations : [];
    let bytes;
    let isNewDocument = false;

    if (!exists) {
      isNewDocument = true;
      if (ext === ".hwpx") {
        const generated = await kordoc.markdownToHwpx("");
        bytes = Buffer.from(generated);
      } else {
        bytes = fs.readFileSync(BLANK_HWP_TEMPLATE);
      }
    } else {
      bytes = fs.readFileSync(resolvedInput);
    }

    // Detect the real container format from magic bytes (ZIP = HWPX, OLE2 = HWP).
    const isHwpx = bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b;
    const compatModule = isHwpx ? HWPX_XML_OPS : HWP_XML_OPS;

    const results = [];
    const skipped = [];
    let applied = 0;
    let tmpPath = null;

    const ensureTemp = () => {
      if (!tmpPath) tmpPath = uniqueTempPath(outputPath);
      return tmpPath;
    };

    try {
      for (let i = 0; i < operations.length; i++) {
        const op = operations[i];
        if (!op || typeof op !== "object") {
          skipped.push({ index: i, type: "unknown", reason: "operation must be an object" });
          continue;
        }
        if (op.type === "setup_document" && isNewDocument) {
          results.push({ type: "setup_document", ok: true, createdBlankDocument: true, engine: "kordoc" });
          applied += 1;
          continue;
        }

        let nativeResult = null;
        let nativeError = null;
        if (NATIVE_OP_TYPES.has(op.type)) {
          try {
            nativeResult = await applyNativeOp(kordoc, bytes, isHwpx, op);
          } catch (err) {
            nativeError = err;
            nativeResult = null;
          }
        }

        if (nativeResult) {
          bytes = nativeResult.bytes;
          results.push({ type: op.type, ok: true, engine: "kordoc", ...nativeResult.info });
          applied += 1;
          continue;
        }

        if (op.type === "setup_document") {
          // Existing document: never reset it. Report as skipped (policy guard
          // prevents this path for existing docs).
          skipped.push({
            index: i,
            type: op.type,
            reasonCode: "EXISTING_DOCUMENT",
            reason: "기존 문서에는 setup_document를 적용하지 않습니다.",
          });
          continue;
        }

        // Fallback: retained granular op module (handles all legacy ops,
        // including Kordoc-native ones that Kordoc skipped).
        fs.mkdirSync(path.dirname(outputPath), { recursive: true });
        const temp = ensureTemp();
        fs.writeFileSync(temp, bytes);
        try {
          const compatOut = runCompatModule(compatModule, temp, op);
          bytes = fs.readFileSync(temp);
          const firstResult =
            compatOut && Array.isArray(compatOut.results) && compatOut.results.length > 0
              ? compatOut.results[0]
              : {};
          results.push({
            type: op.type,
            ok: true,
            engine: isHwpx ? "kordoc+xml-compat" : "kordoc+hwp-compat",
            ...(nativeError ? { nativeFallbackReason: String(nativeError.message || nativeError) } : {}),
            ...firstResult,
          });
          applied += 1;
        } catch (err) {
          throw new Error(
            `${op.type} 연산 실패: ${err.message}${nativeError ? ` (Kordoc: ${nativeError.message})` : ""}`
          );
        }
      }
    } finally {
      if (tmpPath) {
        try {
          fs.unlinkSync(tmpPath);
        } catch {}
      }
    }

    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, bytes);

    if (applied === 0 && skipped.length > 0) {
      fail(
        `적용된 연산이 없습니다: ${skipped.map((s) => s.reason || s.reasonCode).join("; ")}`,
        { results, skipped }
      );
    }

    writeStdoutJson({
      ok: true,
      status: "success",
      engine: "kordoc",
      version: kordoc.VERSION,
      output: outputPath,
      bytes_written: bytes.length,
      ops_applied: applied,
      results,
      skipped,
      ...(skipped.length > 0 ? { warnings: skipped.map((s) => s.reason || s.reasonCode) } : {}),
    });
  } catch (err) {
    fail(err && err.message ? err.message : String(err));
  }
}

main();
