# HOP-Claw HWP Engine Scripts

Bundled scripts for the HOP-Claw local HWP/HWPX engine. Each script is intentionally low-level — the application orchestrator handles high-level document operations and invokes these scripts for standalone operations (text extraction, inspection, binary patching, and WASM conversion).

## Status

End-to-end create + edit pipeline working, **zero-config** (deps vendored).

| Script / Module | Status | Notes |
|--------|--------|-------|
| `extract_text.js` | ✅ v0 | Fallback plaintext/markdown/inspect runner (`hopclaw-doc` / `hopclaw-hwp5` handles primary Rust path) |
| `create.js` | ✅ v0 | Core HWP 5.0 / HWPX creation & patch fallback engine |
| `hwpx-edit.js` | ✅ v0 | Core HWPX DOM mutation fallback engine (`hopclaw-hwpx` handles primary Rust path) |
| `cell-inspect.js` / `cell-patch.js` | ✅ v0 | Low-level HWP 5.0 cell inspect & patch scripts |
| `crates/hopclaw-hwpx/src/tooling.rs` | ✅ Rust | Native Rust replacement for legacy `pack.py`, `unpack.py`, and `validate.py` (`pack_dir_to_hwpx`, `unpack_hwpx_to_dir`, `validate_hwpx_detailed`) |
| `vendor/` | ✅ v0 | `@rhwp/core` (rhwp.js + rhwp_bg.wasm, ~5 MB), `fflate` (index.mjs, ~80 KB), and `cfb` (cfb.js, ~62 KB) bundled. Each subdir keeps the upstream LICENSE |

## Verified pipeline

End-to-end round-trip tested against `samples/`:

1. `hopclaw_hwpx::validate_hwpx_detailed` — structural & XML well-formedness check
2. `hopclaw_hwpx::unpack_hwpx_to_dir` — extract XML entries
3. `hopclaw_hwpx::execute_hwpx_edit_plan_model` — mutate OWPML section/header DOM in pure Rust
4. `hopclaw_hwpx::pack_dir_to_hwpx` — repackage with `STORED` `mimetype` at offset 0 and auto-synced `secCnt`/`content.hpf`

## End-user setup

**No setup needed.** The primary document engine runs natively in Rust (`engine.backend = rust`), and the vendored Node fallback scripts run with zero external npm install.

## Maintainer: refreshing vendored deps

`package.json` and `package-lock.json` are kept for maintainers who want to update bundled libraries:

```bash
cd resources/claw-hwp/scripts
npm install                      # repopulate node_modules with latest matching versions
cp node_modules/@rhwp/core/{rhwp.js,rhwp_bg.wasm,LICENSE} vendor/rhwp/
cp node_modules/fflate/esm/index.mjs vendor/fflate/
cp node_modules/fflate/LICENSE vendor/fflate/
cp node_modules/cfb/{cfb.js,LICENSE} vendor/cfb/
```

After refreshing, smoke-test by moving `node_modules/` aside and running each script — they should still work because they import only from `vendor/`.
