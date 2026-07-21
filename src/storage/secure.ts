import type { ProviderId } from "../core/types";

function credentialStorageProvider(provider: ProviderId): ProviderId {
  // Both Aixoras model families use the same account token. Keeping one secure
  // item prevents the two settings entries from drifting out of sync.
  return provider === "aixoras-banana" ? "aixoras" : provider;
}

function secureStorage(): any | null {
  try {
    return window.require?.("uxp")?.storage?.secureStorage ?? null;
  } catch {
    return null;
  }
}

function localTestFallbackAllowed(): boolean {
  return typeof window.require !== "function";
}

export async function saveApiKey(provider: ProviderId, value: string): Promise<void> {
  const storage = secureStorage();
  const key = `ps-cloud-ai:${credentialStorageProvider(provider)}:api-key`;
  if (storage) {
    await storage.setItem(key, value);
    return;
  }
  if (localTestFallbackAllowed()) {
    localStorage.setItem(key, value);
    return;
  }
  throw new Error("UXP 安全存储不可用，密钥未保存。请重启 Photoshop 后再试。");
}

export async function readApiKey(provider: ProviderId): Promise<string> {
  const storage = secureStorage();
  const key = `ps-cloud-ai:${credentialStorageProvider(provider)}:api-key`;
  if (storage) {
    const value = await storage.getItem(key);
    if (!value) return "";
    if (typeof value === "string") return value;
    const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
    return Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
  }
  if (localTestFallbackAllowed()) return localStorage.getItem(key) ?? "";
  throw new Error("UXP 安全存储不可用，无法读取 API Key。");
}

export async function clearApiKey(provider: ProviderId): Promise<void> {
  const storage = secureStorage();
  const key = `ps-cloud-ai:${credentialStorageProvider(provider)}:api-key`;
  if (storage) await storage.removeItem(key);
  else if (localTestFallbackAllowed()) localStorage.removeItem(key);
  else throw new Error("UXP 安全存储不可用，无法清除 API Key。");
}

/** Remove credentials left by providers that are no longer available. */
export async function clearLegacyProviderData(): Promise<void> {
  const key = "ps-cloud-ai:midjourney:api-key";
  const storage = secureStorage();
  try {
    if (storage) await storage.removeItem(key);
  } catch {
    // A missing legacy item must never prevent the panel from starting.
  }
  localStorage.removeItem(key);
}
