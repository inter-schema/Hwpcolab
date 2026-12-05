# 기능 설계서 (Feature Specification): HOP-Claw Rust 이관 및 통합 아키텍처 (PRD 대조 완료본)

- **작성 시각**: 2026-11-26
- **기준 PRD**: `/docs/local_ai_hwp_spec.md` (Local AI HWP/HWPX Collaborative Studio)
- **프로젝트 루트**: `/` (`Cargo.toml` 11-크레이트 워크스페이스 + `src-tauri/` + `src/` React Strict TS 프론트엔드)
- **전환 상태**: **완료 (Phase 0 ~ Phase 2 통합 및 TS 파사드 Rust 기본 전환 완료)**

---

## 0. PRD 대조 및 아키텍처 전환 요약 (PRD Reconciliation Matrix)

| 영역 | PRD 요구사항 (`/docs/local_ai_hwp_spec.md`) | Rust 크레이트 / TS 파사드 구현 위치 | 상태 |
|---|---|---|---|
| **1. 뷰어 및 브리지** | `rhwp` WASM Canvas 2D 뷰어, 물리 페이지 번호, 줌/핏, 셀/본문 선택 앵커, 레이아웃 메트릭 | `src/hop-host/**` (캔버스 뷰어 유지), `crates/hopclaw-doc` (`hwpx_walker.rs`, `rhwp_adapter.rs`, `layout.rs`) | 완료 |
| **2. 문서 세션 및 Undo/Redo** | 스테이징 사본 격리 편집, 리비전 스냅샷 기반 디스크 Undo/Redo, `E_STALE_REVISION` 가드 | `src-tauri/src/state.rs` (`SessionManager`, `rev_0..rev_N.bin`), `undo_document_session`, `redo_document_session`, `src/store/useDocStore.ts`, `HeaderToolbar.tsx` | 완료 |
| **3. 33종 UnifiedOp & 공문서 컴파일러** | 33종 편집 연산, 행정안전부 공문서 규격(`setup_official_document` -> 15종 기본 연산 확장), Policy Guard G1~G6 | `crates/hopclaw-types/src/ops.rs`, `crates/hopclaw-ops` (`compiler.rs`, `official_doc.rs`, `policy_guard.rs`, `sanitize.rs`) | 완료 |
| **4. HWPX 네이티브 엔진** | OWPML XML/ZIP 조작, `mimetype` 비압축 첫 엔트리 보장, 중첩 표(`insert_nested_table`) 및 33종 연산, `pack`/`unpack`/`validate` | `crates/hopclaw-hwpx` (`archive.rs`, `package.rs`, `model.rs`, `executor.rs`, `ops/*`, `tooling.rs`) — 기존 Python 보조 스크립트 3종 대체 완료 | 완료 |
| **5. HWP 5.0 네이티브 엔진** | OLE2/CFB 바이너리 레코드 파싱/직렬화, 표/문단/스타일/객체 패치, Markdown 추출 | `crates/hopclaw-hwp5` (`cfb_container.rs`, `record.rs`, `docinfo.rs`, `section.rs`, `table.rs`, `text.rs`, `style.rs`, `layout.rs`, `objects.rs`, `executor.rs`) | 완료 |
| **6. 프라이버시 마스커** | 한국어 PII 6종 정규식 + 사용자 지정 제외 영역(표/셀/문단) 가역 토큰 치환 (`{{EXCLUDED_n}}`) | `crates/hopclaw-privacy` (`pii.rs`, `masker.rs`, `regex_util.rs`) | 완료 |
| **7. 로컬 참고자료 파서** | `.xlsx`/`.xls`(`calamine`), `.pdf`(`lopdf`), `.docx`, `.hwp`/`.hwpx`, `.csv`/`.txt` 파싱 및 프리플라이트 가드 | `crates/hopclaw-attach` (`preflight.rs`, `parser.rs`, `docx.rs`, `worker.rs`, `bin/hopclaw_attach_worker.rs`) | 완료 |
| **8. AI 에이전트 루프 & 시크릿** | Loop v2 상태 머신, 4종 도구(`inspect_layout`, `read_document`, `apply_trial_edits`, `propose_hwp_edits`), OS 키체인(`keyring`) | `crates/hopclaw-ai` (`loop_v2.rs`, `tool_runtime.rs`, `proxy.rs`, `secret_store.rs`, `adapters/*`), `src/services/aiOrchestrator.ts` | 완료 |
| **9. 작문 메모리 (Writing Memory)** | YAML frontmatter 파싱, 3계층 메모리(`global`/`category`/`template`), 토큰 예산 기반 프롬프트 주입 | `crates/hopclaw-memory` (`frontmatter.rs`, `store.rs`, `injection.rs`, `diff.rs`, `generate.rs`, `refine.rs`) | 완료 |
| **10. Strangler Fig & 폴백** | 기본 백엔드 즉시 `EngineBackend::Rust` 전환, 실패 시에만 핵심 `claw-hwp` JS 스크립트로 폴백 (`Shadow` 비교 모드 지원) | `src-tauri/src/commands/claw_bridge.rs`, `crates/hopclaw-devbridge/src/lib.rs`, `src/store/useDocStore.ts` (`apply_unified_ops` -> `execute_claw_ops` 폴백) | 완료 |

---

## 1. 아키텍처 개요 및 불변 경계

### 1.1 유지 계층 (Unchanged Boundary)
- **React UI 컴포넌트 (`src/components/**`)**: 헤더 툴바, AI 채팅 사이드바, Diff 리뷰 카드, 설정 모달, 작성 메모리 모달, 인라인 편집 팝오버 등 모든 UI 컴포넌트와 Tailwind 스타일, DOM ID(`#header-undo-btn`, `#header-redo-btn` 등)는 그대로 유지한다.
- **HOP Canvas 2D 뷰어 (`src/hop-host/**`, `public/vendor/rhwp/*`)**: 브라우저 내 60fps Canvas 2D 렌더링, 마우스 히트 테스트, 오버레이 좌표계는 WASM `rhwp` 뷰어가 전담한다.
- **핵심 `claw-hwp` JS 스크립트 (`resources/claw-hwp/scripts/*.js`)**: `create.js`, `hwpx-edit.js`, `extract_text.js`, `cell-inspect.js`, `cell-patch.js` 및 `vendor/`는 Strangler Fig 폴백 및 `Shadow` 비교 검증용 레퍼런스 엔진으로 원형 보존한다.
- **보조 Python 스크립트 제거**: `pack.py`, `unpack.py`, `validate.py`는 `crates/hopclaw-hwpx/src/tooling.rs` (`pack_dir_to_hwpx`, `unpack_hwpx_to_dir`, `validate_hwpx_detailed`)로 100% 대체 후 제거하였다.

### 1.2 이관 및 연결 완료된 Rust 워크스페이스 크레이트 (11 Crates)
1. `crates/hopclaw-types`: 공통 도메인 타입, 33종 `UnifiedOp`, `EditPlan`, `EngineBackend`(기본값 `Rust`), `HopclawError`(`E_STALE_REVISION`, `E_OP_UNSUPPORTED_FORMAT` 등), `ts-bindings` (`ts-rs` 연동).
2. `crates/hopclaw-doc`: HWPX 재귀 테이블 워커(`hwpx_walker.rs`), HWP 5.0 테이블/메트릭 검사(`rhwp_adapter.rs` + `hopclaw-hwp5`), 레이아웃 이슈 리포트(`layout.rs`), Strangler 라우터(`strangler.rs`).
3. `crates/hopclaw-ops`: `OpTranslator` + `officialDocCompiler` + `policyGuard` (G1~G6) + `sanitize` 통합 컴파일러.
4. `crates/hopclaw-hwpx`: 순수 Rust HWPX ZIP/XML 패키지 리더/라이터, 33종 연산 실행기(`executor.rs`), `validate`/`unpack`/`pack` 도구(`tooling.rs`).
5. `crates/hopclaw-hwp5`: 순수 Rust HWP 5.0 CFB/레코드 코덱, 32종 연산 실행기(`insert_nested_table`은 `E_OP_UNSUPPORTED_FORMAT`), 네이티브 Markdown/Inspection 추출기.
6. `crates/hopclaw-privacy`: 한국어 PII 6종 마스킹 및 제외 영역 가역 토큰화(`PrivacySessionMasker`).
7. `crates/hopclaw-attach`: 프리플라이트 가드, `calamine` 기반 Excel(`excel-calamine`), `lopdf` 기반 PDF(`pdf-lopdf`), DOCX/HWP/HWPX/CSV 파서 및 서브프로세스 워커.
8. `crates/hopclaw-ai`: 멀티 프로바이더 어댑터, 에이전트 루프 v2, 도구 런타임, SSRF 방어 HTTP 프록시, `keyring` 기반 OS 키체인(`os-keyring`).
9. `crates/hopclaw-memory`: 작문 메모리 저장소, YAML frontmatter 파서, 프롬프트 주입 및 Diff 기반 규칙 추출.
10. `crates/hopclaw-devbridge`: 로컬 HTTP 브리지(`/__hop_claw_api/:cmd`, `/fonts/*`)로 Tauri 런타임과 동일한 Rust 명령 실행 및 `claw-hwp` 폴백 제공.
11. `src-tauri`: Tauri v2 데스크톱 호스트 (`SessionManager` 리비전 스냅샷, `apply_unified_ops`, `undo_document_session`, `redo_document_session` 포함).

---

## 2. 오프라인 피처 게이트 크레이트 연결 명세

| 크레이트 | Cargo 피처 게이트 | 대상 워크스페이스 크레이트 | 구현 요약 |
|---|---|---|---|
| `ts-rs = "10.1"` | `ts-bindings` | `crates/hopclaw-types` | `export_typescript_bindings()` 함수를 통해 공유 타입 정의 및 TS 스키마 검증 지원 |
| `keyring = "3.6"` | `os-keyring` | `crates/hopclaw-ai` | `KeyringSecretStore`가 OS 네이티브 키체인(`hop-claw` 서비스)에 API 키를 저장/조회/삭제하며, 헤드리스 환경에서는 `StubSecretStore`로 자동 폴백 |
| `calamine = "0.26"` | `excel-calamine` | `crates/hopclaw-attach` | `.xlsx`, `.xls` 통합문서의 전 시트를 순회하여 Markdown 표와 `structured_data` JSON으로 변환 |
| `lopdf = "0.34"` | `pdf-lopdf` | `crates/hopclaw-attach` | `.pdf` 문서의 페이지별(최대 30페이지) 텍스트를 순수 Rust로 추출하고 암호화 여부를 감지 |
| `hopclaw-hwp5` / `rhwp` | `native-rhwp` (기본 HWP5 내장) | `crates/hopclaw-doc` | `hopclaw_hwp5::inspect_hwp5` 및 `extract_hwp5_markdown`을 기본 연결하여 외부 바이너리 없이 `.hwp` 표/셀 메트릭 및 Markdown 추출 |

---

## 3. TS 파사드 전환 및 Strangler Fig 라우팅 (`EngineBackend::Rust` 기본)

1. **기본 백엔드 (`EngineBackend::Rust`)**:
   - `crates/hopclaw-types/src/doc.rs`의 `EngineBackend` 기본값과 `src/store/useDocStore.ts`의 `engineBackend` 초기값은 모두 `"rust"`로 설정되어 있다.
   - `HOPCLAW_ENGINE_BACKEND=rust|node|shadow` 환경변수 또는 런타임 IPC `set_engine_backend` / `get_engine_backend`로 전환 가능하다.
2. **문서 편집 파이프라인 (`apply_unified_ops` -> `execute_claw_ops` 자동 폴백)**:
   - 프론트엔드(`useDocStore.ts`, `aiOrchestrator.ts`, `loopV2.ts`, `toolRuntime.ts`)의 모든 문서 생성·편집·시험 적용은 우선 `apply_unified_ops` IPC를 호출한다.
   - `apply_unified_ops`는 Rust 백엔드에서:
     1. 세션 `base_revision`과 현재 리비전을 대조하여 불일치 시 즉시 `E_STALE_REVISION` 에러를 반환한다.
     2. `hopclaw_ops::compile_edit_plan`으로 `UnifiedOp[]`를 컴파일한다.
     3. `.hwpx`는 `hopclaw_hwpx::execute_hwpx_edit_plan_model`, `.hwp`는 `hopclaw_hwp5::execute_hwp5_plan`으로 순수 Rust에서 실행한다.
     4. 만약 미지원 케이스나 오류가 발생하면 즉시 `fallback_payload_json`을 이용해 핵심 `claw-hwp` JS 스크립트(`hwpx-edit.js` / `create.js`)로 자동 폴백한다.
     5. 성공 시 `SessionManager::commit_revision_from_staging`을 호출해 `rev_{N}.bin` 디스크 스냅샷을 커밋하고 새 `revision` 번호를 반환한다.

---

## 4. 디스크 기반 세션 Undo/Redo 및 `E_STALE_REVISION` 명세

1. **스테이징 디스크 스냅샷 (`rev_0.bin .. rev_N.bin`)**:
   - 문서를 열거나(`open_document_session`) 새 문서를 만들면(`create_blank_session`), 세션 전용 임시 디렉터리에 `rev_0.bin` 초기 스냅샷이 기록된다.
   - 편집 연산이 적용될 때마다 `rev_{revision}.bin`이 갱신되며, Undo 이후 새로운 편집이 일어나면 상위 분기(`rev_{revision+1..max_revision}.bin`)는 정리된다.
2. **Undo / Redo 실행 (`undo_document_session`, `redo_document_session`)**:
   - `useDocStore.undoLastChange()` 및 `useDocStore.redoLastChange()`는 세션 ID가 존재할 때 백엔드의 `undo_document_session` / `redo_document_session`을 호출하여 스테이징 파일을 이전/다음 리비전 스냅샷으로 원자적 복원하고 바이트 배열과 `can_undo`, `can_redo`, `revision`을 동기화한다.
   - 헤더 툴바의 되돌리기(`#header-undo-btn`, `Ctrl+Z`) 및 다시 실행(`#header-redo-btn`, `Ctrl+Shift+Z` / `Ctrl+Y`) 버튼과 단축키에 연결되어 있다.
3. **오래된 Diff 적용 차단 (`E_STALE_REVISION`)**:
   - AI가 수정안을 제안할 때 각 `DiffItem`에 제안 시점의 문서 `baseRevision`이 태깅된다.
   - 이후 사용자가 수동 편집이나 다른 Diff 적용, 또는 Undo/Redo를 수행하여 문서 `revision`이 변경된 상태에서 구 `DiffItem` 적용을 시도하면 프론트엔드 및 백엔드 양단에서 `E_STALE_REVISION`을 감지하여 데이터 손상을 방지하고 재검증 안내 배너(`#diff-apply-error-banner`)를 표시한다.

---

## 5. 설계 결정 사항 (Design Decisions D-01 ~ D-15) 최종 확인

- **D-01**: `rhwp` WASM 뷰어는 프론트엔드 캔버스 렌더링용으로 유지하고, 백엔드 문서 인스펙션/추출은 `hopclaw-doc` + `hopclaw-hwp5` 순수 Rust로 수행한다.
- **D-02**: `.hwp`(HWP 5.0)에서 `insert_nested_table` 요청 시 조용히 무시하지 않고 `E_OP_UNSUPPORTED_FORMAT`을 명시적으로 반환한다.
- **D-03**: 에이전트 루프 v2는 Rust(`hopclaw-ai`)와 TS(`src/services/agent/loopV2.ts`) 양쪽에서 동일한 4종 도구 스키마와 정책 가드를 공유하며 trial 실행은 `apply_unified_ops`를 통해 Rust 엔진에서 수행한다.
- **D-04**: HTTP 프록시(`hopclaw-ai::proxy`)는 프라이빗 IP / 로컬호스트 SSRF 정책을 검증하되, 사용자가 명시적으로 선택한 로컬 Ollama 엔드포인트(`127.0.0.1:11434`)만 허용한다.
- **D-05**: 단위 변환은 `1 mm = 7200 / 25.4 HWPUNIT` (`HwpUnit`, `Mm`) 타입으로 통일한다.
- **D-06**: 첨부 파일 파싱은 50MB/30페이지 프리플라이트 제한과 타임아웃 격리를 적용한다.
- **D-07**: HWPX XML 패치는 미인식 네임스페이스 속성과 기존 스타일 ID를 보존하며 `mimetype`을 ZIP 첫 번째 비압축 엔트리로 기록한다.
- **D-08**: Tauri IPC 명령 이름과 JSON 페이로드 구조는 기존 프론트엔드 및 테스트 스위트와 100% 하위 호환을 유지한다.
- **D-09**: `crates/hopclaw-devbridge`를 통해 Vite/Playwright 환경에서도 Tauri와 동일한 엔드포인트를 제공한다.
- **D-10**: 모든 문서 수정은 원본 파일을 직접 덮어쓰지 않고 스테이징 디렉터리 내 사본과 `rev_N.bin` 스냅샷에서 이루어진다.
- **D-11**: `DiffItem`은 생성 시점의 `baseRevision`을 기록하고, 적용 시 현재 리비전과 다르면 `E_STALE_REVISION`으로 차단한다.
- **D-12**: API 키는 `keyring` 기반 OS 키체인(`os-keyring` 피처)에 보관하며, 실패 시 메모리 스텁으로 안전하게 폴백한다.
- **D-13**: 작문 메모리(`.md`)는 atomic temp-file rename 방식으로 저장한다.
- **D-14**: 코퍼스 샘플(`.hwp`/`.hwpx`)에 대해 Rust 엔진과 `claw-hwp` 레퍼런스 간 구조·텍스트 동등성을 보장한다.
- **D-15**: `claw-hwp` JS 스크립트(`resources/claw-hwp/scripts/*.js`)는 원형 그대로 보존하여 폴백 엔진으로만 호출하며, 라이선스 감사 결과는 `crates/hopclaw-hwp5/PORTING.md` §1에 문서화하였다.
