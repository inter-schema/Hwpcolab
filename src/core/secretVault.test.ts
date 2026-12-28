// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from "vitest";
import * as runtimeInvokeModule from "./runtimeInvoke";
import {
  saveApiKey,
  loadApiKey,
  deleteApiKey,
  getSecretBackendStatus,
  migrateAndScrubLegacyLocalStorageSecrets,
} from "./secretVault";

describe("secretVault (OS Keyring / Encrypted Vault IPC Client)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("saves, loads, and deletes keys exclusively via Rust IPC without writing localStorage", async () => {
    const bag = new Map<string, string>();
    const spy = vi.spyOn(runtimeInvokeModule, "runtimeInvoke").mockImplementation(async (cmd, args: any) => {
      if (cmd === "save_api_key") {
        bag.set(args.provider, args.apiKey);
        return {
          backend: "encrypted-vault",
          encryptedAtRest: true,
          label: "로컬 AEAD 암호화 볼트 (0600)",
        };
      }
      if (cmd === "load_api_key") {
        return bag.get(args.provider) ?? null;
      }
      if (cmd === "delete_api_key") {
        bag.delete(args.provider);
        return null;
      }
      if (cmd === "get_secret_backend_status") {
        return {
          backend: "encrypted-vault",
          encryptedAtRest: true,
          label: "로컬 AEAD 암호화 볼트 (0600)",
        };
      }
      return null;
    });

    const saved = await saveApiKey("baze", "baze_secret_test_key");
    expect(saved?.backend).toBe("encrypted-vault");
    expect(saved?.encryptedAtRest).toBe(true);
    expect(await loadApiKey("baze")).toBe("baze_secret_test_key");

    const keysInLocalStorage = Object.keys(localStorage).filter((k) => k.startsWith("hop_key_"));
    expect(keysInLocalStorage).toEqual([]);

    await deleteApiKey("baze");
    expect(await loadApiKey("baze")).toBe("");
    const status = await getSecretBackendStatus();
    expect(status.backend).toBe("encrypted-vault");
    expect(spy).toHaveBeenCalled();
  });

  it("migrates legacy hop_key_* localStorage entries to Rust vault and scrubs them", async () => {
    localStorage.setItem("hop_key_openai", "sk-legacy-123");
    localStorage.setItem("hop_key_claude", "");
    localStorage.setItem("hop_sidebar_dock", "right");

    const migrated = new Map<string, string>();
    vi.spyOn(runtimeInvokeModule, "runtimeInvoke").mockImplementation(async (cmd, args: any) => {
      if (cmd === "save_api_key") {
        migrated.set(args.provider, args.apiKey);
      }
      return null;
    });

    await migrateAndScrubLegacyLocalStorageSecrets();

    expect(migrated.get("openai")).toBe("sk-legacy-123");
    expect(migrated.has("claude")).toBe(false);
    expect(localStorage.getItem("hop_key_openai")).toBeNull();
    expect(localStorage.getItem("hop_key_claude")).toBeNull();
    expect(localStorage.getItem("hop_sidebar_dock")).toBe("right");
  });
});
