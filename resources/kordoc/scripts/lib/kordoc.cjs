"use strict";

/**
 * Shared loader + helpers for the HOP-Claw Kordoc engine adapter.
 *
 * The Kordoc npm package (v4.26.40, MIT) is vendored under
 * `resources/kordoc/vendor/kordoc`, together with the small set of runtime
 * dependencies required by its CommonJS bundle. Dependencies are resolved
 * through NODE_PATH so the vendored tree can keep plain directory names that
 * are not hidden by the repository's `node_modules/` gitignore rule.
 */

const path = require("node:path");
const Module = require("node:module");
const fs = require("node:fs");

const VENDOR_DIR = path.resolve(__dirname, "..", "..", "vendor");
const DEPS_DIR = path.join(VENDOR_DIR, "deps");
const KORDOC_CJS = path.join(VENDOR_DIR, "kordoc", "dist", "index.cjs");

let cachedKordoc = null;

function loadKordoc() {
  if (!cachedKordoc) {
    const nextPath = process.env.NODE_PATH
      ? `${DEPS_DIR}${path.delimiter}${process.env.NODE_PATH}`
      : DEPS_DIR;
    process.env.NODE_PATH = nextPath;
    Module._initPaths();
    cachedKordoc = require(KORDOC_CJS);
  }
  return cachedKordoc;
}

/**
 * Parse a document with the layout-preserving table representation Kordoc
 * uses for round-trip patching (`layoutTables: "keep"`, trailing empty form
 * columns retained). Page reflow is disabled because inspection/editing only
 * needs document blocks, not page geometry (the rhwp WASM viewer owns pages).
 */
async function parseForLayout(kordoc, buffer) {
  const result = await kordoc.parse(buffer, {
    layoutTables: "keep",
    keepTrailingEmptyCols: true,
    images: false,
    reflowPages: false,
  });
  if (!result || result.success === false) {
    const err = new Error(
      (result && (result.error || result.code)) || "Kordoc 문서 파싱에 실패했습니다."
    );
    err.code = result && result.code;
    throw err;
  }
  return result;
}

/**
 * Flatten an IRTable grid to the anchor cells (merged coverage placeholders
 * are skipped, matching the OWPML `<hp:tc>` addressing used by the app).
 */
function flattenTableGrid(table) {
  const rows = Array.isArray(table.cells) ? table.cells : [];
  const rowCount = Number.isInteger(table.rows) ? table.rows : rows.length;
  const colCount = Number.isInteger(table.cols) ? table.cols : 0;
  const covered = new Set();
  const cells = [];
  let idx = 0;

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r] || [];
    for (let c = 0; c < row.length; c++) {
      if (covered.has(`${r}:${c}`)) continue;
      const cell = row[c];
      if (!cell) continue;
      const rowSpan = Math.max(1, Number(cell.rowSpan) || 1);
      const colSpan = Math.max(1, Number(cell.colSpan) || 1);
      for (let dr = 0; dr < rowSpan; dr++) {
        for (let dc = 0; dc < colSpan; dc++) {
          if (dr === 0 && dc === 0) continue;
          covered.add(`${r + dr}:${c + dc}`);
        }
      }
      cells.push({
        idx: idx++,
        row: r,
        col: c,
        rowSpan,
        colSpan,
        text: typeof cell.text === "string" ? cell.text : String(cell.text ?? ""),
      });
    }
  }

  return {
    cells,
    rowCount: Math.max(rowCount, rows.length),
    colCount: Math.max(colCount, ...rows.map((row) => (row ? row.length : 0)), 0),
  };
}

/**
 * Collect every table block in document pre-order (top-level tables followed
 * by nested tables inside their cells), preserving the grid IR table so the
 * adapter can both inspect and mutate it.
 */
function collectFlatTables(blocks, out = [], parentTableIndex, parentCell, depth = 0) {
  for (const block of blocks || []) {
    if (!block || block.type !== "table" || !block.table) continue;
    const tableIndex = out.length;
    const table = block.table;
    const flat = flattenTableGrid(table);
    const info = {
      tableIndex,
      block,
      table,
      depth,
      parentTableIndex,
      parentCell,
      rowCount: flat.rowCount,
      colCount: flat.colCount,
      cells: flat.cells,
    };
    out.push(info);

    const rows = Array.isArray(table.cells) ? table.cells : [];
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r] || [];
      for (let c = 0; c < row.length; c++) {
        const cell = row[c];
        if (cell && Array.isArray(cell.blocks) && cell.blocks.length > 0) {
          collectFlatTables(cell.blocks, out, tableIndex, { row: r, col: c }, depth + 1);
        }
      }
    }
  }
  return out;
}

/**
 * `inspect_document` compatible JSON payload built from Kordoc's parsed IR.
 */
async function inspectDocument(kordoc, buffer, filePath) {
  const result = await parseForLayout(kordoc, buffer);
  const flatTables = collectFlatTables(result.blocks || []);
  const paragraphs = (result.blocks || []).filter((b) => b && b.type === "paragraph");
  const ext = filePath ? path.extname(filePath).replace(/^\./, "").toLowerCase() : "";
  const warnings = Array.isArray(result.warnings)
    ? result.warnings.map((w) => (typeof w === "string" ? w : w.message || w.code || String(w)))
    : [];

  const tables = flatTables.map((t) => ({
    tableIndex: t.tableIndex,
    sec: 0,
    para: 0,
    ctrl: 0,
    depth: t.depth,
    ...(t.parentTableIndex !== undefined ? { parentTableIndex: t.parentTableIndex } : {}),
    ...(t.parentCell !== undefined ? { parentCell: t.parentCell } : {}),
    rowCount: t.rowCount,
    colCount: t.colCount,
    rows: t.rowCount,
    cells: t.cells.map((c) => ({ ...c, bbox: undefined })),
  }));

  return {
    ok: true,
    engine: "kordoc",
    version: kordoc.VERSION,
    success: true,
    fileType: result.fileType || ext,
    sectionCount: 1,
    paragraphCount: paragraphs.length,
    tableCount: tables.length,
    cellCount: tables.reduce((sum, t) => sum + t.cells.length, 0),
    pageCount: result.metadata && result.metadata.pageCount,
    warnings,
    tables,
  };
}

/**
 * Legacy `{path, inspect: "cells"}` protocol output (flat table list with
 * `index`, `rows`, `cells`). Used by the repository's existing integration
 * tests and by manual inspection.
 */
async function dumpCells(kordoc, buffer) {
  const result = await parseForLayout(kordoc, buffer);
  const flatTables = collectFlatTables(result.blocks || []);
  return {
    ok: true,
    status: "success",
    engine: "kordoc",
    version: kordoc.VERSION,
    tables: flatTables.map((t) => ({
      index: t.tableIndex,
      rows: t.rowCount,
      cols: t.colCount,
      depth: t.depth,
      ...(t.parentTableIndex !== undefined ? { parentTableIndex: t.parentTableIndex } : {}),
      ...(t.parentCell !== undefined ? { parentCell: t.parentCell } : {}),
      cells: t.cells.map((c) => ({
        row: c.row,
        col: c.col,
        colSpan: c.colSpan,
        rowSpan: c.rowSpan,
        text: c.text,
      })),
    })),
  };
}

function writeStdoutJson(value) {
  const buf = Buffer.from(JSON.stringify(value), "utf8");
  let off = 0;
  while (off < buf.length) {
    try {
      off += fs.writeSync(1, buf, off, buf.length - off);
    } catch (e) {
      if (e && e.code === "EAGAIN") continue;
      throw e;
    }
  }
  fs.writeSync(1, "\n");
}

module.exports = {
  VENDOR_DIR,
  DEPS_DIR,
  KORDOC_CJS,
  loadKordoc,
  parseForLayout,
  flattenTableGrid,
  collectFlatTables,
  inspectDocument,
  dumpCells,
  writeStdoutJson,
};
