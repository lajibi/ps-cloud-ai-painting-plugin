import { describe, expect, it } from "vitest";
import { decodeAsset, encodeRawJpeg, encodeRawPng, invertAlpha, placeInBounds, resizeCover, toRgba } from "../src/photoshop/codec";
import { createUxpDisplayPreview } from "../src/photoshop/bridge";

describe("image codec", () => {
  it("round trips an RGBA PNG", () => {
    const base64 = encodeRawPng({
      width: 2,
      height: 1,
      channels: 4,
      data: new Uint8Array([255, 0, 0, 255, 0, 255, 0, 128])
    });
    const decoded = decodeAsset({ id: "x", name: "x.png", mimeType: "image/png", base64 });
    expect(decoded.width).toBe(2);
    expect(Array.from(toRgba(decoded).data)).toEqual([255, 0, 0, 255, 0, 255, 0, 128]);
  });

  it("resizes and center-crops to the exact target bounds", () => {
    const input = { width: 2, height: 1, channels: 4 as const, data: new Uint8Array(8).fill(255) };
    const output = resizeCover(input, 3, 3);
    expect(output).toMatchObject({ width: 3, height: 3, channels: 4 });
    expect(output.data).toHaveLength(36);
  });

  it("pads trimmed layer pixels back into the requested Photoshop bounds", () => {
    const padded = placeInBounds(
      { width: 1, height: 1, channels: 4, data: new Uint8Array([10, 20, 30, 255]) },
      { left: 11, top: 21, right: 12, bottom: 22 },
      { left: 10, top: 20, right: 13, bottom: 23 }
    );
    expect([padded.width, padded.height]).toEqual([3, 3]);
    expect(Array.from(padded.data.slice(16, 20))).toEqual([10, 20, 30, 255]);
    expect(Array.from(padded.data.slice(0, 4))).toEqual([0, 0, 0, 0]);
  });

  it("inverts only mask alpha for OpenAI edit semantics", () => {
    const inverted = invertAlpha({
      width: 2,
      height: 1,
      channels: 4,
      data: new Uint8Array([255, 255, 255, 255, 255, 255, 255, 64])
    });
    expect(Array.from(inverted.data)).toEqual([255, 255, 255, 0, 255, 255, 255, 191]);
  });

  it("encodes and decodes JPEG when the UXP host has no Buffer global", () => {
    const previous = (globalThis as any).Buffer;
    try {
      delete (globalThis as any).Buffer;
      const base64 = encodeRawJpeg({
        width: 2,
        height: 1,
        channels: 4,
        data: new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255])
      }, 90);
      expect(base64.length).toBeGreaterThan(20);
      expect(decodeAsset({ id: "jpeg", name: "jpeg.jpg", mimeType: "image/jpeg", base64 }))
        .toMatchObject({ width: 2, height: 1, channels: 4 });
    } finally {
      (globalThis as any).Buffer = previous;
    }
  });

  it("converts PNG assets to bounded JPEG data for UXP image elements", () => {
    const image = {
      id: "preview-source",
      name: "preview-source.png",
      mimeType: "image/png" as const,
      base64: encodeRawPng({
        width: 4,
        height: 2,
        channels: 4,
        data: new Uint8Array(4 * 2 * 4).fill(180)
      })
    };
    const preview = createUxpDisplayPreview(image, 2);
    expect(preview).toMatchObject({ mimeType: "image/jpeg", width: 2, height: 1 });
    expect(decodeAsset(preview)).toMatchObject({ width: 2, height: 1, channels: 4 });
  });
});
