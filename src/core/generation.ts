import type {
  CaptureResult, FinalResolution, GenerationProgress, GenerationResult, Preset, ProviderConnection, ProviderId,
  ReferenceImage
} from "./types";
import { composePrompt } from "./presets";
import { rectSize } from "./sizing";
import { getProvider } from "../providers";
import { requestError } from "./errors";
import { prepareGenerationAssets } from "./upload-assets";

export interface GenerateOptions {
  provider: ProviderId;
  apiKey: string;
  preset: Preset;
  userPrompt: string;
  capture: CaptureResult;
  references: ReferenceImage[];
  outputMode: "preview" | "final";
  finalResolution: FinalResolution;
  signal?: AbortSignal;
  onProgress?: (event: GenerationProgress) => void;
  retryLimit?: 0 | 1 | 2;
  connection?: ProviderConnection;
}

export async function generateImage(options: GenerateOptions): Promise<GenerationResult> {
  const provider = getProvider(options.provider);
  const size = rectSize(options.capture.targetBounds);
  if (options.signal?.aborted) throw options.signal.reason ?? requestError("请求已取消", "AbortError");
  const prepared = prepareGenerationAssets(
    options.provider,
    options.preset.operation,
    options.capture.primaryImage,
    options.capture.selectionMask,
    options.references.slice(0, 4)
  );
  if (options.signal?.aborted) throw options.signal.reason ?? requestError("请求已取消", "AbortError");
  return provider.generate(options.apiKey, {
    operation: options.preset.operation,
    prompt: composePrompt(options.preset, options.provider, options.userPrompt),
    primaryImage: prepared.primaryImage,
    selectionMask: prepared.selectionMask,
    references: prepared.references,
    output: { mode: options.outputMode, finalResolution: options.finalResolution, ...size },
    signal: options.signal,
    onProgress: options.onProgress,
    retryLimit: options.retryLimit
  }, options.connection);
}

export interface TimeoutSignal {
  signal: AbortSignal;
  dispose(): void;
}

export function withTimeoutSignal(parent: AbortSignal | undefined, timeoutMs = 180_000): TimeoutSignal {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(requestError("请求超时", "TimeoutError")), timeoutMs);
  const abort = () => controller.abort(parent?.reason ?? requestError("请求已取消", "AbortError"));
  const dispose = () => {
    clearTimeout(timer);
    parent?.removeEventListener("abort", abort);
  };
  if (parent?.aborted) abort();
  else parent?.addEventListener("abort", abort, { once: true });
  controller.signal.addEventListener("abort", dispose, { once: true });
  return { signal: controller.signal, dispose };
}
