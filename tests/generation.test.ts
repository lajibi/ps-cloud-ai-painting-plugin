import { afterEach, describe, expect, it, vi } from "vitest";
import { withTimeoutSignal } from "../src/core/generation";
import { requestError } from "../src/core/errors";

afterEach(() => vi.useRealTimers());

describe("generation timeout and cancellation", () => {
  it("aborts after the configured timeout and can release its timer", () => {
    vi.useFakeTimers();
    const timeout = withTimeoutSignal(undefined, 25);
    vi.advanceTimersByTime(25);
    expect(timeout.signal.aborted).toBe(true);
    expect(timeout.signal.reason).toMatchObject({ name: "TimeoutError", message: "请求超时" });
    timeout.dispose();
  });

  it("forwards a parent cancellation reason", () => {
    const parent = new AbortController();
    const timeout = withTimeoutSignal(parent.signal, 1_000);
    parent.abort(requestError("用户取消", "AbortError"));
    expect(timeout.signal.aborted).toBe(true);
    expect(timeout.signal.reason).toMatchObject({ name: "AbortError", message: "用户取消" });
    timeout.dispose();
  });

  it("honors a parent that was already cancelled before timeout wiring", () => {
    const parent = new AbortController();
    parent.abort(requestError("捕获阶段已取消", "AbortError"));
    const timeout = withTimeoutSignal(parent.signal, 1_000);
    expect(timeout.signal.aborted).toBe(true);
    expect(timeout.signal.reason).toMatchObject({ name: "AbortError", message: "捕获阶段已取消" });
    timeout.dispose();
  });
});
