import type { ImageAsset } from "../core/types";
import { ProviderError } from "../core/errors";

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

export function assetToBlob(asset: ImageAsset): Blob {
  const bytes = base64ToBytes(asset.base64);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return new Blob([buffer], { type: asset.mimeType });
}

export async function parseProviderError(response: Response): Promise<ProviderError> {
  let payload: any = {};
  try {
    payload = await response.json();
  } catch {
    payload = {};
  }
  const body = payload?.error ?? payload;
  const message = body?.message ?? `模型服务返回 HTTP ${response.status}`;
  const code = body?.code ?? body?.status;
  return new ProviderError(message, response.status, code, response.headers.get("x-request-id") ?? undefined);
}

export function resultAsset(base64: string, mimeType = "image/png", name = "generated.png"): ImageAsset {
  return {
    id: `result-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name,
    mimeType: mimeType === "image/jpeg" ? "image/jpeg" : "image/png",
    base64
  };
}
