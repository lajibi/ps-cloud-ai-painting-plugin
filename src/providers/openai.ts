import type { GenerationRequest, GenerationResult, ImageProvider } from "../core/types";
import { providerOutput } from "../core/sizing";
import { ProviderError, withRetry } from "../core/errors";
import { assetToBlob, parseProviderError, resultAsset } from "./utils";
import { decodeAsset, encodeRawPng, invertAlpha } from "../photoshop/codec";

const API_ROOT = "https://api.openai.com/v1";

export class OpenAIProvider implements ImageProvider {
  readonly id = "openai" as const;
  readonly model = "gpt-image-2";

  async validateCredential(apiKey: string, signal?: AbortSignal): Promise<void> {
    const response = await fetch(`${API_ROOT}/models/${this.model}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      ...(signal ? { signal } : {})
    });
    if (!response.ok) throw await parseProviderError(response);
  }

  async generate(apiKey: string, request: GenerationRequest): Promise<GenerationResult> {
    const startedAt = Date.now();
    const response = await withRetry(async () => {
      request.onProgress?.({ stage: "uploading", message: "正在上传画布与参考图" });
      const form = new FormData();
      form.append("model", this.model);
      form.append("prompt", request.prompt);

      const images = [request.primaryImage, ...request.references.map((item) => item.image)];
      images.forEach((image, index) => {
        form.append("image[]", assetToBlob(image), image.name || `input-${index}.png`);
      });
      if (request.selectionMask) {
        const apiMask = {
          ...request.selectionMask,
          base64: encodeRawPng(invertAlpha(decodeAsset(request.selectionMask)))
        };
        form.append("mask", assetToBlob(apiMask), "selection-mask.png");
      }

      const output = providerOutput(
        "openai",
        request.output.mode,
        request.output.width,
        request.output.height,
        request.output.finalResolution
      ) as {
        size: string;
        quality: string;
      };
      form.append("size", output.size);
      form.append("quality", output.quality);
      form.append("output_format", "png");
      form.append("moderation", "auto");

      let response: Response;
      try {
        response = await fetch(`${API_ROOT}/images/edits`, {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}` },
          body: form,
          ...(request.signal ? { signal: request.signal } : {})
        });
      } catch (error) {
        if (request.signal?.aborted) throw request.signal.reason ?? error;
        throw new ProviderError("无法连接 OpenAI。", 0, "network_error");
      }
      if (!response.ok) throw await parseProviderError(response);
      return response;
    }, request.signal, request.retryLimit ?? 2, 500, (attempt, retryLimit) => {
      request.onProgress?.({
        stage: "retrying",
        retryAttempt: attempt,
        retryLimit,
        message: `服务繁忙，正在进行第 ${attempt}/${retryLimit} 次自动重试`
      });
    });

    request.onProgress?.({ stage: "waiting", message: "模型已返回响应，正在读取图像" });
    const payload: any = await response.json();
    const base64 = payload?.data?.[0]?.b64_json;
    if (!base64) throw new ProviderError("OpenAI 没有返回可用图像。", response.status, "empty_image");

    return {
      id: payload?.id ?? `openai-${Date.now()}`,
      provider: this.id,
      model: this.model,
      image: resultAsset(base64, "image/png", "gpt-image-2.png"),
      elapsedMs: Date.now() - startedAt,
      requestId: response.headers.get("x-request-id") ?? undefined
    };
  }
}
