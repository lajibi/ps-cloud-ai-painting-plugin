import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CachedGenerationResult } from "../src/storage/result-cache";

class MemoryStorage {
  values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

function cached(id: string): CachedGenerationResult {
  return {
    version: 1,
    savedAt: Number(id.replace(/\D/g, "")) || 1,
    imported: false,
    result: {
      id,
      provider: "gemini",
      model: "gemini-3.1-flash-image",
      elapsedMs: 20,
      image: { id: `image-${id}`, name: `${id}.jpg`, mimeType: "image/jpeg", base64: "cmVzdWx0" }
    },
    context: {
      operation: "render",
      presetName: "测试渲染",
      target: {
        targetBounds: { left: 0, top: 0, right: 32, bottom: 32 },
        documentId: 7,
        documentName: "test.psd",
        documentWidth: 32,
        documentHeight: 32
      }
    }
  };
}

describe("recoverable generation result cache", () => {
  let storage: MemoryStorage;

  beforeEach(() => {
    vi.resetModules();
    storage = new MemoryStorage();
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("window", {});
  });

  it("loads the latest completely written result", async () => {
    const cache = await import("../src/storage/result-cache");
    await cache.saveCachedResult(cached("result-1"));
    await cache.saveCachedResult(cached("result-2"));
    await expect(cache.loadCachedResult()).resolves.toMatchObject({ result: { id: "result-2" } });
  });

  it("falls back to the previous slot when the active slot is corrupted", async () => {
    const cache = await import("../src/storage/result-cache");
    await cache.saveCachedResult(cached("result-1"));
    await cache.saveCachedResult(cached("result-2"));
    const active = storage.getItem("ps-cloud-ai:result-cache-slot");
    storage.setItem(`ps-cloud-ai:result-cache:${active}`, "{broken");
    await expect(cache.loadCachedResult()).resolves.toMatchObject({ result: { id: "result-1" } });
  });

  it("persists explicit PSD import state without discarding the image", async () => {
    const cache = await import("../src/storage/result-cache");
    await cache.saveCachedResult(cached("result-3"));
    await cache.markCachedResultImported(true);
    await expect(cache.loadCachedResult()).resolves.toMatchObject({
      imported: true,
      result: { id: "result-3", image: { base64: "cmVzdWx0" } }
    });
  });
});
