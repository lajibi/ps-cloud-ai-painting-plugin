import { describe, expect, it } from "vitest";
import { createLayerName } from "../src/core/naming";

describe("layer naming", () => {
  it("includes action, provider, preset and timestamp", () => {
    expect(createLayerName("render", "gemini", "国风插画", new Date(2026, 6, 14, 9, 5)))
      .toBe("AI-渲染-gemini-国风插画-202607140905");
  });
});
