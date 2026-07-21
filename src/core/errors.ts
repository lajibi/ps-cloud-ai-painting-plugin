export class ProviderError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly code?: string,
    public readonly requestId?: string
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

export function requestError(message: string, name: "AbortError" | "TimeoutError"): Error {
  const error = new Error(message);
  error.name = name;
  return error;
}

export function shouldRetry(error: unknown): boolean {
  if (error instanceof ProviderError) {
    return error.code === "network_error"
      || error.status === 429
      || (typeof error.status === "number" && error.status >= 500);
  }
  return false;
}

export async function withRetry<T>(
  work: () => Promise<T>,
  signal?: AbortSignal,
  retries = 2,
  baseDelayMs = 500,
  onRetry?: (attempt: number, retryLimit: number, error: unknown) => void
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (signal?.aborted) throw requestError("请求已取消", "AbortError");
    try {
      return await work();
    } catch (error) {
      lastError = error;
      if (!shouldRetry(error) || attempt === retries) throw error;
      onRetry?.(attempt + 1, retries, error);
      await new Promise<void>((resolve, reject) => {
        const onAbort = () => {
          clearTimeout(timer);
          reject(requestError("请求已取消", "AbortError"));
        };
        const timer = setTimeout(() => {
          signal?.removeEventListener("abort", onAbort);
          resolve();
        }, baseDelayMs * 2 ** attempt);
        signal?.addEventListener("abort", onAbort, { once: true });
      });
    }
  }
  throw lastError;
}

export function userFacingError(error: unknown): string {
  if (error instanceof Error && error.name === "AbortError") return "已停止等待。若任务已经到达模型服务，服务商仍可能完成并计费。";
  if (error instanceof Error && error.name === "TimeoutError") return "生成超过 180 秒，插件已停止等待；服务商仍可能完成并计费。当前设置已保留。";
  if (error instanceof ProviderError) {
    if (error.status === 401 || error.status === 403) return "API Key 无效或没有模型权限，请检查密钥与账户权限。";
    if (error.status === 429) return "请求过于频繁或额度不足，请稍后重试并检查账户余额。";
    if (error.code && /(moderation|content_policy|safety|blocked|prohibited)/i.test(error.code)) {
      return "提示词或输入图像未通过服务商的内容安全检查，请调整内容后重试。";
    }
    if (error.code === "network_error") return "无法连接模型服务，请检查网络后重试。";
    if (error.status && error.status >= 500) return "模型服务暂时不可用，已自动重试两次。";
    return error.message;
  }
  return error instanceof Error ? error.message : "发生未知错误。";
}
