import { describe, expect, it } from "vitest";
import { closestGeminiAspect, openAIOutputSize, providerOutput, rectSize } from "../src/core/sizing";

describe("provider sizing", () => {
  it("finds the nearest supported Gemini aspect", () => {
    expect(closestGeminiAspect(1920, 1080)).toBe("16:9");
    expect(closestGeminiAspect(1000, 1400)).toBe("3:4");
  });

  it("uses 1K for Gemini previews and 2K for finals", () => {
    expect(providerOutput("gemini", "preview", 800, 1200)).toMatchObject({ imageSize: "1K", aspectRatio: "2:3" });
    expect(providerOutput("gemini", "final", 800, 1200)).toMatchObject({ imageSize: "2K" });
    expect(providerOutput("gemini", "final", 800, 1200, "4K")).toMatchObject({ imageSize: "4K" });
  });

  it("fits OpenAI sizes to the GPT Image 2 constraints", () => {
    const output = providerOutput("openai", "final", 8000, 4000);
    expect(output).toMatchObject({ size: "3840x1920", quality: "medium" });
    expect(providerOutput("openai", "preview", 1024, 1024)).toMatchObject({ quality: "low" });
    expect(providerOutput("openai", "final", 1024, 1024, "4K")).toMatchObject({ quality: "high" });
    for (const [width, height, mode, resolution] of [
      [64, 64, "preview", "2K"],
      [320, 180, "final", "2K"],
      [100, 2000, "preview", "2K"],
      [2048, 2048, "final", "4K"]
    ] as const) {
      const size = openAIOutputSize(width, height, mode, resolution);
      expect(size.width % 16).toBe(0);
      expect(size.height % 16).toBe(0);
      expect(Math.max(size.width, size.height)).toBeLessThanOrEqual(3840);
      expect(Math.max(size.width / size.height, size.height / size.width)).toBeLessThanOrEqual(3);
      expect(size.width * size.height).toBeGreaterThanOrEqual(655_360);
      expect(size.width * size.height).toBeLessThanOrEqual(8_294_400);
    }
  });

  it("normalizes a bounds rectangle", () => {
    expect(rectSize({ left: 10, top: 20, right: 210, bottom: 170 })).toEqual({ width: 200, height: 150 });
  });
});
