import { describe, expect, it } from "vitest";
import { BUILTIN_PRESETS, composePrompt, createFreePreset, presetsForOperation, promptForProvider, validatePreset } from "../src/core/presets";

describe("preset library", () => {
  it("contains exactly 12 valid built-in presets", () => {
    expect(BUILTIN_PRESETS).toHaveLength(12);
    expect(new Set(BUILTIN_PRESETS.map((item) => item.id)).size).toBe(12);
    expect(BUILTIN_PRESETS.flatMap(validatePreset)).toEqual([]);
    expect(BUILTIN_PRESETS.every((item) => Boolean(item.source?.trim()))).toBe(true);
  });

  it("has 3 lineart, 3 flat-color and 6 render presets", () => {
    expect(presetsForOperation("lineart")).toHaveLength(3);
    expect(presetsForOperation("flat-color")).toHaveLength(3);
    expect(presetsForOperation("render")).toHaveLength(6);
  });

  it("appends user direction without losing the provider prompt", () => {
    const prompt = composePrompt(BUILTIN_PRESETS[0], "openai", "keep the red scarf");
    expect(prompt).toContain("Preserve the exact composition");
    expect(prompt).toContain("keep the red scarf");
  });

  it("keeps free creation prompts exact without injecting a built-in template", () => {
    const free = createFreePreset("render", "Turn the coat into red silk and keep the pose.");
    expect(composePrompt(free, "openai")).toBe("Turn the coat into red silk and keep the pose.");
    expect(composePrompt(free, "gemini")).not.toContain("Preserve the exact composition");
    expect(free.name).toBe("自由创作");
  });

  it("uses Gemini prompt templates for the Banana relay", () => {
    expect(promptForProvider(BUILTIN_PRESETS[0], "aixoras-banana")).toBe(BUILTIN_PRESETS[0].prompt.gemini);
  });

  it("locks identity, palette and design details in every render preset", () => {
    const renderPresets = presetsForOperation("render");
    for (const preset of renderPresets) {
      for (const provider of ["openai", "gemini"] as const) {
        expect(preset.prompt[provider]).toContain("immutable design blueprint");
        expect(preset.prompt[provider]).toContain("exact local colors");
        expect(preset.prompt[provider]).toContain("facial features");
        expect(preset.prompt[provider]).toContain("clothing design");
      }
    }
  });
});
