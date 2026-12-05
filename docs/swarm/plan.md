# 구현 계획서 (Implementation Plan): HOP-Claw Rust 전환 완료 및 PRD 정합성 검증

- **작성 시각**: 2026-11-26
- **참조 설계서**: [`docs/swarm/feature-spec.md`](./feature-spec.md), [`docs/local_ai_hwp_spec.md`](../local_ai_hwp_spec.md)
- **상태**: **전 단계 구현 및 정리 완료**

---

## 1. 작업 범위 및 완료 요약

1. **오프라인/피처 게이트 크레이트 연결 완료**:
   - 루트 `Cargo.toml`의 `[workspace.dependencies]`에 모든 내부 크레이트(`hopclaw-doc`, `hopclaw-hwp5`, `hopclaw-hwpx`, `hopclaw-ops`, `hopclaw-privacy`, `hopclaw-attach`, `hopclaw-ai`, `hopclaw-memory`)와 외부 네이티브 크레이트(`ts-rs = "10.1"`, `keyring = "3.6"`, `calamine = "0.26"`, `lopdf = "0.34"`)를 등록하였다.
   - `hopclaw-types` (`ts-bindings`), `hopclaw-ai` (`os-keyring`), `hopclaw-attach` (`excel-calamine`, `pdf-lopdf`), `hopclaw-doc` (`hopclaw-hwp5` 네이티브 HWP 5.0 인스펙션 및 Markdown 추출) 구현을 실제 크레이트 API와 연결하였다.

2. **TS 파사드 전환 (`EngineBackend::Rust` 기본값 + `claw-hwp` 자동 폴백)**:
   - `EngineBackend`의 기본값을 `Rust`로 전환하였다.
   - `src-tauri/src/commands/claw_bridge.rs` 및 `crates/hopclaw-devbridge/src/lib.rs`에 `apply_unified_ops`, `get_engine_backend`, `set_engine_backend`를 추가하고, `inspect_document`·`extract_markdown`·`apply_unified_ops`가 모두 순수 Rust 엔진(`hopclaw-doc`, `hopclaw-ops`, `hopclaw-hwpx`, `hopclaw-hwp5`)을 먼저 실행한 뒤 실패 시에만 `claw-hwp` Node.js 스크립트로 폴백하도록 구성하였다 (`Shadow` 모드에서는 양쪽 실행 후 결과 비교).
   - 프론트엔드 `src/store/useDocStore.ts`, `src/services/aiOrchestrator.ts`, `src/services/agent/loopV2.ts`, `src/services/agent/toolRuntime.ts`가 모두 `apply_unified_ops`를 기본 호출하고 구 목업/실패 환경에서만 `execute_claw_ops`로 폴백하도록 연결하였다.

3. **디스크 스냅샷 기반 세션 Undo/Redo 및 `E_STALE_REVISION` 가드 반영**:
   - `SessionManager`의 `rev_0.bin .. rev_N.bin` 스냅샷 히스토리를 제어하는 `undo_document_session`, `redo_document_session` Tauri 명령 및 DevBridge 핸들러를 구현하였다.
   - `useDocStore`의 `undoLastChange`, `redoLastChange`를 디스크 세션 리비전과 연동하고, `HeaderToolbar.tsx`에 다시 실행(`#header-redo-btn`) 버튼과 `App.tsx`에 `Ctrl+Z` / `Ctrl+Shift+Z` (`Ctrl+Y`) 단축키를 연결하였다.
   - `DiffItem` 생성 시 `baseRevision`을 기록하고, `acceptDiffItem` / `acceptAllDiffs` 및 `apply_unified_ops`에서 문서 리비전이 변경된 경우 `E_STALE_REVISION`으로 차단 및 배너 안내를 표시하도록 구현하였다.

4. **프로젝트 정리 및 TypeScript Strict 모드 적용**:
   - `resources/claw-hwp/scripts/pack.py`, `unpack.py`, `validate.py` 3개 보조 Python 스크립트를 `crates/hopclaw-hwpx/src/tooling.rs` (`pack_dir_to_hwpx`, `unpack_hwpx_to_dir`, `validate_hwpx_detailed`)로 대체하고 삭제하였다.
   - 핵심 `claw-hwp` JS 스크립트(`create.js`, `hwpx-edit.js`, `extract_text.js`, `cell-inspect.js`, `cell-patch.js`)는 원형 보존하였다.
   - 루트 `tsconfig.json`에 `"strict": true`를 적용하고 전체 TypeScript 컴파일 및 테스트 스위트를 검증하였다.
