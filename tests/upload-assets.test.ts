import { describe, expect, it } from "vitest";
import { encodeRawPng } from "../src/photoshop/codec";
import {
  GEMINI_INLINE_BUDGET, generationImageBytes, prepareGenerationAssets
} from "../src/core/upload-assets";
import type { ImageAsset, ReferenceImage } from "../src/core/types";

function pngAsset(id: string, width = 8, height = 8): ImageAsset {
  const data = new Uint8Array(width * height * 4);
  for (let index = 0; index < data.length; index += 4) {
    data[index] = (index * 17) % 255;
    data[index + 1] = (index * 31) % 255;
    data[index + 2] = (index * 47) % 255;
    data[index + 3] = 255;
  }
  return {
    id,
    name: `${id}.png`,
    mimeType: "image/png",
    base64: encodeRawPng({ width, height, channels: 4, data }),
    width,
    height
  };
}

describe("generation upload preparation", () => {
  it("keeps an OpenAI selection pair as same-size PNG files", () => {
    const prepared = prepareGenerationAssets(
      "openai",
      "render",
      pngAsset("primary", 12, 8),
      pngAsset("mask", 6, 4),
      []
    );
    expect(prepared.primaryImage.mimeType).toBe("image/png");
    expect(prepared.selectionMask?.mimeType).toBe("image/png");
    expect(prepared.selectionMask).toMatchObject({
      width: prepared.primaryImage.width,
      height: prepared.primaryImage.height
    });
  });

  it("limits references to four and stays under the Gemini inline safety budget", () => {
    const references: ReferenceImage[] = Array.from({ length: 6 }, (_, index) => ({
      image: pngAsset(`ref-${index}`, 16, 16),
      role: "style"
    }));
    const prepared = prepareGenerationAssets("gemini", "render", pngAsset("primary", 24, 16), undefined, references);
    expect(prepared.references).toHaveLength(4);
    expect(prepared.primaryImage.mimeType).toBe("image/png");
    expect(prepared.references.every((item) => item.image.mimeType === "image/png")).toBe(true);
    expect(generationImageBytes(prepared.primaryImage, prepared.selectionMask, prepared.references))
      .toBeLessThanOrEqual(GEMINI_INLINE_BUDGET);
  });

  it("blocks an unreadable image before any provider request", () => {
    expect(() => prepareGenerationAssets("gemini", "lineart", {
      id: "broken",
      name: "broken.png",
      mimeType: "image/png",
      base64: "not-an-image"
    }, undefined, [])).toThrow("无法读取图像");
  });
});
