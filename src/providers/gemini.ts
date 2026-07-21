import type { GenerationRequest, GenerationResult, ImageProvider } from "../core/types";
import { providerOutput } from "../core/sizing";
import { ProviderError, withRetry } from "../core/errors";
import { parseProviderError, resultAsset } from "./utils";

const API_ROOT = "https://generativelanguage.googleapis.com/v1beta";

function imageData(block: any): string | undefined {
  return block?.data
    ?? block?.inline_data?.data
    ?? block?.inlineData?.data;
}

function imageMimeType(block: any): string | undefined {
  return block?.mime_type
    ?? block?.mimeType
    ?? block?.inline_data?.mime_type
    ?? block?.inlineData?.mimeType;
}

function extractOutputImage(payload: any): any | undefined {
  const direct = [payload?.output_image, payload?.outputImage];
  const legacyCollections = [payload?.outputs, payload?.output]
    .filter(Array.isArray)
    .flat();
  const steps = Array.isArray(payload?.steps) ? payload.steps : [];
  const modelOutputContent = steps
    .filter((step: any) => step?.type === "model_output")
    .flatMap((step: any) => Array.isArray(step?.content) ? step.content : []);
  const otherStepContent = steps.flatMap((step: any) => [
    ...(Array.isArray(step?.content) ? step.content : []),
    ...(Array.isArray(step?.summary) ? step.summary : [])
  ]);

  const candidates = [...direct, ...legacyCollections, ...modelOutputContent, ...otherStepContent]
    .filter((block: any) => block && (block.type === "image" || imageData(block)));
  const images = candidates.filter((block: any) => Boolean(imageData(block)));
  return images[images.length - 1];
}

export class GeminiProvider implements ImageProvider {
  readonly id = "gemini" as const;
  readonly model = "gemini-3.1-flash-image";

  async validateCredential(apiKey: string, signal?: AbortSignal): Promise<void> {
    const response = await fetch(`${API_ROOT}/models/${this.model}`, {
      headers: { "x-goog-api-key": apiKey },
      ...(signal ? { signal } : {})
    });
    if (!response.ok) throw await parseProviderError(response);
  }

  async generate(apiKey: string, request: GenerationRequest): Promise<GenerationResult> {
    const startedAt = Date.now();
    const output = providerOutput(
      "gemini",
      request.output.mode,
      request.output.width,
      request.output.height,
      request.output.finalResolution
    );
    const inputs: any[] = [
      { type: "text", text: request.prompt },
      {
        type: "image",
        data: request.primaryImage.base64,
        mime_type: request.primaryImage.mimeType
      }
    ];

    request.references.forEach(({ image, role }) => {
      inputs.push({ type: "text", text: `Use the next image only as a ${role} reference.` });
      inputs.push({ type: "image", data: image.base64, mime_type: image.mimeType });
    });

    if (request.selectionMask) {
      inputs.push({
        type: "text",
        text: "The final input is a selection mask. Change only the white/opaque selected area and preserve everything outside it."
      });
      inputs.push({
        type: "image",
        data: request.selectionMask.base64,
        mime_type: request.selectionMask.mimeType
      });
    }

    const response = await withRetry(async () => {
      request.onProgress?.({ stage: "uploading", message: "正在上传画布与参考图" });
      let current: Response;
      try {
        current = await fetch(`${API_ROOT}/interactions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey
          },
          body: JSON.stringify({
            model: this.model,
            input: inputs,
            response_format: {
              type: "image",
              // The live Interactions API currently rejects image/png for
              // gemini-3.1-flash-image even though some guide snippets still
              // show it. JPEG is the supported output advertised by the API.
              mime_type: "image/jpeg",
              aspect_ratio: output.aspectRatio,
              image_size: output.imageSize
            }
          }),
          ...(request.signal ? { signal: request.signal } : {})
        });
      } catch (error) {
        if (request.signal?.aborted) throw request.signal.reason ?? error;
        throw new ProviderError("无法连接 Gemini。", 0, "network_error");
      }
      if (!current.ok) throw await parseProviderError(current);
      return current;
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
    const outputImage = extractOutputImage(payload);
    const base64 = imageData(outputImage);
    const mimeType = imageMimeType(outputImage) ?? "image/jpeg";
    if (!base64) {
      const serialized = JSON.stringify(payload);
      const safetyBlocked = /(safety|blocked|prohibited|policy)/i.test(serialized);
      throw new ProviderError(
        safetyBlocked ? "Gemini 因内容安全规则未返回图像。" : "Gemini 没有返回可用图像。",
        safetyBlocked ? 400 : response.status,
        safetyBlocked ? "safety_blocked" : "empty_image"
      );
    }

    return {
      id: payload?.id ?? `gemini-${Date.now()}`,
      provider: this.id,
      model: this.model,
      image: resultAsset(base64, mimeType, mimeType === "image/jpeg" ? "nano-banana-2.jpg" : "nano-banana-2.png"),
      elapsedMs: Date.now() - startedAt
    };
  }
}
