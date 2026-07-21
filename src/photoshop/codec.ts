import { decode as decodePng, encode as encodePng } from "fast-png";
import jpeg from "jpeg-js";
import { Buffer } from "buffer";
import type { ImageAsset } from "../core/types";
import { base64ToBytes, bytesToBase64 } from "../providers/utils";

export interface RawImage {
  width: number;
  height: number;
  data: Uint8Array;
  channels: 1 | 2 | 3 | 4;
}

function ensureBufferCompatibility(): void {
  // jpeg-js expects the Node Buffer global even when returning typed arrays.
  // Photoshop UXP does not provide it, so expose the browser-compatible shim
  // only when the host has no native implementation.
  if (!(globalThis as any).Buffer) (globalThis as any).Buffer = Buffer;
}

export function encodeRawPng(raw: RawImage): string {
  const bytes = encodePng({
    width: raw.width,
    height: raw.height,
    data: raw.data,
    channels: raw.channels,
    depth: 8
  });
  return bytesToBase64(bytes);
}

export function encodeRawJpeg(rawInput: RawImage, quality = 90): string {
  ensureBufferCompatibility();
  const raw = toRgba(rawInput);
  const encoded = jpeg.encode({ width: raw.width, height: raw.height, data: raw.data }, quality);
  return bytesToBase64(encoded.data);
}

export function decodeAsset(asset: ImageAsset): RawImage {
  const bytes = base64ToBytes(asset.base64);
  if (asset.mimeType === "image/jpeg") {
    ensureBufferCompatibility();
    const decoded = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true });
    return { width: decoded.width, height: decoded.height, data: decoded.data, channels: 4 };
  }
  const decoded = decodePng(bytes);
  return {
    width: decoded.width,
    height: decoded.height,
    data: new Uint8Array(decoded.data),
    channels: decoded.channels as 1 | 2 | 3 | 4
  };
}

function rgbaAt(raw: RawImage, index: number): [number, number, number, number] {
  if (raw.channels === 4) return [raw.data[index], raw.data[index + 1], raw.data[index + 2], raw.data[index + 3]];
  if (raw.channels === 3) return [raw.data[index], raw.data[index + 1], raw.data[index + 2], 255];
  if (raw.channels === 2) return [raw.data[index], raw.data[index], raw.data[index], raw.data[index + 1]];
  return [raw.data[index], raw.data[index], raw.data[index], 255];
}

export function toRgba(raw: RawImage): RawImage {
  if (raw.channels === 4) return raw;
  const data = new Uint8Array(raw.width * raw.height * 4);
  for (let pixel = 0; pixel < raw.width * raw.height; pixel += 1) {
    const sourceIndex = pixel * raw.channels;
    const [r, g, b, a] = rgbaAt(raw, sourceIndex);
    const targetIndex = pixel * 4;
    data[targetIndex] = r;
    data[targetIndex + 1] = g;
    data[targetIndex + 2] = b;
    data[targetIndex + 3] = a;
  }
  return { width: raw.width, height: raw.height, data, channels: 4 };
}

export function placeInBounds(rawInput: RawImage, sourceBounds: ImageAsset["bounds"], targetBounds: ImageAsset["bounds"]): RawImage {
  const raw = toRgba(rawInput);
  if (!sourceBounds || !targetBounds) return raw;
  const width = Math.max(1, targetBounds.right - targetBounds.left);
  const height = Math.max(1, targetBounds.bottom - targetBounds.top);
  if (
    raw.width === width
    && raw.height === height
    && sourceBounds.left === targetBounds.left
    && sourceBounds.top === targetBounds.top
  ) return raw;

  const output = new Uint8Array(width * height * 4);
  const offsetX = sourceBounds.left - targetBounds.left;
  const offsetY = sourceBounds.top - targetBounds.top;
  for (let sourceY = 0; sourceY < raw.height; sourceY += 1) {
    const targetY = sourceY + offsetY;
    if (targetY < 0 || targetY >= height) continue;
    for (let sourceX = 0; sourceX < raw.width; sourceX += 1) {
      const targetX = sourceX + offsetX;
      if (targetX < 0 || targetX >= width) continue;
      const sourceIndex = (sourceY * raw.width + sourceX) * 4;
      const targetIndex = (targetY * width + targetX) * 4;
      output.set(raw.data.subarray(sourceIndex, sourceIndex + 4), targetIndex);
    }
  }
  return { width, height, data: output, channels: 4 };
}

export function invertAlpha(rawInput: RawImage): RawImage {
  const raw = toRgba(rawInput);
  const data = raw.data.slice();
  for (let pixel = 0; pixel < raw.width * raw.height; pixel += 1) {
    data[pixel * 4 + 3] = 255 - data[pixel * 4 + 3];
  }
  return { ...raw, data };
}

export function resizeCover(rawInput: RawImage, targetWidth: number, targetHeight: number): RawImage {
  const raw = toRgba(rawInput);
  if (raw.width === targetWidth && raw.height === targetHeight) return raw;
  const scale = Math.max(targetWidth / raw.width, targetHeight / raw.height);
  const cropWidth = targetWidth / scale;
  const cropHeight = targetHeight / scale;
  const offsetX = (raw.width - cropWidth) / 2;
  const offsetY = (raw.height - cropHeight) / 2;
  const output = new Uint8Array(targetWidth * targetHeight * 4);

  for (let y = 0; y < targetHeight; y += 1) {
    const sourceY = Math.min(raw.height - 1, Math.max(0, offsetY + (y + 0.5) / scale - 0.5));
    const y0 = Math.floor(sourceY);
    const y1 = Math.min(raw.height - 1, y0 + 1);
    const fy = sourceY - y0;
    for (let x = 0; x < targetWidth; x += 1) {
      const sourceX = Math.min(raw.width - 1, Math.max(0, offsetX + (x + 0.5) / scale - 0.5));
      const x0 = Math.floor(sourceX);
      const x1 = Math.min(raw.width - 1, x0 + 1);
      const fx = sourceX - x0;
      const targetIndex = (y * targetWidth + x) * 4;
      for (let channel = 0; channel < 4; channel += 1) {
        const p00 = raw.data[(y0 * raw.width + x0) * 4 + channel];
        const p10 = raw.data[(y0 * raw.width + x1) * 4 + channel];
        const p01 = raw.data[(y1 * raw.width + x0) * 4 + channel];
        const p11 = raw.data[(y1 * raw.width + x1) * 4 + channel];
        output[targetIndex + channel] = Math.round(
          p00 * (1 - fx) * (1 - fy) + p10 * fx * (1 - fy) + p01 * (1 - fx) * fy + p11 * fx * fy
        );
      }
    }
  }
  return { width: targetWidth, height: targetHeight, data: output, channels: 4 };
}

export function resizeExact(rawInput: RawImage, targetWidth: number, targetHeight: number): RawImage {
  const raw = toRgba(rawInput);
  const width = Math.max(1, Math.round(targetWidth));
  const height = Math.max(1, Math.round(targetHeight));
  if (raw.width === width && raw.height === height) return raw;
  const output = new Uint8Array(width * height * 4);

  for (let y = 0; y < height; y += 1) {
    const sourceY = Math.min(raw.height - 1, Math.max(0, (y + 0.5) * raw.height / height - 0.5));
    const y0 = Math.floor(sourceY);
    const y1 = Math.min(raw.height - 1, y0 + 1);
    const fy = sourceY - y0;
    for (let x = 0; x < width; x += 1) {
      const sourceX = Math.min(raw.width - 1, Math.max(0, (x + 0.5) * raw.width / width - 0.5));
      const x0 = Math.floor(sourceX);
      const x1 = Math.min(raw.width - 1, x0 + 1);
      const fx = sourceX - x0;
      const targetIndex = (y * width + x) * 4;
      for (let channel = 0; channel < 4; channel += 1) {
        const p00 = raw.data[(y0 * raw.width + x0) * 4 + channel];
        const p10 = raw.data[(y0 * raw.width + x1) * 4 + channel];
        const p01 = raw.data[(y1 * raw.width + x0) * 4 + channel];
        const p11 = raw.data[(y1 * raw.width + x1) * 4 + channel];
        output[targetIndex + channel] = Math.round(
          p00 * (1 - fx) * (1 - fy) + p10 * fx * (1 - fy) + p01 * (1 - fx) * fy + p11 * fx * fy
        );
      }
    }
  }
  return { width, height, data: output, channels: 4 };
}

export function resizeToFit(rawInput: RawImage, maxEdge: number): RawImage {
  const raw = toRgba(rawInput);
  const longest = Math.max(raw.width, raw.height);
  if (longest <= maxEdge) return raw;
  const scale = maxEdge / longest;
  return resizeExact(raw, Math.max(1, Math.round(raw.width * scale)), Math.max(1, Math.round(raw.height * scale)));
}
