import { beforeEach, describe, expect, it, vi } from "vitest";

class MemoryStorage {
  private values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

describe("generation task persistence", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal("localStorage", new MemoryStorage());
  });

  it("marks a task interrupted when the plugin restarts mid-generation", async () => {
    const { saveTaskStatus, recoverInterruptedTask } = await import("../src/storage/task-status");
    saveTaskStatus({
      id: "task-1",
      status: "generating",
      provider: "gemini",
      operation: "render",
      presetName: "电影写实",
      outputLabel: "4K 最终图",
      startedAt: 100,
      updatedAt: 200,
      message: "等待模型"
    });
    expect(recoverInterruptedTask(300)).toMatchObject({ status: "interrupted", updatedAt: 300 });
  });

  it("does not rewrite a completed task", async () => {
    const { saveTaskStatus, recoverInterruptedTask } = await import("../src/storage/task-status");
    saveTaskStatus({
      id: "task-2",
      status: "done",
      provider: "openai",
      operation: "lineart",
      presetName: "草稿净线",
      outputLabel: "1K 预览",
      startedAt: 100,
      updatedAt: 200,
      message: "完成"
    });
    expect(recoverInterruptedTask(300)).toBeNull();
  });
});
