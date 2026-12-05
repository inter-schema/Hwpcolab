use std::path::PathBuf;

use hopclaw_ai::{persistent_secret_store, SecretStore};
use serde::Serialize;
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SecretBackendStatusPayload {
    pub backend: &'static str,
    pub encrypted_at_rest: bool,
    pub label: &'static str,
}

fn resolve_vault_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("앱 데이터 경로 조회 실패: {e}"))?;
    Ok(data_dir.join("secrets"))
}

fn secret_store_for(app: &AppHandle) -> Result<std::sync::Arc<dyn SecretStore>, String> {
    let dir = resolve_vault_dir(app)?;
    Ok(persistent_secret_store(dir))
}

fn status_payload_for(backend: &str) -> SecretBackendStatusPayload {
    match backend {
        "os-keyring" => SecretBackendStatusPayload {
            backend: "os-keyring",
            encrypted_at_rest: true,
            label: "OS 키링 보안 저장소",
        },
        _ => SecretBackendStatusPayload {
            backend: "encrypted-vault",
            encrypted_at_rest: true,
            label: "로컬 AEAD 암호화 볼트 (0600)",
        },
    }
}

#[tauri::command]
pub async fn save_api_key(
    app: AppHandle,
    provider: String,
    api_key: String,
) -> Result<SecretBackendStatusPayload, String> {
    let key = provider.trim();
    if key.is_empty() {
        return Err("공급자(provider) 식별자가 비어 있습니다.".to_string());
    }
    let store = secret_store_for(&app)?;
    if api_key.trim().is_empty() {
        store
            .delete_secret(key)
            .await
            .map_err(|e| format!("API 키 삭제 실패: {e}"))?;
        return Ok(status_payload_for(store.backend_name()));
    }
    store
        .set_secret(key, api_key.trim())
        .await
        .map_err(|e| format!("API 키 안전 저장 실패: {e}"))?;
    Ok(status_payload_for(store.backend_name()))
}

#[tauri::command]
pub async fn load_api_key(app: AppHandle, provider: String) -> Result<Option<String>, String> {
    let key = provider.trim();
    if key.is_empty() {
        return Ok(None);
    }
    let store = secret_store_for(&app)?;
    store
        .get_secret(key)
        .await
        .map_err(|e| format!("API 키 로드 실패: {e}"))
}

#[tauri::command]
pub async fn delete_api_key(app: AppHandle, provider: String) -> Result<(), String> {
    let key = provider.trim();
    if key.is_empty() {
        return Ok(());
    }
    let store = secret_store_for(&app)?;
    store
        .delete_secret(key)
        .await
        .map_err(|e| format!("API 키 삭제 실패: {e}"))?;
    Ok(())
}

#[tauri::command]
pub async fn get_secret_backend_status(
    app: AppHandle,
) -> Result<SecretBackendStatusPayload, String> {
    let store = secret_store_for(&app)?;
    Ok(status_payload_for(store.backend_name()))
}
