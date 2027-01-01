# HOP-Claw Kordoc Engine Assets

This directory replaces the previous `resources/claw-hwp/` sidecar tree with a
**Kordoc**-based Node engine adapter.

## Layout

| Path | Purpose |
| --- | --- |
| `vendor/kordoc/` | Vendored `kordoc@4.26.40` CommonJS bundle (`dist/index.cjs` + `hayro-pdf.wasm`), templates, LICENSE (MIT), NOTICE, THIRD_PARTY |
| `vendor/deps/` | Minimal runtime dependencies of Kordoc's CJS bundle (`cfb`, `jszip`, `markdown-it`, `zod`, `fflate`, and transitive packages) |
| `scripts/kordoc_extract.cjs` | `extract_text`-compatible CLI: `--format markdown|text`, `--inspect --with-cell-text` |
| `scripts/kordoc_edit.cjs` | Stdin-JSON operation bridge used by the `execute_claw_ops` Tauri command and the Vite dev bridge |
| `scripts/lib/kordoc.cjs` | Loader + Kordoc IR helpers (pre-order table flattening, inspection payloads) |
| `scripts/hwpx_xml_ops.mjs` | Retained OWPML (HWPX) granular-op compatibility module for table/layout operations Kordoc's patch API does not cover |
| `scripts/hwp_xml_ops.mjs` + `scripts/cell-inspect.js` + `scripts/vendor/rhwp/` | Retained HWP 5.x compatibility module (rhwp WASM editor) for legacy `.hwp` granular ops |
| `scripts/vendor/fflate/`, `scripts/vendor/cfb/` | Vendored deps used by the compatibility modules |
| `scripts/templates/hancom_native_stub.hwpx` | Template used by the HWPX compatibility module for list/numbering infrastructure |
| `themes/` | Theme markdown files referenced only by the retained HWP compatibility module (not used by the UI directly) |
| `templates/blank.hwp` | Blank A4 HWP 5.x template used when creating a new `.hwp` document |

## What runs on Kordoc vs. compatibility modules

- **Kordoc primary path**
  - Markdown extraction and document/table inspection for every format Kordoc
    supports (HWP 5.x, HWPX, DOCX, PPTX, XLSX, PDF, …), used for AI context,
    `inspect_document`, and attachments.
  - Blank `.hwpx` creation (`markdownToHwpx("")`).
  - Common text edits: `set_cell_text`, `replace_text`, `set_paragraph_text`,
    `append_paragraph`, `append_heading`, row insert/delete, and `place_seal`
    (HWPX) via `parse → IR edit → blocksToMarkdown → patchHwpx / patchHwp`.
- **Compatibility fallback**
  - Kordoc's patch API skips style-only or granular structural edits; in that
    case (or for operations outside its vocabulary such as cell borders,
    backgrounds, merges, widths, images, and nested tables) the adapter delegates
    that single operation to the retained compatibility module. Mixed batches
    are applied sequentially against the current bytes in a temporary file and
    written atomically at the end.
  - `.hwp` documents keep full legacy operation coverage through
    `hwp_xml_ops.mjs`; native Kordoc `patchHwp` handles text/paragraph/cell
    edits on the primary path.

## Zero-config runtime

The Kordoc runtime is vendored so no `npm install` is needed at app runtime
(same zero-config principle as the previous vendored sidecar). The adapter only
needs Node.js 20 or newer on `PATH` (or bundled next to the executable under
`resources/kordoc/node(.exe)`), which the Rust bridge already resolves.

Licenses: Kordoc is MIT (`vendor/kordoc/LICENSE`, `NOTICE`, `THIRD_PARTY`);
bundled dependencies keep their own LICENSE files.
