//! Kordoc Node 사이드카 브리지.
//! 문서 파싱·검사·편집·생성 연산을 `resources/kordoc/scripts` 어댑터로 실행한다.
//! 기존 Tauri 커맨드 이름(`inspect_document`, `extract_markdown`, `execute_claw_ops`)과
//! 반환 형태는 프런트엔드 호환을 위해 유지한다.

use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::process::Stdio;
use tauri::{AppHandle, Manager};
use tokio::io::AsyncWriteExt;
use tokio::process::Command;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct KordocExecResult {
    pub ok: bool,
    pub stdout_json: serde_json::Value,
    pub stderr: String,
}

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
                let in_kordoc = exe_dir.join("resources").join("kordoc").join("node.exe");
                if in_kordoc.is_file() {
                    return in_kordoc;
                }
            }
        }
        if let Ok(local_app) = std::env::var("LOCALAPPDATA") {
            let p = PathBuf::from(local_app)
                .join("Programs")
                .join("nodejs")
                .join("node.exe");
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
                let in_kordoc = exe_dir.join("resources").join("kordoc").join("node");
                if in_kordoc.is_file() {
                    return in_kordoc;
                }
            }
        }
        for candidate in &["/usr/local/bin/node", "/usr/bin/node"] {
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
            .join("kordoc")
            .join("scripts")
            .join(script_name);
        if up_candidate.exists() {
            return Ok(up_candidate);
        }

        let candidate = resource_dir
            .join("resources")
            .join("kordoc")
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
                .join("kordoc")
                .join("scripts")
                .join(script_name);
            if portable_candidate.exists() {
                return Ok(portable_candidate);
            }
            let portable_up = exe_dir
                .join("_up_")
                .join("resources")
                .join("kordoc")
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
        .join("kordoc")
        .join("scripts")
        .join(script_name);
    if dev_path.exists() {
        return Ok(dev_path);
    }
    Err(format!(
        "Script not found: {} (tried: {:?})",
        script_name, dev_path
    ))
}

fn resolve_script_path(app: &AppHandle, script_name: &str) -> Result<PathBuf, String> {
    let p = resolve_script_path_inner(app, script_name)?;
    Ok(strip_unc_prefix(p))
}

/// 1) 문서 구조 및 셀 텍스트 전수 검사 (kordoc_extract.cjs --inspect --with-cell-text)
#[tauri::command]
pub async fn inspect_document(
    app: AppHandle,
    file_path: String,
) -> Result<serde_json::Value, String> {
    let script = resolve_script_path(&app, "kordoc_extract.cjs")?;
    let file_path = strip_unc_prefix(PathBuf::from(file_path));
    let output = new_node_command()
        .arg(&script)
        .arg("--inspect")
        .arg("--with-cell-text")
        .arg(&file_path)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .await
        .map_err(|e| format!("Failed to spawn node kordoc_extract.cjs: {}", e))?;

    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).to_string());
    }
    let stdout_str = String::from_utf8_lossy(&output.stdout);
    serde_json::from_str(&stdout_str)
        .map_err(|e| format!("Invalid JSON from inspect: {} (raw: {})", e, stdout_str))
}

/// 2) 문서 마크다운 텍스트 추출 (kordoc_extract.cjs --format markdown)
#[tauri::command]
pub async fn extract_markdown(app: AppHandle, file_path: String) -> Result<String, String> {
    let script = resolve_script_path(&app, "kordoc_extract.cjs")?;
    let file_path = strip_unc_prefix(PathBuf::from(file_path));
    let output = new_node_command()
        .arg(&script)
        .arg("--format")
        .arg("markdown")
        .arg(&file_path)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .await
        .map_err(|e| format!("Failed to spawn node kordoc_extract.cjs: {}", e))?;

    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).to_string());
    }
    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

/// 3) Kordoc 어댑터(kordoc_edit.cjs)로 배치 패치 실행. .hwp/.hwpx 공통 진입점이며
///    기존 Tauri 커맨드 이름(execute_claw_ops)과 반환 형태는 UI 호환을 위해 유지한다.
#[tauri::command]
pub async fn execute_claw_ops(
    app: AppHandle,
    is_hwpx: bool,
    payload_json: String,
) -> Result<KordocExecResult, String> {
    let script_name = "kordoc_edit.cjs";
    let script = resolve_script_path(&app, script_name)?;

    let mut cmd = new_node_command();
    cmd.kill_on_drop(true);
    let mut child = cmd
        .arg(&script)
        .arg(if is_hwpx { "--is-hwpx" } else { "--is-hwp" })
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

    let output =
        match tokio::time::timeout(std::time::Duration::from_secs(60), child.wait_with_output())
            .await
        {
            Ok(res) => res.map_err(|e| e.to_string())?,
            Err(_) => {
                return Err(
                    "Kordoc 실행 타임아웃: 60초 내에 프로세스가 응답하지 않았습니다.".to_string(),
                );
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

    Ok(KordocExecResult {
        ok,
        stdout_json: parsed,
        stderr: stderr_str,
    })
}
