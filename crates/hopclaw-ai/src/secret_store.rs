use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, RwLock};

use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use chacha20poly1305::aead::{rand_core::RngCore, Aead, KeyInit, OsRng};
use chacha20poly1305::{ChaCha20Poly1305, Nonce};
use serde::{Deserialize, Serialize};
use tempfile::NamedTempFile;
use zeroize::Zeroizing;

use crate::error::AiError;
use crate::types::BoxFuture;

/// Abstraction over OS keyring / encrypted local secret storage.
pub trait SecretStore: Send + Sync {
    fn get_secret<'a>(&'a self, key: &'a str) -> BoxFuture<'a, Result<Option<String>, AiError>>;
    fn set_secret<'a>(
        &'a self,
        key: &'a str,
        value: &'a str,
    ) -> BoxFuture<'a, Result<(), AiError>>;
    fn delete_secret<'a>(&'a self, key: &'a str) -> BoxFuture<'a, Result<bool, AiError>>;

    fn backend_name(&self) -> &'static str {
        "memory"
    }
}

/// In-memory store reserved for unit test harnesses.
#[derive(Debug, Default)]
pub struct StubSecretStore {
    entries: Arc<RwLock<HashMap<String, String>>>,
}

impl StubSecretStore {
    pub fn new() -> Self {
        Self::default()
    }
}

impl SecretStore for StubSecretStore {
    fn get_secret<'a>(&'a self, key: &'a str) -> BoxFuture<'a, Result<Option<String>, AiError>> {
        Box::pin(async move {
            let guard = self.entries.read().map_err(|e| {
                AiError::SecretStore(format!("SecretStore read lock poisoned: {e}"))
            })?;
            Ok(guard.get(key).cloned())
        })
    }

    fn set_secret<'a>(
        &'a self,
        key: &'a str,
        value: &'a str,
    ) -> BoxFuture<'a, Result<(), AiError>> {
        Box::pin(async move {
            let mut guard = self.entries.write().map_err(|e| {
                AiError::SecretStore(format!("SecretStore write lock poisoned: {e}"))
            })?;
            guard.insert(key.to_string(), value.to_string());
            Ok(())
        })
    }

    fn delete_secret<'a>(&'a self, key: &'a str) -> BoxFuture<'a, Result<bool, AiError>> {
        Box::pin(async move {
            let mut guard = self.entries.write().map_err(|e| {
                AiError::SecretStore(format!("SecretStore write lock poisoned: {e}"))
            })?;
            Ok(guard.remove(key).is_some())
        })
    }
}

#[derive(Debug, Serialize, Deserialize)]
struct VaultEnvelope {
    v: u8,
    nonce: String,
    ciphertext: String,
}

/// Persistent AEAD-encrypted local file vault (`0600` permissions on Unix) used
/// when an OS Secret Service daemon is absent (e.g., headless Linux or sandbox).
#[derive(Debug)]
pub struct EncryptedFileSecretVault {
    vault_dir: PathBuf,
    lock: Mutex<()>,
}

impl EncryptedFileSecretVault {
    pub fn new(vault_dir: impl Into<PathBuf>) -> Self {
        Self {
            vault_dir: vault_dir.into(),
            lock: Mutex::new(()),
        }
    }

    fn key_path(&self) -> PathBuf {
        self.vault_dir.join(".vault.key")
    }

    fn vault_path(&self) -> PathBuf {
        self.vault_dir.join("secrets.vault")
    }

    fn ensure_vault_dir(&self) -> Result<(), AiError> {
        fs::create_dir_all(&self.vault_dir).map_err(|e| {
            AiError::SecretStore(format!(
                "Failed to create vault dir {}: {e}",
                self.vault_dir.display()
            ))
        })?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&self.vault_dir, fs::Permissions::from_mode(0o700));
        }
        Ok(())
    }

    fn set_private_file_permissions(path: &Path) -> Result<(), AiError> {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(path, fs::Permissions::from_mode(0o600)).map_err(|e| {
                AiError::SecretStore(format!(
                    "Failed to set 0600 permissions on {}: {e}",
                    path.display()
                ))
            })?;
        }
        #[cfg(not(unix))]
        let _ = path;
        Ok(())
    }

    fn write_bytes_0600_atomically(dir: &Path, target: &Path, bytes: &[u8]) -> Result<(), AiError> {
        let mut temp = NamedTempFile::new_in(dir)
            .map_err(|e| AiError::SecretStore(format!("Failed to create vault temp file: {e}")))?;
        Self::set_private_file_permissions(temp.path())?;
        temp.as_file_mut()
            .write_all(bytes)
            .map_err(|e| AiError::SecretStore(format!("Failed to write vault temp file: {e}")))?;
        temp.as_file_mut()
            .flush()
            .map_err(|e| AiError::SecretStore(format!("Failed to flush vault temp file: {e}")))?;
        temp.as_file()
            .sync_all()
            .map_err(|e| AiError::SecretStore(format!("Failed to sync vault temp file: {e}")))?;
        temp.persist(target)
            .map_err(|e| AiError::SecretStore(format!("Failed to persist vault file: {}", e.error)))?;
        Self::set_private_file_permissions(target)?;
        Ok(())
    }

    fn load_or_create_master_key(&self) -> Result<Zeroizing<[u8; 32]>, AiError> {
        self.ensure_vault_dir()?;
        let kp = self.key_path();
        if kp.exists() {
            let raw = Zeroizing::new(
                fs::read(&kp).map_err(|e| AiError::SecretStore(format!("Failed to read vault key: {e}")))?,
            );
            if raw.len() != 32 {
                return Err(AiError::SecretStore(format!(
                    "Invalid vault master key length ({} bytes)",
                    raw.len()
                )));
            }
            let _ = Self::set_private_file_permissions(&kp);
            let mut key = Zeroizing::new([0u8; 32]);
            key.copy_from_slice(&raw);
            return Ok(key);
        }

        let key_bytes: [u8; 32] = ChaCha20Poly1305::generate_key(&mut OsRng).into();
        let key = Zeroizing::new(key_bytes);
        Self::write_bytes_0600_atomically(&self.vault_dir, &kp, &key[..])?;
        Ok(key)
    }

    fn read_map_locked(&self) -> Result<HashMap<String, String>, AiError> {
        let vp = self.vault_path();
        if !vp.exists() {
            return Ok(HashMap::new());
        }
        let raw = fs::read_to_string(&vp)
            .map_err(|e| AiError::SecretStore(format!("Failed to read secrets vault: {e}")))?;
        let env: VaultEnvelope = serde_json::from_str(&raw)
            .map_err(|e| AiError::SecretStore(format!("Corrupt secrets vault envelope: {e}")))?;
        if env.v != 1 {
            return Err(AiError::SecretStore(format!(
                "Unsupported vault envelope version {}",
                env.v
            )));
        }

        let nonce_raw = B64
            .decode(env.nonce.as_bytes())
            .map_err(|e| AiError::SecretStore(format!("Invalid vault nonce base64: {e}")))?;
        if nonce_raw.len() != 12 {
            return Err(AiError::SecretStore("Invalid vault nonce length".to_string()));
        }
        let ct = B64
            .decode(env.ciphertext.as_bytes())
            .map_err(|e| AiError::SecretStore(format!("Invalid vault ciphertext base64: {e}")))?;

        let key = self.load_or_create_master_key()?;
        let cipher = ChaCha20Poly1305::new_from_slice(&key[..])
            .map_err(|e| AiError::SecretStore(format!("Vault cipher init failed: {e}")))?;
        let nonce = Nonce::from_slice(&nonce_raw);
        let plaintext = Zeroizing::new(
            cipher
                .decrypt(nonce, ct.as_ref())
                .map_err(|_| AiError::SecretStore("Vault decryption failed (tampered or wrong key)".to_string()))?,
        );
        serde_json::from_slice(&plaintext)
            .map_err(|e| AiError::SecretStore(format!("Vault JSON payload corrupt: {e}")))
    }

    fn write_map_locked(&self, map: &HashMap<String, String>) -> Result<(), AiError> {
        let key = self.load_or_create_master_key()?;
        let cipher = ChaCha20Poly1305::new_from_slice(&key[..])
            .map_err(|e| AiError::SecretStore(format!("Vault cipher init failed: {e}")))?;
        let mut nonce_bytes = [0u8; 12];
        OsRng.fill_bytes(&mut nonce_bytes);
        let nonce = Nonce::from_slice(&nonce_bytes);
        let plaintext = Zeroizing::new(
            serde_json::to_vec(map)
                .map_err(|e| AiError::SecretStore(format!("Vault serialization failed: {e}")))?,
        );
        let ct = cipher
            .encrypt(nonce, plaintext.as_ref())
            .map_err(|e| AiError::SecretStore(format!("Vault encryption failed: {e}")))?;
        let env = VaultEnvelope {
            v: 1,
            nonce: B64.encode(nonce_bytes),
            ciphertext: B64.encode(ct),
        };
        let encoded = serde_json::to_vec_pretty(&env)
            .map_err(|e| AiError::SecretStore(format!("Vault envelope serialization failed: {e}")))?;
        Self::write_bytes_0600_atomically(&self.vault_dir, &self.vault_path(), &encoded)
    }

    pub fn get_sync(&self, key: &str) -> Result<Option<String>, AiError> {
        let _guard = self
            .lock
            .lock()
            .map_err(|e| AiError::SecretStore(format!("Vault lock poisoned: {e}")))?;
        let map = self.read_map_locked()?;
        Ok(map.get(key).cloned())
    }

    pub fn set_sync(&self, key: &str, value: &str) -> Result<(), AiError> {
        let _guard = self
            .lock
            .lock()
            .map_err(|e| AiError::SecretStore(format!("Vault lock poisoned: {e}")))?;
        let mut map = match self.read_map_locked() {
            Ok(existing) => existing,
            Err(_) if !self.vault_path().exists() => HashMap::new(),
            Err(err) => return Err(err),
        };
        map.insert(key.to_string(), value.to_string());
        self.write_map_locked(&map)
    }

    pub fn delete_sync(&self, key: &str) -> Result<bool, AiError> {
        let _guard = self
            .lock
            .lock()
            .map_err(|e| AiError::SecretStore(format!("Vault lock poisoned: {e}")))?;
        if !self.vault_path().exists() {
            return Ok(false);
        }
        let mut map = self.read_map_locked()?;
        let removed = map.remove(key).is_some();
        if removed {
            self.write_map_locked(&map)?;
        }
        Ok(removed)
    }
}

impl SecretStore for EncryptedFileSecretVault {
    fn get_secret<'a>(&'a self, key: &'a str) -> BoxFuture<'a, Result<Option<String>, AiError>> {
        Box::pin(async move { self.get_sync(key) })
    }

    fn set_secret<'a>(
        &'a self,
        key: &'a str,
        value: &'a str,
    ) -> BoxFuture<'a, Result<(), AiError>> {
        Box::pin(async move { self.set_sync(key, value) })
    }

    fn delete_secret<'a>(&'a self, key: &'a str) -> BoxFuture<'a, Result<bool, AiError>> {
        Box::pin(async move { self.delete_sync(key) })
    }

    fn backend_name(&self) -> &'static str {
        "encrypted-vault"
    }
}

/// OS Keyring-backed [`SecretStore`] (`macOS Keychain`, `Windows Credential Manager`, `Linux Secret Service`)
/// enabled when compiled with `--features os-keyring`, falling back automatically to an AEAD-encrypted
/// `0600` local file vault (`EncryptedFileSecretVault`) whenever the OS keyring service is unavailable.
#[cfg(feature = "os-keyring")]
#[derive(Debug)]
pub struct KeyringSecretStore {
    service_name: String,
    vault: EncryptedFileSecretVault,
}

#[cfg(feature = "os-keyring")]
impl Default for KeyringSecretStore {
    fn default() -> Self {
        Self::new("com.hopclaw.studio")
    }
}

#[cfg(feature = "os-keyring")]
impl KeyringSecretStore {
    pub fn new(service_name: impl Into<String>) -> Self {
        let default_dir = std::env::temp_dir().join("hopclaw-vault");
        Self::with_vault_dir(service_name, default_dir)
    }

    pub fn with_vault_dir(service_name: impl Into<String>, vault_dir: impl Into<PathBuf>) -> Self {
        Self {
            service_name: service_name.into(),
            vault: EncryptedFileSecretVault::new(vault_dir),
        }
    }

    fn probe_keyring_available(&self) -> bool {
        let Ok(entry) = keyring::Entry::new(&self.service_name, "__hopclaw_probe__") else {
            return false;
        };
        matches!(entry.get_password(), Ok(_) | Err(keyring::Error::NoEntry))
    }
}

#[cfg(feature = "os-keyring")]
impl SecretStore for KeyringSecretStore {
    fn get_secret<'a>(&'a self, key: &'a str) -> BoxFuture<'a, Result<Option<String>, AiError>> {
        Box::pin(async move {
            if let Ok(entry) = keyring::Entry::new(&self.service_name, key) {
                match entry.get_password() {
                    Ok(secret) => return Ok(Some(secret)),
                    Err(keyring::Error::NoEntry) => {
                        return self.vault.get_sync(key);
                    }
                    Err(_) => {}
                }
            }
            self.vault.get_sync(key)
        })
    }

    fn set_secret<'a>(
        &'a self,
        key: &'a str,
        value: &'a str,
    ) -> BoxFuture<'a, Result<(), AiError>> {
        Box::pin(async move {
            if let Ok(entry) = keyring::Entry::new(&self.service_name, key) {
                if entry.set_password(value).is_ok()
                    && entry.get_password().ok().as_deref() == Some(value)
                {
                    let _ = self.vault.delete_sync(key);
                    return Ok(());
                }
            }
            self.vault.set_sync(key, value)
        })
    }

    fn delete_secret<'a>(&'a self, key: &'a str) -> BoxFuture<'a, Result<bool, AiError>> {
        Box::pin(async move {
            let mut deleted = false;
            if let Ok(entry) = keyring::Entry::new(&self.service_name, key) {
                if entry.delete_credential().is_ok() {
                    deleted = true;
                }
            }
            if self.vault.delete_sync(key)? {
                deleted = true;
            }
            Ok(deleted)
        })
    }

    fn backend_name(&self) -> &'static str {
        if self.probe_keyring_available() {
            "os-keyring"
        } else {
            "encrypted-vault"
        }
    }
}

/// Construct the default [`SecretStore`] for a given app data directory.
pub fn persistent_secret_store(vault_dir: impl Into<PathBuf>) -> Arc<dyn SecretStore> {
    let dir = vault_dir.into();
    #[cfg(feature = "os-keyring")]
    {
        Arc::new(KeyringSecretStore::with_vault_dir("com.hopclaw.studio", dir))
    }
    #[cfg(not(feature = "os-keyring"))]
    {
        Arc::new(EncryptedFileSecretVault::new(dir))
    }
}

/// Construct the default [`SecretStore`] for the active build features.
pub fn default_secret_store() -> Arc<dyn SecretStore> {
    #[cfg(feature = "os-keyring")]
    {
        Arc::new(KeyringSecretStore::default())
    }
    #[cfg(not(feature = "os-keyring"))]
    {
        Arc::new(EncryptedFileSecretVault::new(
            std::env::temp_dir().join("hopclaw-vault"),
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn stub_secret_store_round_trip() {
        let store = StubSecretStore::new();
        assert_eq!(store.get_secret("api_key").await.unwrap(), None);
        store.set_secret("api_key", "sk-test-123").await.unwrap();
        assert_eq!(
            store.get_secret("api_key").await.unwrap().as_deref(),
            Some("sk-test-123")
        );
        assert!(store.delete_secret("api_key").await.unwrap());
        assert_eq!(store.get_secret("api_key").await.unwrap(), None);
    }

    #[tokio::test]
    async fn encrypted_vault_persists_with_private_permissions_and_rejects_plaintext_or_tampering() {
        let dir = tempfile::tempdir().unwrap();
        let vault = EncryptedFileSecretVault::new(dir.path());
        assert_eq!(vault.backend_name(), "encrypted-vault");
        assert_eq!(vault.get_secret("baze").await.unwrap(), None);

        vault
            .set_secret("baze", "baze_super_secret_token_987")
            .await
            .unwrap();

        let vault_file = dir.path().join("secrets.vault");
        let key_file = dir.path().join(".vault.key");
        assert!(vault_file.exists());
        assert!(key_file.exists());

        let raw_vault = fs::read_to_string(&vault_file).unwrap();
        assert!(!raw_vault.contains("baze_super_secret_token_987"));

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let vault_mode = fs::metadata(&vault_file).unwrap().permissions().mode() & 0o777;
            let key_mode = fs::metadata(&key_file).unwrap().permissions().mode() & 0o777;
            assert_eq!(vault_mode, 0o600);
            assert_eq!(key_mode, 0o600);
        }

        // Re-open vault instance from same directory and verify decryption across restarts.
        let reopened = EncryptedFileSecretVault::new(dir.path());
        assert_eq!(
            reopened.get_secret("baze").await.unwrap().as_deref(),
            Some("baze_super_secret_token_987")
        );

        // Tampering with ciphertext must fail cleanly instead of returning garbage.
        let tampered = raw_vault.replacen("\"v\": 1", "\"v\": 2", 1);
        fs::write(&vault_file, tampered).unwrap();
        assert!(reopened.get_secret("baze").await.is_err());

        // Deleting removes key after restoring clean state.
        fs::remove_file(&vault_file).unwrap();
        reopened.set_secret("openai", "sk-clean").await.unwrap();
        assert!(reopened.delete_secret("openai").await.unwrap());
        assert_eq!(reopened.get_secret("openai").await.unwrap(), None);
    }
}
