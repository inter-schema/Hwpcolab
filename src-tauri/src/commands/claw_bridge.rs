use crate::state::AppState;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use tokio::io::AsyncWriteExt;
use tokio::process::Command;
use tauri::{AppHandle, Manager, State};

pub use hopclaw_types::ClawExecResult;
use hopclaw_types::EngineBackend;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

fn resolve_node_binary() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        if let Ok(exe_path) = std::env::current_exe() {
            if let Some(exe_dir) = exe_path.parent() {
                let next_to_exe = exe_dir.join("node.exe");
                if next_to_exe.is_file() {
                    return next_to_exe;
                }
                let in_res = exe_dir.join("resources").join("node.exe");
                if in_res.is_file() {
                    return in_res;
                }
                let in_claw = exe_dir.join("resources").join("claw-hwp").join("node.exe");
                if in_claw.is_file() {
                    return in_claw;
                }
            }
        }
        if let Ok(local_app) = std::env::var("LOCALAPPDATA") {
            let p = PathBuf::from(local_app).join("Programs").join("nodejs").join("node.exe");
            if p.is_file() {
                return p;
            }
        }
        for candidate in &[
            r"C:\Program Files\nodejs\node.exe",
            r"C:\Program Files (x86)\nodejs\node.exe",
        ] {
            let p = PathBuf::from(candidate);
            if p.is_file() {
                return p;
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        if let Ok(exe_path) = std::env::current_exe() {
            if let Some(exe_dir) = exe_path.parent() {
                let next_to_exe = exe_dir.join("node");
                if next_to_exe.is_file() {
                    return next_to_exe;
                }
                let in_res = exe_dir.join("resources").join("node");
                if in_res.is_file() {
                    return in_res;
                }
                let in_claw = exe_dir.join("resources").join("claw-hwp").join("node");
                if in_claw.is_file() {
                    return in_claw;
                }
            }
        }
        for candidate in &[
            "/usr/local/bin/node",
            "/usr/bin/node",
        ] {
            let p = PathBuf::from(candidate);
            if p.is_file() {
                return p;
            }
        }
    }
    PathBuf::from("node")
}

// `mut` below is only needed on Windows (creation_flags); on Linux
// clippy -D warnings would fail without this, while the Windows build
// still needs the mutable binding. Same Linux-only issue as the
// 2026-11-04 QA branch fix, which Main never picked up.
#[cfg_attr(not(target_os = "windows"), allow(unused_mut))]
fn new_node_command() -> Command {
    let node_bin = resolve_node_binary();
    let mut cmd = Command::new(node_bin);
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

fn strip_unc_prefix(path: PathBuf) -> PathBuf {
    let s = path.to_string_lossy();
    if let Some(stripped) = s.strip_prefix(r"\\?\UNC\") {
        PathBuf::from(format!(r"\\{}", stripped))
    } else if let Some(stripped) = s.strip_prefix(r"\\?\") {
        PathBuf::from(stripped)
    } else {
        path
    }
}

fn resolve_script_path_inner(app: &AppHandle, script_name: &str) -> Result<PathBuf, String> {
    if let Ok(resource_dir) = app.path().resource_dir() {
        // Tauri v2 maps "../resources/..." to "_up_/resources/..." in resource_dir
        let up_candidate = resource_dir
            .join("_up_")
            .join("resources")
            .join("claw-hwp")
            .join("scripts")
            .join(script_name);
        if up_candidate.exists() {
            return Ok(up_candidate);
        }

        let candidate = resource_dir
            .join("resources")
            .join("claw-hwp")
            .join("scripts")
            .join(script_name);
        if candidate.exists() {
            return Ok(candidate);
        }
    }
    // Exe 옆에 resources 폴더가 있는 포터블 실행 환경 지원
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            let portable_candidate = exe_dir
                .join("resources")
                .join("claw-hwp")
                .join("scripts")
                .join(script_name);
            if portable_candidate.exists() {
                return Ok(portable_candidate);
            }
            let portable_up = exe_dir
                .join("_up_")
                .join("resources")
                .join("claw-hwp")
                .join("scripts")
                .join(script_name);
            if portable_up.exists() {
                return Ok(portable_up);
            }
        }
    }
    // 개발 모드 폴백 경로
    let current = std::env::current_dir().map_err(|e| e.to_string())?;
    let root = if current.ends_with("src-tauri") {
        current.parent().unwrap_or(&current).to_path_buf()
    } else {
        current
    };
    let dev_path = root
        .join("resources")
        .join("claw-hwp")
        .join("scripts")
        .join(script_name);
    if dev_path.exists() {
        return Ok(dev_path);
    }
    Err(format!("Script not found: {} (tried: {:?})", script_name, dev_path))
}

fn resolve_script_path(app: &AppHandle, script_name: &str) -> Result<PathBuf, String> {
    let p = resolve_script_path_inner(app, script_name)?;
    Ok(strip_unc_prefix(p))
}

async fn inspect_document_node(app: &AppHandle, file_path: &Path) -> Result<serde_json::Value, String> {
    let script = resolve_script_path(app, "extract_text.js")?;
    let output = new_node_command()
        .arg(&script)
        .arg("--inspect")
        .arg("--with-cell-text")
        .arg(file_path)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .await
        .map_err(|e| format!("Failed to spawn node extract_text.js: {}", e))?;

    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).to_string());
    }
    let stdout_str = String::from_utf8_lossy(&output.stdout);
    serde_json::from_str(&stdout_str)
        .map_err(|e| format!("Invalid JSON from inspect: {} (raw: {})", e, stdout_str))
}

async fn extract_markdown_node(app: &AppHandle, file_path: &Path) -> Result<String, String> {
    let script = resolve_script_path(app, "extract_text.js")?;
    let output = new_node_command()
        .arg(&script)
        .arg("--format")
        .arg("markdown")
        .arg(file_path)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .await
        .map_err(|e| format!("Failed to spawn node extract_text.js: {}", e))?;

    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).to_string());
    }
    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

async fn inspect_document_rust(bytes: Vec<u8>) -> Result<hopclaw_doc::InspectDocumentResult, String> {
    tokio::task::spawn_blocking(move || {
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            hopclaw_doc::inspect_document_bytes(&bytes, true)
        }))
        .map_err(|_| "panic in hopclaw_doc::inspect_document_bytes".to_string())?
        .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("inspect_document_rust task join error: {e}"))?
}

async fn extract_document_markdown_rust(bytes: Vec<u8>) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            hopclaw_doc::extract_document_markdown_bytes(&bytes)
        }))
        .map_err(|_| "panic in hopclaw_doc::extract_document_markdown_bytes".to_string())?
        .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("extract_document_markdown_rust task join error: {e}"))?
}

/// 1) 문서 구조 및 셀 텍스트 전수 검사 (Strangler router: rust [default + fallback] | shadow | node)
#[tauri::command]
pub async fn inspect_document(
    app: AppHandle,
    state: State<'_, AppState>,
    file_path: String,
) -> Result<serde_json::Value, String> {
    let file_path = strip_unc_prefix(PathBuf::from(file_path));
    let backend = state.engine_backend();

    match backend {
        EngineBackend::Node => inspect_document_node(&app, &file_path).await,
        EngineBackend::Rust => {
            let bytes = tokio::fs::read(&file_path)
                .await
                .map_err(|e| format!("Failed to read document {:?}: {}", file_path, e))?;
            match inspect_document_rust(bytes).await {
                Ok(res) => serde_json::to_value(res).map_err(|e| e.to_string()),
                Err(rust_err) => {
                    eprintln!(
                        "[claw_bridge][rust->node fallback] inspect_document rust failed on {:?}: {}",
                        file_path, rust_err
                    );
                    inspect_document_node(&app, &file_path).await
                }
            }
        }
        EngineBackend::Shadow => {
            let bytes = tokio::fs::read(&file_path)
                .await
                .map_err(|e| format!("Failed to read document {:?}: {}", file_path, e))?;
            let rust_outcome = inspect_document_rust(bytes).await;
            let node_outcome = inspect_document_node(&app, &file_path).await;

            match (&rust_outcome, &node_outcome) {
                (Ok(rust_res), Ok(node_json)) => {
                    if let Err(diff) = hopclaw_doc::inspect_shadow_diff(node_json, rust_res) {
                        eprintln!(
                            "[claw_bridge][shadow] inspect_document mismatch on {:?}: {}",
                            file_path, diff
                        );
                    }
                    serde_json::to_value(rust_res).map_err(|e| e.to_string())
                }
                (Ok(rust_res), Err(_)) => serde_json::to_value(rust_res).map_err(|e| e.to_string()),
                (Err(rust_err), Ok(node_json)) => {
                    eprintln!(
                        "[claw_bridge][shadow] inspect_document rust failed on {:?}: {}",
                        file_path, rust_err
                    );
                    Ok(node_json.clone())
                }
                (Err(rust_err), Err(node_err)) => Err(format!(
                    "inspect_document failed in both rust ({rust_err}) and node ({node_err})"
                )),
            }
        }
    }
}

/// 2) 문서 마크다운 텍스트 추출 (Strangler router: rust [default + fallback] | shadow | node)
#[tauri::command]
pub async fn extract_markdown(
    app: AppHandle,
    state: State<'_, AppState>,
    file_path: String,
) -> Result<String, String> {
    let file_path = strip_unc_prefix(PathBuf::from(file_path));
    let backend = state.engine_backend();

    match backend {
        EngineBackend::Node => extract_markdown_node(&app, &file_path).await,
        EngineBackend::Rust => {
            let bytes = tokio::fs::read(&file_path)
                .await
                .map_err(|e| format!("Failed to read document {:?}: {}", file_path, e))?;
            match extract_document_markdown_rust(bytes).await {
                Ok(md) => Ok(md),
                Err(rust_err) => {
                    eprintln!(
                        "[claw_bridge][rust->node fallback] extract_markdown rust failed on {:?}: {}",
                        file_path, rust_err
                    );
                    extract_markdown_node(&app, &file_path).await
                }
            }
        }
        EngineBackend::Shadow => {
            let bytes = tokio::fs::read(&file_path)
                .await
                .map_err(|e| format!("Failed to read document {:?}: {}", file_path, e))?;
            let rust_outcome = extract_document_markdown_rust(bytes).await;
            let node_outcome = extract_markdown_node(&app, &file_path).await;

            match (rust_outcome, node_outcome) {
                (Ok(rust_md), Ok(node_md)) => {
                    if let Err(diff) = hopclaw_doc::markdown_shadow_diff(&node_md, &rust_md) {
                        eprintln!(
                            "[claw_bridge][shadow] extract_markdown mismatch on {:?}: {}",
                            file_path, diff
                        );
                    }
                    Ok(rust_md)
                }
                (Ok(rust_md), Err(_)) => Ok(rust_md),
                (Err(rust_err), Ok(node_md)) => {
                    eprintln!(
                        "[claw_bridge][shadow] extract_markdown rust failed on {:?}: {}",
                        file_path, rust_err
                    );
                    Ok(node_md)
                }
                (Err(rust_err), Err(node_err)) => Err(format!(
                    "extract_markdown failed in both rust ({rust_err}) and node ({node_err})"
                )),
            }
        }
    }
}

async fn execute_claw_ops_node(
    app: &AppHandle,
    is_hwpx: bool,
    payload_json: &str,
) -> Result<ClawExecResult, String> {
    let script_name = if is_hwpx { "hwpx-edit.js" } else { "create.js" };
    let script = resolve_script_path(app, script_name)?;

    let mut cmd = new_node_command();
    cmd.kill_on_drop(true);
    let mut child = cmd
        .arg(&script)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed to spawn {}: {}", script_name, e))?;

    if let Some(mut stdin) = child.stdin.take() {
        stdin
            .write_all(payload_json.as_bytes())
            .await
            .map_err(|e| e.to_string())?;
        stdin.shutdown().await.map_err(|e| e.to_string())?;
    }

    let output = match tokio::time::timeout(
        std::time::Duration::from_secs(30),
        child.wait_with_output(),
    )
    .await
    {
        Ok(res) => res.map_err(|e| e.to_string())?,
        Err(_) => {
            return Err("claw 실행 타임아웃: 30초 내에 프로세스가 응답하지 않았습니다.".to_string());
        }
    };
    let stdout_str = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let stderr_str = String::from_utf8_lossy(&output.stderr).to_string();

    let parsed: serde_json::Value = serde_json::from_str(&stdout_str).unwrap_or_else(|_| {
        serde_json::json!({ "status": "error", "raw_stdout": stdout_str, "stderr": stderr_str })
    });

    let ok = output.status.success()
        && (parsed.get("status").and_then(|v| v.as_str()) == Some("success")
            || parsed.get("ok").and_then(|v| v.as_bool()) == Some(true));

    Ok(ClawExecResult {
        ok,
        stdout_json: parsed,
        stderr: stderr_str,
    })
}

/// 3) .hwp (create.js) 또는 .hwpx (hwpx-edit.js) 배치 패치 실행 (Node 폴백 브릿지)
#[tauri::command]
pub async fn execute_claw_ops(
    app: AppHandle,
    is_hwpx: bool,
    payload_json: String,
) -> Result<ClawExecResult, String> {
    execute_claw_ops_node(&app, is_hwpx, &payload_json).await
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyUnifiedOpsRequest {
    #[serde(default)]
    pub session_id: Option<String>,
    pub staging_path: String,
    pub is_hwpx: bool,
    pub ops: Vec<hopclaw_types::UnifiedOp>,
    #[serde(default)]
    pub tables_meta: Vec<hopclaw_types::TableCoordinateMeta>,
    #[serde(default)]
    pub base_revision: Option<u64>,
    #[serde(default)]
    pub is_new_document: bool,
    #[serde(default)]
    pub fallback_payload_json: Option<String>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyUnifiedOpsResponse {
    pub ok: bool,
    pub backend_used: String,
    pub revision: u64,
    pub can_undo: bool,
    pub can_redo: bool,
    pub bytes: Vec<u8>,
    pub tables_meta: Vec<hopclaw_types::TableCoordinateMeta>,
    pub doc_markdown: String,
}

fn execute_unified_ops_pure_rust(
    is_hwpx: bool,
    is_new_document: bool,
    input_bytes: Option<&[u8]>,
    ops: &[hopclaw_types::UnifiedOp],
    tables_meta: &[hopclaw_types::TableCoordinateMeta],
) -> Result<Vec<u8>, String> {
    let format = if is_hwpx {
        hopclaw_types::DocFormat::Hwpx
    } else {
        hopclaw_types::DocFormat::Hwp5
    };
    let plan = hopclaw_ops::compile_edit_plan(format, ops, tables_meta, is_new_document)
        .map_err(|e| format!("{}: {}", e.code, e.message))?;

    match plan {
        hopclaw_types::EditPlan::Hwpx(hwpx_plan) => {
            hopclaw_hwpx::execute_hwpx_edit_plan_model(input_bytes.unwrap_or(&[]), &hwpx_plan)
                .map_err(|e| format!("{}: {}", e.code, e.message))
        }
        hopclaw_types::EditPlan::Hwp5(hwp5_plan) => {
            let out = hopclaw_hwp5::execute_hwp5_plan(input_bytes, &hwp5_plan)
                .map_err(|e| format!("{}: {}", e.code, e.message))?;
            Ok(out.bytes)
        }
    }
}

/// 4) Rust 기본 엔진(`hopclaw-ops` -> `hopclaw-hwpx` / `hopclaw-hwp5`) 기반 통합 편집 실행
/// - `base_revision` 불일치 시 `E_STALE_REVISION` 반환
/// - `EngineBackend::Rust` (기본값): Rust 엔진 즉시 실행, 실패 시에만 `claw-hwp` Node 스크립트로 폴백
/// - `EngineBackend::Shadow`: Rust와 `claw-hwp`를 모두 실행해 결과 비교 로그 기록 후 Rust 결과 채택
#[tauri::command]
pub async fn apply_unified_ops(
    app: AppHandle,
    state: State<'_, AppState>,
    req: ApplyUnifiedOpsRequest,
) -> Result<ApplyUnifiedOpsResponse, String> {
    let staging_path = strip_unc_prefix(PathBuf::from(&req.staging_path));

    // 1. E_STALE_REVISION verification against SessionManager if session_id & base_revision exist
    if let (Some(sid), Some(expected_rev)) = (&req.session_id, req.base_revision) {
        if let Ok(info) = state.sessions.snapshot_info_sync(sid) {
            let current_rev = info.revision;
            if current_rev != expected_rev {
                return Err(format!(
                    "E_STALE_REVISION: 문서 버전이 변경되었습니다 (제안 기준 rev={expected_rev}, 현재 rev={current_rev}). 변경 사항을 다시 검증해 주세요."
                ));
            }
        }
    }

    let existing_bytes: Option<Vec<u8>> = if req.is_new_document {
        None
    } else {
        tokio::fs::read(&staging_path).await.ok().filter(|b| !b.is_empty())
    };

    let backend = state.engine_backend();
    let mut backend_used = "rust".to_string();

    let mutated_bytes: Vec<u8> = match backend {
        EngineBackend::Rust | EngineBackend::Shadow => {
            let is_hwpx = req.is_hwpx;
            let is_new_document = req.is_new_document;
            let ops_clone = req.ops.clone();
            let tables_clone = req.tables_meta.clone();
            let input_clone = existing_bytes.clone();

            let rust_res = tokio::task::spawn_blocking(move || {
                std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                    execute_unified_ops_pure_rust(
                        is_hwpx,
                        is_new_document,
                        input_clone.as_deref(),
                        &ops_clone,
                        &tables_clone,
                    )
                }))
                .map_err(|_| "panic in execute_unified_ops_pure_rust".to_string())?
            })
            .await
            .map_err(|e| format!("apply_unified_ops task join error: {e}"))?;

            if backend == EngineBackend::Shadow {
                if let Some(ref payload_json) = req.fallback_payload_json {
                    let shadow_tmp = staging_path.with_extension(if req.is_hwpx {
                        "shadow.hwpx"
                    } else {
                        "shadow.hwp"
                    });
                    if let Some(ref b) = existing_bytes {
                        let _ = tokio::fs::write(&shadow_tmp, b).await;
                    }
                    let shadow_payload = payload_json.replace(
                        &req.staging_path,
                        &shadow_tmp.to_string_lossy(),
                    );
                    if let Ok(node_exec) =
                        execute_claw_ops_node(&app, req.is_hwpx, &shadow_payload).await
                    {
                        if !node_exec.ok {
                            eprintln!(
                                "[claw_bridge][shadow] node execution failed while testing shadow parity: {}",
                                node_exec.stderr
                            );
                        }
                    }
                    let _ = tokio::fs::remove_file(&shadow_tmp).await;
                }
            }

            match rust_res {
                Ok(bytes) => bytes,
                Err(rust_err) => {
                    eprintln!(
                        "[claw_bridge][rust->node fallback] apply_unified_ops rust failed: {}",
                        rust_err
                    );
                    if let Some(ref payload_json) = req.fallback_payload_json {
                        let exec = execute_claw_ops_node(&app, req.is_hwpx, payload_json).await?;
                        if !exec.ok {
                            return Err(format!(
                                "Rust 엔진 오류({rust_err}) 후 claw-hwp 폴백도 실패했습니다: {}",
                                exec.stderr
                            ));
                        }
                        backend_used = "node-fallback".to_string();
                        tokio::fs::read(&staging_path)
                            .await
                            .map_err(|e| format!("폴백 결과 파일 읽기 실패: {e}"))?
                    } else {
                        return Err(rust_err);
                    }
                }
            }
        }
        EngineBackend::Node => {
            backend_used = "node".to_string();
            let Some(ref payload_json) = req.fallback_payload_json else {
                return Err("Node 백엔드 실행을 위한 payload_json이 없습니다.".to_string());
            };
            let exec = execute_claw_ops_node(&app, req.is_hwpx, payload_json).await?;
            if !exec.ok {
                return Err(format!("claw-hwp 실행 실패: {}", exec.stderr));
            }
            tokio::fs::read(&staging_path)
                .await
                .map_err(|e| format!("결과 파일 읽기 실패: {e}"))?
        }
    };

    // Commit to staging disk & SessionManager undo/redo snapshot history
    let (revision, can_undo, can_redo) = if let Some(ref sid) = req.session_id {
        let info = state
            .sessions
            .commit_revision_sync(sid, req.base_revision, &mutated_bytes)
            .map_err(|e| format!("{}: {}", e.code, e.message))?;
        let (_, _, cu, cr) = state
            .sessions
            .session_metrics(sid)
            .unwrap_or((1, mutated_bytes.len() as u64, true, false));
        (info.revision, cu, cr)
    } else if let Some(info) = state
        .sessions
        .record_write_if_tracked(&staging_path, &mutated_bytes)
        .map_err(|e| format!("{}: {}", e.code, e.message))?
    {
        (info.revision, true, false)
    } else {
        crate::state::write_bytes_atomically(&staging_path, &mutated_bytes)
            .map_err(|e| e.message)?;
        (req.base_revision.unwrap_or(0) + 1, true, false)
    };

    let inspected = inspect_document_rust(mutated_bytes.clone())
        .await
        .ok();
    let tables_meta = inspected
        .and_then(|i| i.tables)
        .unwrap_or_default();
    let doc_markdown = extract_document_markdown_rust(mutated_bytes.clone())
        .await
        .unwrap_or_default();

    Ok(ApplyUnifiedOpsResponse {
        ok: true,
        backend_used,
        revision,
        can_undo,
        can_redo,
        bytes: mutated_bytes,
        tables_meta,
        doc_markdown,
    })
}

#[tauri::command]
pub fn get_engine_backend(state: State<'_, AppState>) -> String {
    match state.engine_backend() {
        EngineBackend::Rust => "rust".to_string(),
        EngineBackend::Shadow => "shadow".to_string(),
        EngineBackend::Node => "node".to_string(),
    }
}

#[tauri::command]
pub fn set_engine_backend(state: State<'_, AppState>, backend: String) -> Result<String, String> {
    let parsed = match backend.trim().to_ascii_lowercase().as_str() {
        "rust" => EngineBackend::Rust,
        "shadow" => EngineBackend::Shadow,
        "node" => EngineBackend::Node,
        other => return Err(format!("지원하지 않는 엔진 백엔드입니다: {other}")),
    };
    state.set_engine_backend(parsed);
    Ok(get_engine_backend(state))
}
