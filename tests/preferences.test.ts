import { beforeEach, describe, expect, it, vi } from "vitest";

class MemoryStorage {
  private values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

describe("settings migration", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal("localStorage", new MemoryStorage());
  });

  it("moves a retired provider selection to Gemini", async () => {
    localStorage.setItem("ps-cloud-ai:settings", JSON.stringify({ provider: "midjourney", autoImport: true }));
    const { loadSettings } = await import("../src/storage/preferences");
    expect(loadSettings()).toMatchObject({ provider: "gemini", autoImport: true });
  });

  it("keeps a supported provider selection", async () => {
    localStorage.setItem("ps-cloud-ai:settings", JSON.stringify({ provider: "openai" }));
    const { loadSettings } = await import("../src/storage/preferences");
    expect(loadSettings().provider).toBe("openai");
  });

  it("loads the relay provider and sanitizes its model mapping", async () => {
    localStorage.setItem("ps-cloud-ai:settings", JSON.stringify({
      provider: "aixoras",
      aixoras: { previewModel: " custom-1k ", final2KModel: "", final4KModel: "custom-4k" }
    }));
    const { loadSettings } = await import("../src/storage/preferences");
    expect(loadSettings()).toMatchObject({
      provider: "aixoras",
      aixoras: {
        previewModel: "custom-1k",
        final2KModel: "gpt-image-2-2k",
        final4KModel: "custom-4k"
      }
    });
  });

  it("keeps an independent Banana relay model mapping and falls back to the NewAPI-compatible alias", async () => {
    localStorage.setItem("ps-cloud-ai:settings", JSON.stringify({
      provider: "aixoras-banana",
      aixorasBanana: { previewModel: " banana-preview ", final2KModel: "banana-2k", final4KModel: "" }
    }));
    const { loadSettings } = await import("../src/storage/preferences");
    expect(loadSettings()).toMatchObject({
      provider: "aixoras-banana",
      aixorasBanana: {
        previewModel: "banana-preview",
        final2KModel: "banana-2k",
        final4KModel: "nano-banana-2"
      }
    });
  });

  it("defaults old settings to preset mode and preserves an explicit free mode", async () => {
    const { loadSettings } = await import("../src/storage/preferences");
    expect(loadSettings().promptMode).toBe("preset");

    localStorage.setItem("ps-cloud-ai:settings", JSON.stringify({ promptMode: "free" }));
    expect(loadSettings().promptMode).toBe("free");
  });

  it("stores only the relay model catalog and never a credential", async () => {
    const { loadRelayModelCatalog, saveRelayModelCatalog } = await import("../src/storage/preferences");
    await saveRelayModelCatalog(["nano-banana-2", "gpt-image-2-2k", "nano-banana-2"]);
    await expect(loadRelayModelCatalog()).resolves.toMatchObject({
      modelIds: ["gpt-image-2-2k", "nano-banana-2"]
    });
    expect(localStorage.getItem("ps-cloud-ai:relay-model-catalog")).not.toContain("sk-");
  });
});
