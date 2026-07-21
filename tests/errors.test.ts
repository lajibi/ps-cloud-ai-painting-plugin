import { describe, expect, it, vi } from "vitest";
import { ProviderError, requestError, shouldRetry, userFacingError, withRetry } from "../src/core/errors";

describe("provider error handling", () => {
  it("retries only rate limits, transient server and network failures", () => {
    expect(shouldRetry(new ProviderError("busy", 429))).toBe(true);
    expect(shouldRetry(new ProviderError("down", 503))).toBe(true);
    expect(shouldRetry(new ProviderError("offline", 0, "network_error"))).toBe(true);
    expect(shouldRetry(new ProviderError("bad key", 401))).toBe(false);
    expect(shouldRetry(new ProviderError("blocked", 400, "moderation_blocked"))).toBe(false);
    expect(shouldRetry(new TypeError("local input error"))).toBe(false);
  });

  it("retries a transient task twice then succeeds", async () => {
    const task = vi.fn()
      .mockRejectedValueOnce(new ProviderError("busy", 429))
      .mockRejectedValueOnce(new ProviderError("down", 500))
      .mockResolvedValue("done");
    await expect(withRetry(task, undefined, 2, 1)).resolves.toBe("done");
    expect(task).toHaveBeenCalledTimes(3);
  });

  it("returns actionable Chinese messages", () => {
    expect(userFacingError(new ProviderError("invalid", 401))).toContain("API Key");
    expect(userFacingError(new ProviderError("blocked", 400, "moderation_blocked"))).toContain("内容安全");
    expect(userFacingError(requestError("请求超时", "TimeoutError"))).toContain("180 秒");
  });
});
