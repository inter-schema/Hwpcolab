# Third-party document skills attribution

The following skill folders are copied from **Anthropic's `anthropics/skills`** repository:

- Source: https://github.com/anthropics/skills
- Paths: `skills/docx`, `skills/pptx`, `skills/xlsx`
- Fetched: 2027-01-01 (`main` branch tarball)
- License: **Apache License 2.0** — the full license text is included verbatim in each
  skill folder as `docx/LICENSE.txt`, `pptx/LICENSE.txt`, and `xlsx/LICENSE.txt`.

| Local path | Upstream path | Notes |
| --- | --- | --- |
| `resources/skills/docx/` | `skills/docx/` | `SKILL.md`, `LICENSE.txt`, `scripts/` (unchanged) |
| `resources/skills/pptx/` | `skills/pptx/` | `SKILL.md`, `LICENSE.txt`, `scripts/` (unchanged) |
| `resources/skills/xlsx/` | `skills/xlsx/` | `SKILL.md`, `LICENSE.txt`, `scripts/` (unchanged) |

The skill files are bundled unmodified. HOP-Claw's own loader
(`src/services/agent/skills.ts`) reads each `SKILL.md` on demand via the
`load_skill` agent tool; the scripts are reference assets that the skill text may
mention.
