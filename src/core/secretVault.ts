import { runtimeInvoke } from "./runtimeInvoke";

export type SecretBackendKind = "os-keyring" | "encrypted-vault" | "dev-memory";

export interface SecretBackendStatus {
  backend: SecretBackendKind;
  encryptedAtRest: boolean;
  label: string;
}

const LEGACY_KEY_PREFIX = "hop_key_";

export async function saveApiKey(provider: string, apiKey: string): Promise<SecretBackendStatus | null> {
  const normalizedProvider = provider.trim();
  if (!normalizedProvider) return null;

  if (!apiKey) {
    await deleteApiKey(normalizedProvider);
    return getSecretBackendStatus();
  }

  return runtimeInvoke<SecretBackendStatus | null>("save_api_key", {
    provider: normalizedProvider,
    apiKey,
  });
}

export async function loadApiKey(provider: string): Promise<string> {
  const normalizedProvider = provider.trim();
  if (!normalizedProvider) return "";
  const value = await runtimeInvoke<string | null>("load_api_key", {
    provider: normalizedProvider,
  });
  return typeof value === "string" ? value : "";
}

export async function deleteApiKey(provider: string): Promise<void> {
  const normalizedProvider = provider.trim();
  if (!normalizedProvider) return;
  await runtimeInvoke("delete_api_key", {
    provider: normalizedProvider,
  });
}

export async function getSecretBackendStatus(): Promise<SecretBackendStatus> {
  try {
    const status = await runtimeInvoke<SecretBackendStatus | null>("get_secret_backend_status");
    if (status && typeof status.backend === "string") {
      return status;
    }
  } catch {
    // Fallback below if dev server hasn't registered status yet
  }
  return {
    backend: "dev-memory",
    encryptedAtRest: false,
    label: "개발 세션 메모리 저장소 (평문 웹 스토리지 미사용)",
  };
}

/**
 * Removes any legacy plaintext `hop_key_*` entries from browser localStorage.
 * Non-empty values are migrated once into the Rust secret vault before scrubbing.
 */
export async function migrateAndScrubLegacyLocalStorageSecrets(): Promise<void> {
  if (typeof localStorage === "undefined") return;

  const keysToScrub: string[] = [];
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (key && key.startsWith(LEGACY_KEY_PREFIX)) {
      keysToScrub.push(key);
    }
  }

  for (const storageKey of keysToScrub) {
    const provider = storageKey.slice(LEGACY_KEY_PREFIX.length).trim();
    const legacyValue = localStorage.getItem(storageKey) || "";
    if (provider && legacyValue) {
      try {
        await saveApiKey(provider, legacyValue);
      } catch (err) {
        console.warn(`[SecretVault] Legacy key migration skipped for ${provider}:`, err);
      }
    }
    localStorage.removeItem(storageKey);
  }
}
