# HOP-Claw Document Skills (`docx` · `pptx` · `xlsx`)

These three skills are stored individually under `resources/skills/<name>/SKILL.md`
and are loaded **on demand** by the built-in agent through the `load_skill` tool.
When any document or file is attached (regardless of its extension or format), the
agent context includes a short notice that these skills exist and can be requested
with `load_skill`; the full `SKILL.md` is only read when the model asks for it.

## Runtime dependencies (optional — NOT bundled with HOP-Claw)

The original Anthropic skills are instructions for a Python/Node/LibreOffice
toolchain. HOP-Claw does **not** assume these tools are installed on every Windows
PC. Reading/parsing HWP, HWPX, DOCX, PPTX, XLSX, and PDF attachments is handled
directly by the bundled **Kordoc** engine (no LibreOffice needed). The scripts kept
in each skill folder are reference/optional utilities:

| Skill | Scripts | Optional tools/packages |
| --- | --- | --- |
| `docx` | `accept_changes.py`, `comment.py`, `merge_runs.py`, `office/validate.py` | Python 3, `defusedxml`, Node `docx`, LibreOffice `soffice` (PDF/preview/conversion), `pandoc`, `pdftoppm` |
| `pptx` | `add_slide.py`, `apply_theme.js`, `clean.py`, `slide_text.py`, `thumbnail.py`, `office/validate.py` | Python 3, `defusedxml`, `python-pptx`, `Pillow`, Node `pptxgenjs`, LibreOffice `soffice`, `pdftoppm` |
| `xlsx` | `recalc.py` | Python 3, `openpyxl`, `pandas`, `markitdown`, LibreOffice `soffice` |

If a tool is missing, the agent can still use Kordoc's parse/patch/generate APIs
for reading and text edits; only the skill-specific helper scripts need those
external dependencies.

See `ATTRIBUTION.md` for license and source information (Apache 2.0).
