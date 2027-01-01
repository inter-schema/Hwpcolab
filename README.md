# Hwpcolab — 내장 에이전트 데스크톱 에디션 (HOP-Claw)

<div align="center">

![Hwpcolab — built-in agent desktop edition](https://img.shields.io/badge/Hwpcolab-built--in%20agent%20desktop%20edition-2563eb?style=for-the-badge)
<br/>

[![GPL-3.0 License](https://img.shields.io/badge/License-GPL_v3.0-blue.svg)](./LICENSE)
[![Tauri v2](https://img.shields.io/badge/Tauri-v2.0-orange.svg)](https://v2.tauri.app/)
[![React 19](https://img.shields.io/badge/React-19.0-61dafb.svg)](https://react.dev/)
[![Document Engine](https://img.shields.io/badge/Engine-Kordoc%20%2B%20rhwp%20viewer-purple.svg)](https://github.com/chrisryugj/kordoc)
[![Node.js 20+](https://img.shields.io/badge/Node.js-20%2B-339933.svg)](https://nodejs.org/)

**HWP / HWPX 문서를 사람과 앱 내장 AI 에이전트가 한 화면에서 함께 작성·편집·검수하는 데스크톱 작업실**

빈 문서에서 초안을 만들고, 기존 문서를 고치고, 참고자료를 반영하고, 표와 서식을 다듬습니다.  
AI는 실제 HWP 편집 연산을 변경 제안으로 만들고, 사용자는 적용할 내용을 검토하고 선택합니다.

</div>

---

## 1. 이 저장소는 어떤 에디션인가요?

`inter-schema/Hwpcolab`은 **앱 안에 내장된 에이전트 루프(`src/services/agent/`)가 직접 문서를 읽고 편집 제안을 만드는 "내장 에이전트 데스크톱 에디션"**입니다. 앱을 열고 문서를 열면 AI 사이드바에서 바로 대화하며, 에이전트는 앱 내부의 도구(`inspect_layout`, `read_document`, `apply_trial_edits`, `propose_hwp_edits`, `load_skill`)를 호출해 레이아웃 측정 → 시험 편집 → 검증 → 변경 제안(Diff)까지 한 흐름으로 수행합니다.

이 에디션을 다른 에디션과 가르는 핵심은 세 가지입니다.

1. **내장 에이전트 루프** — 기본값은 상태 기계 기반 `v2` 루프(`src/services/agent/loopV2.ts`), 설정에서 기존 `legacy` 루프로 전환할 수 있습니다. 별도 에이전트 CLI 설치 없이 앱만으로 동작합니다.
2. **`load_skill` 온디맨드 문서 스킬** — `resources/skills/`의 `docx`·`pptx`·`xlsx` 스킬(`anthropics/skills` 원본, Apache-2.0)을 필요할 때만 에이전트 도구로 불러옵니다(`src/services/agent/skills.ts`). 전체 `SKILL.md`는 호출 전까지 프롬프트에 넣지 않습니다.
3. **형식 무관 첨부 스킬 안내** — 어떤 파일이든 첨부되면 확장자·파싱 성공 여부와 관계없이 `buildAttachmentSkillNotice()`가 `### [문서 스킬 안내]`를 컨텍스트에 주입해 "스킬이 있다"는 사실만 알립니다.

### 외부 Agent CLI 에디션(`Hwpcolab-agent`)과의 관계

| | 이 저장소 — 내장 에이전트 에디션 | 자매 저장소 — 외부 Agent CLI 에디션 |
| --- | --- | --- |
| 저장소 | [`inter-schema/Hwpcolab`](https://github.com/inter-schema/Hwpcolab) | [`inter-schema/hwpcolab_2.0_develop`](https://github.com/inter-schema/hwpcolab_2.0_develop) (저장소 이름 변경 예정: `Hwpcolab-agent`) |
| AI 실행 방식 | 앱 내장 에이전트 루프 (`src/services/agent/`) | 외부 Agent CLI 연동 패널 |
| 문서 스킬 | `resources/skills/{docx,pptx,xlsx}` — 내장 `load_skill` 도구로 온디맨드 로드 | `resources/skills/`의 스킬 묶음(문서 편집·참고자료 추출 포함) |
| 문서 엔진 | Kordoc Node 사이드카 + `rhwp` WASM 뷰어 | Kordoc Node 사이드카 + `rhwp` WASM 뷰어 |

> 이 README는 **이 저장소(내장 에이전트 데스크톱 에디션)**의 현재 브랜치 `feat/kordoc-engine-and-doc-skills`(Draft PR #4) 기준입니다. 리포지터리 이름 변경은 아직 반영되지 않았으며, 앱 내부 제품명은 여전히 `HOP-Claw`(`package.json`의 `hop-claw`, Tauri `productName: HOP-Claw`)입니다.

---

## 2. 웹 UI 프리뷰 스크린샷

![Hwpcolab(HOP-Claw) 웹 UI 프리뷰 — 샘플 HWP 문서와 AI 사이드바](docs/screenshots/web-ui-preview.png)

> **위 이미지는 브라우저에서 캡처한 웹 UI 프리뷰입니다.** 빌드된 프런트엔드(`npm run build`)를 `vite preview`로 띄우고 헤드리스 Chromium(1280×800)으로 실제 화면을 캡처했습니다. **네이티브 Tauri 데스크톱 창이 아니며**, Tauri IPC 대신 같은 Kordoc 어댑터 스크립트를 호출하는 Vite 개발/프리뷰 브리지(`/__hop_claw_api/*`)를 통해 샘플 문서(`samples/(날짜)(교시)(과목명)교수.학습과정안(이름).hwp`)를 열어 `rhwp` WASM 뷰어로 렌더링한 상태입니다. Windows 데스크톱 앱에서는 이와 동일한 UI가 Tauri 런타임·`kordoc_bridge.rs` 위에서 동작합니다.

---

## 3. 이 브랜치의 핵심 변경 — Kordoc 엔진과 문서 스킬

PR #4(`feat/kordoc-engine-and-doc-skills`)는 기존 베이스 엔진 `claw-hwp`를 **Kordoc(`kordoc@4.26.40`, MIT)** 기반 Node 사이드카로 교체하고, Anthropic 문서 스킬 3종(`docx`·`pptx`·`xlsx`)을 내장 에이전트에 연결했습니다. **앱 내 `rhwp` WASM 뷰어는 그대로 유지**합니다.

### 3.1 아키텍처 개요

```text
┌─────────────────────────── Hwpcolab (Tauri 2 + React 19) ───────────────────────────┐
│  헤더/문서 툴바 · HOP 에디터 호스트 · AI 사이드바(내장 에이전트)                     │
│                                                                                      │
│  [뷰어·레이아웃]  public/vendor/rhwp/{rhwp.js,rhwp_bg.wasm}                          │
│                   src/core/rhwpEngine.ts  (WASM 렌더링·페이지 지오메트리 — 유지)      │
│                                                                                      │
│  [내장 에이전트]  src/services/agent/{loopV2,toolRuntime,context,skills}.ts          │
│                   load_skill → resources/skills/{docx,pptx,xlsx}/SKILL.md (온디맨드)  │
│                                                                                      │
│  [문서 엔진]      src-tauri/src/commands/kordoc_bridge.rs ──▶ Node.js 20+ 사이드카    │
│                   resources/kordoc/scripts/kordoc_extract.cjs · kordoc_edit.cjs      │
│                      ├─ Kordoc 4.26.40 (resources/kordoc/vendor/kordoc, MIT)        │
│                      └─ 호환 계층: hwpx_xml_ops.mjs · hwp_xml_ops.mjs · cell-inspect │
│                         + scripts/vendor/rhwp, templates/blank.hwp 등                │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

### 3.2 Kordoc 사이드카 엔진 (`resources/kordoc/`)

- **무설치(zero-config) 런타임**: `kordoc@4.26.40` CJS 번들(`dist/index.cjs`, `dist/hayro-pdf.wasm`), 내장 템플릿, `LICENSE`(MIT)·`NOTICE`·`THIRD_PARTY`를 `resources/kordoc/vendor/kordoc/`에 벤더링했습니다. 런타임 의존성(`cfb`, `jszip`, `markdown-it`, `zod`, `fflate` 및 전이 의존성)도 `vendor/deps/`에 함께 넣어 앱 실행 시 `npm install`이 필요 없습니다.
- **실행 조건**: Node.js 20 이상만 있으면 됩니다. Rust 브리지가 `resources/kordoc/node(.exe)`(앱 번들 옆) 또는 시스템 `PATH`의 Node를 찾습니다.
- **어댑터 스크립트**:
  - `scripts/kordoc_extract.cjs` — `--format markdown|text`, `--inspect --with-cell-text` CLI. Kordoc `parse()`로 HWP 5.x·HWPX·DOCX·PPTX·XLSX·PDF 등을 Markdown/검사 JSON으로 추출합니다.
  - `scripts/kordoc_edit.cjs` — `execute_claw_ops`가 호출하는 stdin JSON 어댑터. 빈 `.hwpx`는 `markdownToHwpx("")`, 빈 `.hwp`는 `templates/blank.hwp` A4 템플릿으로 만듭니다. Kordoc 네이티브 경로(`parse → IR 편집 → blocksToMarkdown → patchHwpx / patchHwp`)로 `set_cell_text`, `replace_text`, `set_paragraph_text`, `append_paragraph`, `append_heading`, `insert_table_row`/`delete_table_row`, `place_seal`(HWPX)을 처리합니다.
  - `scripts/lib/kordoc.cjs` — Kordoc 로더, IR 표 전위 순회 평탄화, `inspect_document` 호환 JSON 생성.
- **Rust/Tauri 연결**: `src-tauri/src/commands/claw_bridge.rs` → **`kordoc_bridge.rs`**로 이관했습니다. 기존 UI 호환을 위해 Tauri 커맨드 이름(`inspect_document`, `extract_markdown`, `execute_claw_ops`)과 반환 형태는 그대로이고 실행 타임아웃은 60초입니다. `tauri.conf.json`의 `bundle.resources`에는 `../resources/kordoc/**/*`, `../resources/skills/**/*`, `../LICENSE`가 포함됩니다.
- **Vite 개발/프리뷰 브리지**: `vite.config.ts` 플러그인이 `/__hop_claw_api/*` 미들웨어로 같은 Kordoc 어댑터 스크립트를 실행합니다. `src/core/runtimeInvoke.ts`는 Tauri 환경이면 네이티브 `invoke`를, 브라우저(Vite dev/preview·Playwright)면 이 브리지를 호출합니다.
- **첨부 파싱 (`src/core/multiFileParser.ts`)**: HWP/HWPX를 Kordoc `extract_markdown` + `inspect_document`로, **PPTX/PPT 첨부도 Kordoc `extract_markdown`으로** 파싱합니다. DOCX(브라우저 OOXML 파서), XLSX/XLS/CSV(SheetJS), PDF(`pdfjs-dist`, 최대 30페이지), TXT/MD/JSON, 이미지 경로 처리는 유지되며, 파일당 128 MiB 제한과 ZIP 폭탄(항목 수·압축 해제 크기) 검사도 그대로 적용됩니다.

### 3.3 투명한 호환 계층 (`hwpx_xml_ops.mjs`, `hwp_xml_ops.mjs`)

Kordoc의 `patchHwpx` / `patchHwp` API는 텍스트·문단·표 행 단위 편집이 중심이며, 셀 정렬/배경/테두리, 병합·분할, 열 너비·행 높이, 셀 여백, 이미지, 중첩 표, 머리말·꼬리말, 각주, 다단 같은 **세분화된 표/레이아웃 연산은 지원하지 않습니다.** 기존 기능과 회귀 테스트를 유지하기 위해 저장소가 갖고 있던 OWPML/`rhwp` 연산 모듈을 `resources/kordoc/scripts/` 아래 **호환 모듈**로 옮겨 두었습니다.

| 경로 | 역할 |
| --- | --- |
| `resources/kordoc/scripts/hwpx_xml_ops.mjs` | HWPX 세분화 연산 호환 모듈 (구 `hwpx-edit.js`, MIT) |
| `resources/kordoc/scripts/hwp_xml_ops.mjs` + `cell-inspect.js` + `scripts/vendor/rhwp/` | HWP 5.x 세분화 연산 호환 모듈 (구 `create.js`, MIT) |
| `resources/kordoc/scripts/templates/hancom_native_stub.hwpx`, `resources/kordoc/themes/*.md` | 위 호환 모듈이 참조하는 자산 (UI가 직접 참조하지 않음) |
| `resources/kordoc/templates/blank.hwp` | 새 빈 `.hwp` 문서용 A4 템플릿 |

호환 모듈은 Kordoc이 건너뛴 편집이나 지원 범위 밖 연산에 대해 **투명하게 폴백**됩니다. 혼합 배치(네이티브 편집 + 호환 연산)는 현재 바이트에 순서대로 적용하고, 호환 모듈 호출은 임시 파일에서 처리한 뒤 최종 결과를 원자적으로 저장합니다.

### 3.4 문서 스킬 3종 (`docx` · `pptx` · `xlsx`)

`anthropics/skills`의 `skills/docx`, `skills/pptx`, `skills/xlsx` 폴더를 **원본 그대로**(`SKILL.md`, `LICENSE.txt`, `scripts/`) `resources/skills/<name>/`에 저장했습니다. 라이선스는 **Apache-2.0**이며 각 스킬 폴더의 `LICENSE.txt`와 `resources/skills/ATTRIBUTION.md`에 출처·경로·라이선스를 기록했습니다.

| 스킬 | 저장 위치 | 포함 스크립트(참고용) | 선택적 외부 도구·패키지 (번들 안 함) |
| --- | --- | --- | --- |
| `docx` | `resources/skills/docx/` | `accept_changes.py`, `comment.py`, `merge_runs.py`, `office/validate.py` | Python 3, `defusedxml`, (검증 시 `lxml`), Node `docx`, LibreOffice `soffice`, `pandoc`, `pdftoppm` |
| `pptx` | `resources/skills/pptx/` | `slide_text.py`, `thumbnail.py`, `add_slide.py`, `clean.py`, `apply_theme.js`, `office/validate.py` | Python 3, `defusedxml`, `python-pptx`, `Pillow`, Node `pptxgenjs`·`jszip`, LibreOffice `soffice`, `pdftoppm` |
| `xlsx` | `resources/skills/xlsx/` | `recalc.py` | Python 3, `openpyxl`, `pandas`, `markitdown`, LibreOffice `soffice` |

> **런타임 의존성은 번들하지 않습니다.** Anthropic 원본 스킬은 Python/Node/LibreOffice 툴체인을 전제로 한 지침과 보조 스크립트입니다. Hwpcolab은 이 도구들이 모든 Windows PC에 설치돼 있다고 가정하지 않습니다. **문서 읽기·파싱 자체는 번들된 Kordoc 엔진으로 LibreOffice 없이 동작**하며, 스킬 스크립트는 사용자 PC에 해당 도구가 있을 때만 실행할 수 있는 선택 자산입니다. 자세한 내용은 `resources/skills/README.md`를 참고하세요.

#### 온디맨드 스킬 로더와 `load_skill` 도구

- **`src/services/agent/skills.ts`** — `resources/skills/*/SKILL.md`를 Vite `?raw` glob으로 번들에 포함하고 frontmatter(`name`·`description`·`license`)를 파싱해 `listDocumentSkills()`, `getDocumentSkill(name)`, `loadDocumentSkill(name)`을 제공합니다. 반환값에는 스킬 `body`, 참고 스크립트 메타데이터(`path`·`description`·`requires`), 런타임 주의사항, 라이선스가 포함됩니다.
- **`load_skill` 도구** — `src/services/agent/toolRuntime.ts`의 `DEFAULT_V2_TOOLS`와 읽기 전용 도구 목록(`isReadOnlyTool`)에 등록되어 다른 읽기 도구와 동시 실행될 수 있습니다. 결과는 일반 도구 결과의 4,000자 절단 대신 **`SKILL_RESULT_MAX_LENGTH = 40,000`자**까지 허용해 `pptx`의 큰 `SKILL.md`도 전체 지침을 불러올 수 있으며, 개인정보 마스킹은 동일하게 적용됩니다. 레거시 루프의 `AGENT_TOOLS`(`src/services/aiOrchestrator.ts`)에도 등록되어 있습니다.
- **형식 무관 첨부 안내 (`buildAttachmentSkillNotice`)** — 어떤 파일이든 첨부되면(`attachmentsContext || hasAttachments`) 확장자와 파싱 성공 여부와 관계없이 `### [문서 스킬 안내]`가 프롬프트에 주입됩니다. 전체 `SKILL.md` 본문은 넣지 않고 세 스킬과 `load_skill` 도구가 있다는 짧은 안내만 제공합니다. `src/services/agent/context.ts`의 `buildDocumentContext()`, `src/services/aiOrchestrator.ts`의 프롬프트 조립부, `src/components/sidebar/AiChatSidebar.tsx`(`hasAttachments: attachments.length > 0`)가 연결되어 있습니다.

---

## 4. 내장 에이전트 루프

### 에이전트 루프

- **v2 상태 기계(기본값)** — `src/services/agent/loopV2.ts`. 공급자별 어댑터(`src/services/agent/adapters/claude.ts`, `openaiCompat.ts`) 위에서 문서 확인, 시험 편집, 검증, 변경 제안 단계를 분리합니다. 도구 호출 예산·`maxTurns`·전체 타임아웃을 두고, 이전 도구 결과는 압축(`compactOldToolResults`)합니다.
- **Legacy 루프** — `src/services/agent/legacyBridge.ts`. 기존 멀티턴 도구 호출 흐름이며 설정(`hop_agent_loop_mode`)에서 전환할 수 있습니다.

### v2 루프의 기본 도구

| 도구 | 하는 일 |
| --- | --- |
| `inspect_layout` | 현재 문서(또는 시험 적용 중인 문서)의 표·셀 레이아웃 측정값과 넘침(overflow) 수치를 조회 |
| `read_document` | 문단 또는 표(`tableIndex`)의 내용을 범위 지정(`start`, `count`)으로 읽기 |
| `apply_trial_edits` | 임시 스테이징 문서에 편집 연산(`UnifiedOp`)을 시험 적용하고 레이아웃 측정값을 비교 |
| `propose_hwp_edits` | 검증된 편집안을 사이드바 Diff 제안으로 제출 (사용자가 부분 수락/거절) |
| `load_skill` | `docx`·`pptx`·`xlsx` 스킬의 전체 `SKILL.md` 지침을 필요할 때만 로드 (읽기 전용) |

모든 편집 연산은 `src/services/policyGuard.ts`의 정책 검사를 거치고, AI에게 전달되는 텍스트에는 선택적 개인정보 마스킹(`PrivacySessionMasker`)이 적용됩니다.

### 지원 공급자

- BAZE
- Anthropic Claude
- OpenAI
- Google Gemini
- Ollama (로컬 엔드포인트)
- OpenAI 호환 사용자 지정 엔드포인트

공급자와 모델에 따라 도구 호출(Tool Calling), 추론 파라미터, 엔드포인트 지원 범위가 다를 수 있습니다. 사용자 지정 공급자는 도구 호출 지원 여부를 확인해야 합니다. Hwpcolab 자체가 공급자의 API 이용권이나 API 키를 제공하지는 않습니다.

---

## 5. 빠른 시작 (Quickstart)

### 5.1 설치 파일 다운로드

Windows 10/11 64-bit 사용자는 [GitHub Releases](https://github.com/inter-schema/Hwpcolab/releases/latest)에서 배포 파일을 내려받을 수 있습니다. **최신 공개 릴리스 v0.2.3에는 NSIS 설치 파일(.exe)과 MSI 설치 파일(.msi)이 제공됩니다.** (이 브랜치의 Kordoc 엔진·문서 스킬 변경은 아직 공개 릴리스 전입니다.)

| 배포 파일 | 추천 대상 | 설치 방법 |
| --- | --- | --- |
| **NSIS 설치 파일 (.exe)** | 일반 사용자 | 설치 마법사를 실행한 뒤 시작 메뉴에서 HOP-Claw 실행 |
| **MSI 설치 파일 (.msi)** | 조직의 표준 소프트웨어 배포 | Windows Installer로 설치 |

> Portable ZIP은 v0.2.3 릴리스 자산에 포함되어 있지 않습니다. 릴리스 없이 이 브랜치를 바로 쓰려면 [12. 개발 환경 및 소스 실행](#12-개발-환경-및-소스-실행)을 따르세요.

### 5.2 AI 공급자 설정

1. 앱 상단의 설정을 엽니다.
2. BAZE, Claude, OpenAI, Gemini, Ollama 또는 OpenAI 호환 사용자 지정 공급자를 선택합니다.
3. 선택한 공급자에서 발급받은 API 키와 모델 정보를 입력합니다. Ollama 등 로컬 엔드포인트도 설정할 수 있습니다.
4. 사용자 지정 공급자를 사용하는 경우 해당 모델의 도구 호출(Tool Calling) 지원 여부도 확인합니다.

### 5.3 새 문서를 만들거나 기존 문서 열기

- **새 문서:** 상단 문서 메뉴에서 새 빈 문서(.hwp 또는 .hwpx)를 선택합니다.
- **기존 문서:** 열기를 눌러 편집할 HWP/HWPX 파일을 선택합니다.
- **참고자료:** AI 사이드바의 파일 첨부 영역에 DOCX, PPTX, XLSX, PDF, HWP/HWPX, TXT 등의 자료를 추가합니다.

### 5.4 AI에게 작업 요청하기

AI 사이드바에 원하는 결과를 자연어로 입력합니다.

예시:

- "이 메모를 보고서 형태로 작성하고 제목과 소제목을 구성해줘."
- "현재 문서의 문장을 공문서 개조식 어투로 통일해줘."
- "첨부한 예산표를 참고해 문서의 빈 표를 채워줘."
- "표 너비가 인쇄 영역을 넘지 않도록 조정하고 잘린 셀을 확인해줘."

빈 문서에서는 제목·문단·표를 추가하는 방식으로 초안을 만들 수 있습니다. 기존 문서에서는 현재 내용과 표 구조를 읽고 필요한 부분을 수정하도록 요청할 수 있습니다.

### 5.5 변경사항 검토하고 저장하기

기본 모드에서는 AI가 문서 전체를 무조건 덮어쓰지 않고 **변경 제안(Diff)**을 만듭니다.

1. 변경 전·후 내용과 변경 위치를 확인합니다.
2. 필요한 항목만 수락하고, 불필요한 항목은 거부합니다.
3. 직접 편집한 내용과 AI가 반영한 내용을 확인합니다.
4. 저장을 눌러 HWP/HWPX 파일로 내보냅니다.

설정에서 즉시 반영 모드를 선택할 수도 있습니다. 중요한 문서는 검토 모드를 사용하는 것을 권장합니다.

### 버전 메모

- **이 브랜치(PR #4, 릴리스 전)** — Kordoc 엔진 교체, `docx`·`pptx`·`xlsx` 문서 스킬 온디맨드 로딩, 형식 무관 첨부 스킬 안내, PPTX/PPT 첨부의 Kordoc 파싱.
- **v0.2.3(최신 공개 릴리스)** — 파일 드래그 앤 드롭 개선(다중 파일·Windows WebView2 네이티브 드롭), 문서 로딩 애니메이션, Windows HWP/HWPX 기본 앱 설정 지원, v2 에이전트 루프 기본화.
- **v0.2.2** — 표 편집 대상 탐색 개선, 표 좌표 회귀 테스트, Tauri 개발·빌드 명령 npm 통일, 비 Windows 환경의 Node 경로 보완, CI 검증 범위 조정.

---

## 6. 어떤 문서 작업을 할 수 있나요?

### 6.1 빈 문서에서 초안 작성

메모, 개요, 문장, 간단한 요구사항을 입력하면 문서 구조에 맞춰 작성하도록 요청할 수 있습니다.

- 제목과 단계별 소제목 작성
- 본문 문단 추가 및 내용 확장
- 글머리표·번호 목록 구성
- 표 생성 및 데이터 입력
- 문단 정렬과 기본 서식 적용

새 빈 HWP/HWPX 문서 세션과 제목·문단·표 추가 연산을 지원합니다. 문서의 목적, 독자, 분량, 목차 등을 구체적으로 지시할수록 결과를 조정하기 쉽습니다.

### 6.2 기존 문서 공동 편집

문서 전체 또는 선택 영역을 대상으로 수정안을 제안합니다.

- 맞춤법·띄어쓰기·문장 흐름 교정
- 긴 문단 요약 및 개조식 변환
- 문체·용어·표기 통일
- 문장 또는 문단 교체·추가
- 글꼴, 크기, 굵기, 색상, 자간 변경
- 문단 정렬, 들여쓰기, 줄 간격 조정
- 번호 및 글머리표 목록 적용

> 여기서 '공동 편집'은 **사람과 AI가 한 문서에서 제안·검토·적용을 반복하는 협업**을 뜻합니다. 여러 사용자가 동시에 접속하는 실시간 공동 편집 서비스는 아닙니다.

### 6.3 참고자료를 이용한 문서 작성

여러 파일에서 추출한 내용을 AI 작업 컨텍스트로 함께 제공합니다. 어떤 형식의 파일이 첨부되든 문서 스킬을 쓸 수 있다는 안내가 함께 주입됩니다.

| 참고자료 | 처리 방식 |
| --- | --- |
| HWP / HWPX | Kordoc `extract_markdown` + `inspect_document`로 본문과 표 구조 추출 |
| PPTX / PPT | Kordoc `extract_markdown`으로 슬라이드 텍스트 추출 (`DOTX` 선택·드롭도 허용) |
| DOCX | 브라우저 OOXML 파서로 본문 및 표의 텍스트 추출 |
| XLSX / XLS / CSV | SheetJS로 시트별 데이터와 표 형태 추출 |
| PDF | `pdfjs-dist` 로컬 워커로 페이지 텍스트 추출 (최대 30페이지) |
| TXT / MD / JSON | 텍스트 내용 읽기 |
| PNG / JPG / JPEG | 이미지 파일 첨부 및 문서 삽입 경로 제공 |

예를 들어 기존 공문서 양식을 열고 PDF 사업계획서와 Excel 예산표를 함께 첨부한 뒤, 참고자료를 근거로 본문과 표를 채우도록 요청할 수 있습니다.

### 6.4 표와 데이터 구조 편집

표의 내용뿐 아니라 구조와 서식도 편집합니다.

- 새 표 생성 및 셀 내용 채우기
- 행·열 추가 및 삭제
- 셀 병합·해제·분할
- 셀 정렬, 배경색, 테두리 설정
- 열 너비, 행 높이, 셀 여백 조정
- 표를 본문 인쇄 가능 영역에 맞추기
- 표 안에 표 삽입 (**HWPX 전용**)

중첩 표는 HWPX에서 지원합니다. 레거시 HWP 바이너리 문서에는 중첩 표 연산을 적용하지 않도록 방어합니다. 텍스트·문단·표 행 단위 편집은 Kordoc 네이티브 경로가, 세분화된 표/레이아웃 연산은 호환 모듈이 처리합니다(3.3절 참고).

### 6.5 문서 서식과 페이지 구성

- 글자 및 문단 스타일 조정
- 1~3단 편집
- 이미지 삽입 및 위치 지정
- 직인 이미지 배치
- 머리말·꼬리말 추가
- 쪽 번호 및 각주 삽입
- 페이지 여백 조정

### 6.6 레이아웃 측정과 수정 검증

레이아웃 문제를 감으로만 수정하지 않습니다.

1. 문서와 표의 너비·셀 배치·넘침 상태를 측정합니다.
2. 수정안을 임시 복사본에 시험 적용합니다.
3. 수정 전후 측정값을 비교합니다.
4. 검증 결과와 주의사항을 변경 제안에 표시합니다.

표 너비 초과, 셀 내용 잘림, 행 높이 부족, 셀 여백 등의 문제를 점검하고 조정할 수 있습니다.

---

## 7. 레이아웃 검증 시연

아래 캡처는 기존 샘플 문서에서 레이아웃 진단과 수정 과정을 보여줍니다.

| 수정 전 | AI 진단 및 시험 적용 | 수정 후 |
| :---: | :---: | :---: |
| ![수정 전 레이아웃](docs/images/02a_layout_before.png) | ![AI 진단 진행](docs/images/02b_ai_reasoning_trace.png) | ![수정 후 레이아웃](docs/images/02c_layout_after.png) |

AI는 표의 인쇄 가능 폭과 셀 내용을 확인하고, 시험 적용 및 재측정을 거쳐 변경 제안을 구성합니다. 결과는 문서와 작업 조건에 따라 달라질 수 있습니다.

---

## 8. 작성 선호사항 (Writing Memory)

반복해서 사용하는 문서 양식과 작성 스타일을 메모리로 만들어 다음 작업에 재사용할 수 있습니다.

- 여러 참고 문서에서 공통 문체·어투·용어·표기 규칙 추출
- 표 구성과 제목 번호 체계 등 반복 서식 정리
- 문서 유형별 작성 규칙 저장 및 선택 적용
- 메모리 내용의 변경 전후 비교와 선택 반영

![작성 선호사항 및 개인정보 안내](docs/images/06_writing_memory_guide.png)

작성 선호사항 생성 시에는 입력 문서와 생성 결과에 개인정보 패턴을 검사·비식별화하는 처리가 포함됩니다. 패턴 기반 처리이므로 모든 개인정보를 완벽하게 탐지한다고 보장하지는 않습니다.

---

## 9. 지원 범위와 현재 제한사항

| 항목 | 지원 범위 및 제한 |
| --- | --- |
| 문서 형식 | HWP 및 HWPX 열기·편집·저장 |
| 신규 작성 | 빈 HWP/HWPX 문서에서 제목·문단·표 작성 |
| 첨부 참고자료 | HWP/HWPX·PPTX/PPT(Kordoc), DOCX, XLSX/XLS/CSV, PDF, TXT/MD/JSON, 이미지 |
| 문서 엔진 런타임 | Kordoc 사이드카는 **Node.js 20 이상** 필요 (앱 번들 옆 `resources/kordoc/node(.exe)` 또는 시스템 `PATH`) |
| Kordoc 네이티브 편집 범위 | 텍스트·문단·표 행 단위 편집 중심. 셀 정렬/배경/테두리/병합·분할/크기/이미지/중첩 표 등은 호환 모듈(`hwpx_xml_ops.mjs`, `hwp_xml_ops.mjs`)로 처리 |
| 문서 스킬 보조 스크립트 | Python 3, LibreOffice `soffice`, `pandoc`, `pdftoppm`, `python-pptx`, `openpyxl` 등은 **선택 사항이며 번들되지 않음**. 사용자 PC에 있을 때만 실행 가능. 기본 읽기/파싱은 Kordoc으로 동작 |
| 표 안의 표 | HWPX 전용. 레거시 HWP에서는 지원하지 않음 |
| 첨부 파일 크기 | 파일당 최대 128 MiB (ZIP 항목 수·압축 해제 크기 한도 검사 포함) |
| PDF | 텍스트 추출은 최대 30페이지까지 |
| 이미지 입력 | 파일을 문서에 삽입할 수 있으나 이미지 내용을 자동으로 읽어 문서 구조로 변환하지는 않음 |
| 실시간 공동 편집 | 여러 사용자가 동시에 편집하는 온라인 공동 편집은 지원하지 않음 |

**스케치나 사진을 문서로 바꾸는 작업에 관해:** 현재 PNG/JPG 첨부는 이미지 삽입을 위한 경로로 처리됩니다. 스케치 안의 글씨·도형·화살표를 자동 인식해 제목·문단·표로 변환하는 시각 이해 기능은 아직 제공하지 않습니다.

---

## 10. 개인정보와 AI 데이터 처리

Hwpcolab은 문서 파싱과 편집을 로컬 데스크톱 환경의 WASM(`rhwp` 뷰어) 및 Node.js 사이드카(`resources/kordoc`) 엔진에서 수행합니다. 다만 **로컬 문서 처리와 AI 추론은 구분해야 합니다.**

- AI 요청에는 문서에서 추출한 텍스트, 표 구조, 선택 영역, 첨부자료의 추출 내용 및 사용자의 지시가 포함될 수 있습니다.
- 원격 AI 공급자를 선택하면 해당 프롬프트 내용이 선택한 공급자의 서버로 전송됩니다.
- Ollama 등 로컬 모델 엔드포인트를 사용하면 해당 로컬 환경에서 추론하도록 구성할 수 있습니다.
- 일반 AI 요청의 개인정보 자동 마스킹은 선택 기능이며 기본값은 꺼져 있습니다. 켜면 주민등록번호, 전화번호, 이메일, 라벨이 붙은 계좌번호 등의 패턴을 가명 토큰으로 치환합니다. `load_skill`로 불러온 스킬 지침에도 동일한 마스킹이 적용됩니다.
- 사용자는 특정 내용이나 셀을 AI 전송 제외 대상으로 지정할 수 있습니다.
- 작성 선호사항 생성에는 별도의 개인정보 패턴 검사·비식별화 처리가 있습니다.

정규식 기반 마스킹은 누락이나 오탐이 발생할 수 있습니다. 민감한 문서는 자동 마스킹에만 의존하지 말고 전송 전에 직접 검토하거나 로컬 모델을 사용하십시오. 공급자의 데이터 보관·학습 정책은 각 공급자의 약관을 확인해야 합니다.

---

## 11. AI 공급자

- BAZE
- Anthropic Claude
- OpenAI
- Google Gemini
- Ollama
- OpenAI 호환 사용자 지정 엔드포인트

공급자와 모델에 따라 도구 호출, 추론 파라미터, 엔드포인트 지원 범위가 다를 수 있습니다. 사용자 지정 공급자는 도구 호출 지원 여부를 확인해야 합니다.

---

## 12. 개발 환경 및 소스 실행

### 필수 요구 사항

- Windows 10/11 64-bit (Tauri 데스크톱 앱 빌드·실행 대상)
- Node.js **20 이상** (Kordoc 최소 요구 사항, CI는 22 사용)
- Rust 및 Cargo 1.75 이상 (Tauri 데스크톱 빌드 시)
- Kordoc 런타임 의존성은 `resources/kordoc/vendor/`에 벤더링되어 있어 앱 실행 시 `npm install`이 필요 없습니다.

### 설치 및 실행

```bash
git clone -b feat/kordoc-engine-and-doc-skills https://github.com/inter-schema/Hwpcolab.git
cd Hwpcolab
npm ci
npm run dev          # Vite 개발 서버 (http://localhost:3000) + Kordoc 개발 브리지
```

Tauri 데스크톱 개발 모드:

```bash
npm run tauri dev
```

### 테스트·검사·빌드

```bash
# 단위/회귀 테스트 (vitest run) — PR #4 기준 62개 파일 / 472개 테스트
npm test

# 타입 검사 (tsc --noEmit)
npm run lint

# 프런트엔드 프로덕션 빌드 (tsc && vite build → dist/)
npm run build

# 의존성 보안 감사 (CI 게이트와 동일: high 이상 0건)
npm audit --audit-level=high
```

Playwright 기반 E2E 스크립트(공급자·에이전트 루프, 작성 선호사항, 시각 검증 등)는 `tests/`에 있으며 `node tests/e2e_providers_loops.mjs`, `node tests/e2e_writing_memory.mjs`처럼 직접 실행합니다. (`tests/e2e_*.mjs`는 Chromium/Playwright 환경과 필요 시 API 키가 필요합니다.)

### CI (GitHub Actions — `Beta validation`)

`main`·`Beta` 대상 PR과 푸시에서 다음 작업이 실행됩니다.

| 작업 | 실행 환경 | 내용 |
| --- | --- | --- |
| `Sync dependency lockfiles` | ubuntu-latest, Node 22 | `package-lock.json`·`Cargo.lock`·변경된 Rust 소스의 `rustfmt` 정리를 필요 시 PR 브랜치에 커밋 |
| `Frontend tests and build` | ubuntu-latest, Node 22 | `npm ci` → `npm audit --audit-level=high` → `npm test` → `npm run build` |
| `Windows Rust tests` | windows-latest | `rustfmt --check`, `cargo clippy --locked -- -D warnings`, `cargo test --locked` |

### 웹 UI 프리뷰 스크린샷 재현

네이티브 Tauri 창 캡처 없이, 빌드된 프런트엔드를 브라우저에서 띄워 같은 화면을 캡처할 수 있습니다. `vite preview`도 `npm run dev`와 같은 `/__hop_claw_api/*` 개발 브리지를 붙여 주므로 샘플 HWP 문서가 Kordoc 어댑터를 통해 열립니다.

```bash
npm run build
npm run preview -- --port 4173 --strictPort
# 다른 터미널에서 (Chromium/Chrome 예시)
chrome --headless=new --no-sandbox --disable-gpu --hide-scrollbars \
  --window-size=1280,800 --virtual-time-budget=10000 \
  --screenshot=docs/screenshots/web-ui-preview.png http://127.0.0.1:4173/
```

> 이 방법으로 만든 이미지는 **브라우저 웹 UI 프리뷰**이며, 네이티브 Tauri 데스크톱 창이 아닙니다. Tauri 런타임의 실제 동작(네이티브 파일 대화상자, WebView2, Tauri IPC)은 Windows에서 `npm run tauri dev` 또는 설치 릴리스로 확인해야 합니다.

### Windows 패키징

```powershell
npm run tauri build
```

빌드 결과는 Tauri의 release 및 bundle 출력 디렉터리에 생성됩니다. 배포 형태와 도구 체인에 따라 산출물 구성이 달라질 수 있습니다.

---

## 13. 디렉터리 구조 (주요 경로)

```text
├─ src/
│  ├─ components/            헤더 툴바·HOP 에디터 호스트·AI 사이드바·파일 드롭 존·Diff 오버레이
│  ├─ core/
│  │  ├─ rhwpEngine.ts       rhwp WASM 뷰어 엔진 (렌더링·페이지 지오메트리, 유지)
│  │  ├─ multiFileParser.ts  첨부 파싱 (HWP/HWPX·PPTX/PPT는 Kordoc, DOCX·XLSX·PDF 등)
│  │  └─ runtimeInvoke.ts    Tauri invoke ↔ Vite 개발 브리지(/__hop_claw_api/*) 분기
│  ├─ services/
│  │  ├─ aiOrchestrator.ts   프롬프트 조립·레거시 루프·v2 루프 호출
│  │  ├─ agent/
│  │  │  ├─ loopV2.ts        내장 에이전트 v2 상태 기계 루프 (기본값)
│  │  │  ├─ toolRuntime.ts   도구 실행·결과 절단·개인정보 마스킹 (load_skill 포함)
│  │  │  ├─ context.ts       문서 컨텍스트 조립 (형식 무관 스킬 안내 주입)
│  │  │  ├─ skills.ts        문서 스킬 로더 (buildAttachmentSkillNotice)
│  │  │  ├─ legacyBridge.ts  레거시 루프 브리지
│  │  │  └─ adapters/        Claude · OpenAI 호환(OpenAI/Gemini/Ollama/BAZE/사용자 지정) 어댑터
│  │  └─ providers/          공급자 설정·요청 처리
│  └─ store/                 Zustand 문서/설정 상태
├─ src-tauri/
│  └─ src/commands/kordoc_bridge.rs   Kordoc Node 사이드카 Rust 브리지
├─ resources/
│  ├─ kordoc/
│  │  ├─ vendor/kordoc/      kordoc@4.26.40 CJS 번들·hayro-pdf.wasm·LICENSE/NOTICE/THIRD_PARTY
│  │  ├─ vendor/deps/        Kordoc 런타임 의존성 (cfb, jszip, markdown-it, zod, fflate 등)
│  │  ├─ scripts/            kordoc_extract.cjs · kordoc_edit.cjs · lib/kordoc.cjs
│  │  │                      hwpx_xml_ops.mjs · hwp_xml_ops.mjs · cell-inspect.js · vendor/rhwp
│  │  └─ templates/blank.hwp 빈 HWP 5.x A4 템플릿
│  └─ skills/
│     ├─ docx/ pptx/ xlsx/   Anthropic 문서 스킬 원본 (SKILL.md, LICENSE.txt, scripts/)
│     ├─ ATTRIBUTION.md      출처·라이선스 기록 (Apache-2.0)
│     └─ README.md           스킬 로딩 방식·선택적 런타임 의존성 안내
├─ public/vendor/rhwp/       rhwp.js · rhwp_bg.wasm (WASM 뷰어, 유지)
├─ samples/                  샘플 HWP/HWPX/XLSX 문서
├─ docs/
│  ├─ images/                레이아웃 검증·작성 선호사항 캡처
│  └─ screenshots/web-ui-preview.png   웹 UI 프리뷰 스크린샷 (브라우저 캡처)
└─ tests/                    E2E·검증 스크립트
```

---

## 14. 기술 구성

| 구성 요소 | 역할 |
| --- | --- |
| Tauri v2 | Windows 데스크톱 애플리케이션 셸 |
| React 19 / TypeScript | 사용자 인터페이스와 문서 작업 흐름 |
| @rhwp/core (`public/vendor/rhwp/*`, `src/core/rhwpEngine.ts`) | WASM 기반 HWP/HWPX 렌더링 및 레이아웃 측정 (유지) |
| Kordoc 4.26.40 (`resources/kordoc/`) | Node.js 20+ 사이드카 기반 문서 파싱·편집·생성 엔진 (HWP/HWPX/DOCX/PPTX/XLSX/PDF, MIT) |
| 호환 계층 (`hwpx_xml_ops.mjs`, `hwp_xml_ops.mjs`) | Kordoc 패치 API가 다루지 않는 세분화 표/레이아웃 연산 |
| Document Skills (`resources/skills/`, `skills.ts`) | `docx`·`pptx`·`xlsx` 스킬 온디맨드 로더 (`load_skill`, Apache-2.0) |
| 내장 에이전트 (`src/services/agent/`) | v2 상태 기계 루프(기본)·레거시 루프, 도구 실행, 문맥 압축, 공급자 어댑터 |
| Policy Guard (`policyGuard.ts`) | 편집 연산의 정책·호환성 검사 |
| Writing Memory | 문서 작성 스타일 추출 및 재사용 |

---

## 15. 라이선스 및 오픈소스 기반

본 프로젝트는 **[GNU General Public License v3.0](./LICENSE)**에 따라 배포됩니다.

주요 기반 프로젝트:

- [@rhwp/core](https://github.com/hahnlee/rhwp) — WASM 기반 HWP/HWPX 문서 엔진 (뷰어로 유지)
- [Kordoc](https://github.com/chrisryugj/kordoc) — 한국 문서 파싱·편집·생성 엔진 v4.26.40 (MIT, `resources/kordoc/vendor/kordoc/LICENSE`·`NOTICE`·`THIRD_PARTY`)
- [Anthropic Skills](https://github.com/anthropics/skills) — `docx`·`pptx`·`xlsx` 문서 스킬 (Apache-2.0, `resources/skills/ATTRIBUTION.md`)
- [golbin/hop](https://github.com/golbin/hop) — 한글 문서 뷰어 및 웹 편집 인터페이스 기반
- [SheetJS CFB](https://github.com/SheetJS/sheetjs) — OLE/CFB 복합 파일 처리 기반

각 오픈소스 구성 요소의 저작권과 라이선스는 해당 프로젝트 및 배포 파일의 고지를 따릅니다.
