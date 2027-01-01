#!/usr/bin/env node
"use strict";

/**
 * Kordoc text/markdown/inspection extraction CLI.
 *
 * Compatible with the command-line surface previously exposed by the
 * claw-hwp `extract_text.js` sidecar:
 *
 *   kordoc_extract.cjs [--format text|markdown] [--inspect] [--with-cell-text] <file>
 *
 * - `--format markdown` prints Kordoc's Markdown rendering.
 * - `--inspect [--with-cell-text]` prints the JSON document/table summary
 *   consumed by `inspect_document` / `mapInspectedTables`.
 */

const fs = require("node:fs");
const path = require("node:path");
const {
  loadKordoc,
  inspectDocument,
  writeStdoutJson,
} = require("./lib/kordoc.cjs");

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function parseArgs(argv) {
  const opts = { format: "text", inspect: false, withCellText: false, input: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--format") {
      const v = argv[++i];
      if (v !== "text" && v !== "markdown") throw new Error(`Unknown format: ${v}`);
      opts.format = v;
    } else if (a === "--inspect") {
      opts.inspect = true;
    } else if (a === "--with-cell-text") {
      opts.withCellText = true;
    } else if (a === "-h" || a === "--help") {
      opts.help = true;
    } else if (a.startsWith("--")) {
      throw new Error(`Unknown flag: ${a}`);
    } else if (!opts.input) {
      opts.input = a;
    } else {
      throw new Error("Multiple input files not supported");
    }
  }
  return opts;
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    fail(`error: ${err.message}`);
  }
  if (opts.help || !opts.input) {
    process.stderr.write(
      "Usage: kordoc_extract.cjs [--format text|markdown] [--inspect] [--with-cell-text] <file>\n"
    );
    process.exit(opts.help ? 0 : 1);
  }

  const inputPath = path.resolve(opts.input);
  if (!fs.existsSync(inputPath)) fail(`file not found: ${inputPath}`);

  let bytes;
  try {
    bytes = fs.readFileSync(inputPath);
  } catch (err) {
    fail(`failed to read ${inputPath}: ${err.message}`);
  }

  const kordoc = loadKordoc();

  try {
    if (opts.inspect) {
      const info = await inspectDocument(kordoc, bytes, inputPath);
      writeStdoutJson(info);
      return;
    }

    const result = await kordoc.parse(bytes, {
      images: false,
      reflowPages: false,
      ...(opts.format === "text" ? { plain: true } : {}),
    });
    if (!result || result.success === false) {
      fail((result && (result.error || result.code)) || "Kordoc parse failed");
    }

    const out = Buffer.from(String(result.markdown || ""), "utf8");
    let off = 0;
    while (off < out.length) {
      try {
        off += fs.writeSync(1, out, off, out.length - off);
      } catch (e) {
        if (e && e.code === "EAGAIN") continue;
        throw e;
      }
    }
  } catch (err) {
    fail(err && err.message ? err.message : String(err));
  }
}

main();
