import type { GenerationRequest, GenerationResult, ImageProvider, ProviderConnection, ProviderId } from "../core/types";
import { ProviderError, withRetry } from "../core/errors";
import { assetToBlob, bytesToBase64, parseProviderError, resultAsset } from "./utils";

export const AIXORAS_API_ROOT = "https://api.aixoras.com";
const RELAY_DOWNLOAD_LIMIT = 64 * 1024 * 1024;

function relayOwnedUrl(rawUrl: string): string | undefined {
  try {
    const parsed = new URL(rawUrl);
    return parsed.origin === AIXORAS_API_ROOT ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

async function downloadRelayImage(
  rawUrl: string,
  apiKey: string,
  signal?: AbortSignal
): Promise<{ base64: string; mimeType: "image/png" | "image/jpeg" }> {
  const url = relayOwnedUrl(rawUrl);
  if (!url) {
    throw new ProviderError(
      "中转站返回了白名单之外的图片下载地址，插件已停止下载。请联系中转站支持 response_format=b64_json，或改由 api.aixoras.com 域名下发结果。",
      200,
      "url_only_response"
    );
  }
  let download: Response;
  try {
    download = await fetch(url, {
      headers: { Authorization: `Bearer ${apiKey}` },
      ...(signal ? { signal } : {})
    });
  } catch (error) {
    if (signal?.aborted) throw signal.reason ?? error;
    throw new ProviderError("无法从中转站下载生成结果。", 0, "network_error");
  }
  if (!download.ok) throw await parseProviderError(download);
  const finalUrl = download.url || url;
  if (!relayOwnedUrl(finalUrl)) {
    throw new ProviderError("中转图片下载发生了白名单外重定向，插件已停止读取。", download.status, "unsafe_redirect");
  }
  const declaredLength = Number(download.headers.get("content-length") ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > RELAY_DOWNLOAD_LIMIT) {
    throw new ProviderError("中转站返回的图片超过 64MB，已在下载前停止读取。", download.status, "invalid_download");
  }
  const buffer = await download.arrayBuffer();
  if (buffer.byteLength === 0 || buffer.byteLength > RELAY_DOWNLOAD_LIMIT) {
    throw new ProviderError("中转站返回的图片文件大小异常，已停止读取。", download.status, "invalid_download");
  }
  const bytes = new Uint8Array(buffer);
  const isPng = bytes.length >= 4
    && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (!isPng && !isJpeg) {
    throw new ProviderError("中转下载结果不是有效的 PNG 或 JPEG 图像，已停止读取。", download.status, "invalid_download");
  }
  return { base64: bytesToBase64(bytes), mimeType: isJpeg ? "image/jpeg" : "image/png" };
}

function connectionModel(connection?: ProviderConnection): string {
  const model = connection?.model?.trim();
  if (!model) throw new ProviderError("请先在设置中填写中转站图片编辑模型名。", 400, "missing_model");
  if (model.length > 100 || !/^[a-zA-Z0-9._:/-]+$/.test(model)) {
    throw new ProviderError("中转模型名格式无效，只能使用字母、数字及 . _ : / -。", 400, "invalid_model");
  }
  return model;
}

function assertSafeConnection(connection?: ProviderConnection): void {
  const baseUrl = (connection?.baseUrl ?? AIXORAS_API_ROOT).replace(/\/+$/, "");
  if (baseUrl !== AIXORAS_API_ROOT) {
    throw new ProviderError("当前版本只允许连接已审核的 api.aixoras.com 域名。", 400, "unsafe_base_url");
  }
}

export async function fetchAixorasModelIds(apiKey: string, signal?: AbortSignal): Promise<string[]> {
  let response: Response;
  try {
    response = await fetch(`${AIXORAS_API_ROOT}/v1/models`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      ...(signal ? { signal } : {})
    });
  } catch (error) {
    if (signal?.aborted) throw signal.reason ?? error;
    throw new ProviderError("无法读取 Aixoras 模型列表。", 0, "network_error");
  }
  if (!response.ok) throw await parseProviderError(response);
  const payload: any = await response.json().catch(() => undefined);
  return Array.isArray(payload?.data)
    ? payload.data.map((item: any) => item?.id).filter((id: unknown): id is string => typeof id === "string")
    : [];
}

export class AixorasProvider implements ImageProvider {
  readonly id: Extract<ProviderId, "aixoras" | "aixoras-banana">;
  readonly model: string;

  constructor(id: Extract<ProviderId, "aixoras" | "aixoras-banana"> = "aixoras") {
    this.id = id;
    this.model = id === "aixoras-banana" ? "" : "gpt-image-2-2k";
  }

  private serviceName(): string {
    return this.id === "aixoras-banana" ? "Nano Banana 2 中转站" : "GPT Image 2 中转站";
  }

  async validateCredential(apiKey: string, signal?: AbortSignal, connection?: ProviderConnection): Promise<void> {
    assertSafeConnection(connection);
    const model = connectionModel(connection);
    let modelIds: string[];
    let modelsEndpointAvailable = true;
    try {
      modelIds = await fetchAixorasModelIds(apiKey, signal);
    } catch (error) {
      if (signal?.aborted) throw signal.reason ?? error;
      if (!(error instanceof ProviderError) || (error.status !== 404 && error.status !== 405)) throw error;
      modelIds = [];
      modelsEndpointAvailable = false;
    }

    if (modelsEndpointAvailable) {
      if (modelIds.length && !modelIds.includes(model)) {
        const candidates = modelIds
          .filter((id: string) => /(banana|gemini.*image|gpt-image)/i.test(id))
          .slice(0, 6);
        throw new ProviderError(
          `当前中转账户的模型列表中没有“${model}”。${candidates.length ? `可用图像模型：${candidates.join("、")}` : "请按中转站模型列表修改档位模型名。"}`,
          400,
          "model_unavailable"
        );
      }
      return;
    }

    // Some relay deployments do not expose /v1/models. A deliberately incomplete
    // edit request checks authentication without including an image or creating a billable job.
    const form = new FormData();
    form.append("model", model);
    form.append("prompt", "connection check");
    form.append("response_format", "b64_json");
    let response: Response;
    try {
      response = await fetch(`${AIXORAS_API_ROOT}/v1/images/edits`, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
        ...(signal ? { signal } : {})
      });
    } catch (error) {
      if (signal?.aborted) throw signal.reason ?? error;
      throw new ProviderError(`无法连接 ${this.serviceName()}。`, 0, "network_error");
    }
    if (response.ok) {
      throw new ProviderError("中转站异常接受了缺少主图的连接检查；为避免误计费，密钥未保存。", 500, "unsafe_validation");
    }
    const parsed = await parseProviderError(response);
    if ((response.status === 400 || response.status === 422) && /image|图像|图片/i.test(parsed.message)) return;
    throw parsed;
  }

  async generate(apiKey: string, request: GenerationRequest, connection?: ProviderConnection): Promise<GenerationResult> {
    assertSafeConnection(connection);
    const model = connectionModel(connection);
    if (request.references.length) {
      throw new ProviderError("该中转站公开文档暂未支持图片编辑参考图，本次未提交。请移除参考图后重试。", 400, "unsupported_references");
    }

    const startedAt = Date.now();
    const response = await withRetry(async () => {
      request.onProgress?.({ stage: "uploading", message: "正在向第三方中转上传主图" });
      const form = new FormData();
      form.append("model", model);
      form.append("prompt", request.prompt);
      form.append("image", assetToBlob(request.primaryImage), request.primaryImage.name || "input.png");
      form.append("n", "1");
      form.append("quality", "standard");
      if (this.id === "aixoras-banana") {
        form.append("size", request.output.mode === "preview" ? "1K" : request.output.finalResolution);
      }
      form.append("response_format", "b64_json");
      form.append("watermark", "false");

      let generated: Response;
      try {
        generated = await fetch(`${AIXORAS_API_ROOT}/v1/images/edits`, {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}` },
          body: form,
          ...(request.signal ? { signal: request.signal } : {})
        });
      } catch (error) {
        if (request.signal?.aborted) throw request.signal.reason ?? error;
        throw new ProviderError(`无法连接 ${this.serviceName()}。`, 0, "network_error");
      }
      if (!generated.ok) throw await parseProviderError(generated);
      return generated;
    }, request.signal, request.retryLimit ?? 2, 500, (attempt, retryLimit) => {
      request.onProgress?.({
        stage: "retrying",
        retryAttempt: attempt,
        retryLimit,
        message: `中转服务繁忙，正在进行第 ${attempt}/${retryLimit} 次自动重试`
      });
    });

    request.onProgress?.({ stage: "waiting", message: "中转站已返回响应，正在读取图像" });
    const payload: any = await response.json();
    const item = payload?.data?.[0];
    let base64: string | undefined = item?.b64_json;
    let mimeType: "image/png" | "image/jpeg" = item?.mime_type === "image/jpeg" ? "image/jpeg" : "image/png";
    if (!base64 && typeof item?.url === "string") {
      // Some relay deployments ignore response_format=b64_json and only hand
      // back a file URL. Download it only when the URL stays on the reviewed
      // api.aixoras.com origin already covered by the manifest whitelist.
      const downloaded = await downloadRelayImage(item.url, apiKey, request.signal);
      base64 = downloaded.base64;
      mimeType = downloaded.mimeType;
    }
    if (!base64) throw new ProviderError("中转站没有返回可用图像。", response.status, "empty_image");

    return {
      id: payload?.id ?? `${this.id}-${Date.now()}`,
      provider: this.id,
      model,
      image: resultAsset(
        base64,
        mimeType,
        `${this.id === "aixoras-banana" ? "banana-relay" : "gpt-image-relay"}.${mimeType === "image/jpeg" ? "jpg" : "png"}`
      ),
      elapsedMs: Date.now() - startedAt,
      requestId: response.headers.get("x-request-id") ?? undefined
    };
  }
}
