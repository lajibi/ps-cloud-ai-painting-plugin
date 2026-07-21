import { beforeEach, describe, expect, it, vi } from "vitest";

class MemoryStorage {
  private values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
  clear() { this.values.clear(); }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  get length() { return this.values.size; }
}

describe("API key storage", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal("localStorage", new MemoryStorage());
    vi.stubGlobal("window", { require: undefined });
  });

  it("round trips an API key through the local test fallback", async () => {
    const { readApiKey, saveApiKey, clearApiKey } = await import("../src/storage/secure");
    await saveApiKey("openai", "sk-test");
    await expect(readApiKey("openai")).resolves.toBe("sk-test");
    await clearApiKey("openai");
    await expect(readApiKey("openai")).resolves.toBe("");
  });

  it("shares one secure relay token between GPT and Banana relay entries", async () => {
    const { readApiKey, saveApiKey, clearApiKey } = await import("../src/storage/secure");
    await saveApiKey("aixoras", "relay-token");
    await expect(readApiKey("aixoras-banana")).resolves.toBe("relay-token");
    await clearApiKey("aixoras-banana");
    await expect(readApiKey("aixoras")).resolves.toBe("");
  });

  it("removes credentials left by a retired provider", async () => {
    localStorage.setItem("ps-cloud-ai:midjourney:api-key", "retired-secret");
    const { clearLegacyProviderData } = await import("../src/storage/secure");
    await clearLegacyProviderData();
    expect(localStorage.getItem("ps-cloud-ai:midjourney:api-key")).toBeNull();
  });
});
