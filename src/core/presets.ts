import type { Operation, Preset, ProviderId } from "./types";

const STRUCTURE_LOCK =
  "Preserve the exact composition, character identity, pose, anatomy, silhouette, camera angle, crop and spatial relationships of the input image. Do not add, remove or reposition objects.";

const RENDER_LOCK = `${STRUCTURE_LOCK} Treat the input as an immutable design blueprint. Before rendering, internally identify and lock the subject's face, hair shape and color, skin tone, costume layers, exact local colors, patterns, accessories, props, effects and background. Only improve shading, lighting, material definition and brush finish. Do not change age, gender presentation, facial features, hairstyle, palette, clothing design or object identity.`;

const DEFAULT_PROMPT_SOURCE =
  "原创模板；参考 OpenAI Image Generation 与 Google Gemini Image Generation 官方图像编辑提示规范，并结合原画制作术语改写。";

const BUILTIN_PRESET_DEFINITIONS: Preset[] = [
  {
    id: "line-clean-sketch",
    operation: "lineart",
    name: "草稿净线",
    description: "清理杂线并保留原始造型",
    prompt: {
      openai: `${STRUCTURE_LOCK} Convert the rough drawing into production-ready clean black line art on a pure white background. Resolve only accidental construction lines, overlaps and fuzzy strokes. Use confident tapered lines, consistent hierarchy and closed contours. No color, gray shading, hatching or new details.`,
      gemini: `${STRUCTURE_LOCK} Redraw this rough sketch as crisp professional black line art on white. Remove construction lines and dirt while preserving every intentional contour. Use clean tapered strokes, closed shapes and varied line weight. Do not color, shade or redesign.`
    },
    recommendedReferences: [],
    defaultOutput: "preview",
    source: "Adapted from official image-editing prompt patterns and production line-art terminology."
  },
  {
    id: "line-pencil-ink",
    operation: "lineart",
    name: "铅笔转墨线",
    description: "将铅笔稿转为有粗细变化的墨线",
    prompt: {
      openai: `${STRUCTURE_LOCK} Ink the pencil drawing with elegant digital comic linework. Preserve subtle facial features and gesture. Use expressive pressure-sensitive black strokes, stronger outer contours and delicate interior details on white. Remove graphite texture. No tone or color.`,
      gemini: `${STRUCTURE_LOCK} Transform the pencil marks into refined digital ink. Keep the original expression and gesture exactly. Use bold silhouette lines, fine detail lines and smooth pressure transitions. White background, black lines only, no screentone, shadows or color.`
    },
    recommendedReferences: ["style"],
    defaultOutput: "preview"
  },
  {
    id: "line-extract-color",
    operation: "lineart",
    name: "彩稿提线",
    description: "从彩色草图中提取清晰结构线",
    prompt: {
      openai: `${STRUCTURE_LOCK} Extract a clean, readable line drawing from the colored concept. Convert color boundaries and essential form edges into precise black lines. Ignore lighting gradients, texture noise and cast shadows. White background; no fill colors or gray values.`,
      gemini: `${STRUCTURE_LOCK} Derive polished black line art from this colored sketch. Keep only meaningful contours, facial features, clothing construction and material boundaries. Remove all color, lighting and texture. Pure white ground and clean black strokes.`
    },
    recommendedReferences: [],
    defaultOutput: "preview"
  },
  {
    id: "flat-neutral",
    operation: "flat-color",
    name: "通用干净平涂",
    description: "无光影、边界清晰的基础色",
    prompt: {
      openai: `${STRUCTURE_LOCK} Add clean production flat colors underneath the existing line art. Use one uniform base color per material or region with crisp closed boundaries. Keep the line art visible and unchanged. Neutral balanced palette. No gradients, highlights, shadows, texture or rendering.`,
      gemini: `${STRUCTURE_LOCK} Color the line drawing with precise animation-ready flat base colors. Every enclosed region receives one solid color; retain the original line art above the colors. Use a coherent neutral palette. Absolutely no lighting, gradients, brush texture or shading.`
    },
    recommendedReferences: ["palette"],
    defaultOutput: "preview"
  },
  {
    id: "flat-anime",
    operation: "flat-color",
    name: "日系动画配色",
    description: "明快且区分度高的动画基础色",
    prompt: {
      openai: `${STRUCTURE_LOCK} Apply appealing Japanese animation character flat colors beneath the unchanged line art. Use clean saturated-but-controlled colors, readable material separation and harmonious warm/cool balance. Solid fills only, no cel shadows, gradients, highlights or texture.`,
      gemini: `${STRUCTURE_LOCK} Produce Japanese anime production flats with distinct, harmonious colors for skin, hair, costume and props. Keep all original lines. Solid base colors only; do not add shadow shapes, lighting, gradients or painterly effects.`
    },
    recommendedReferences: ["palette", "character"],
    defaultOutput: "preview"
  },
  {
    id: "flat-game",
    operation: "flat-color",
    name: "游戏原画基础配色",
    description: "强调阵营、材质和视觉焦点",
    prompt: {
      openai: `${STRUCTURE_LOCK} Create professional game concept base-color flats. Establish a strong primary, secondary and accent palette; separate metal, leather, cloth, skin and magical elements clearly. Preserve line art. Use solid local colors only without light, shadow, gradients or texture.`,
      gemini: `${STRUCTURE_LOCK} Fill the concept art with game-production base colors using clear material coding and a focused primary-secondary-accent palette. Preserve every line and shape. No rendering, illumination, ambient occlusion, gradients or surface detail.`
    },
    recommendedReferences: ["palette", "material"],
    defaultOutput: "preview"
  },
  {
    id: "render-cel",
    operation: "render",
    name: "日系赛璐璐",
    description: "清晰影块与动画高光",
    prompt: {
      openai: `${RENDER_LOCK} Render the image as premium Japanese key-animation cel art. Add controlled two-step cel shadows, selective rim light, crisp highlights and clean line integration. Polished commercial anime finish, not painterly.`,
      gemini: `${RENDER_LOCK} Finish this as high-end Japanese cel animation artwork. Use graphic two-tone shadow groups, precise specular accents, subtle atmospheric depth and pristine linework. Avoid photorealism and painterly smudging.`
    },
    recommendedReferences: ["style", "palette"],
    defaultOutput: "final"
  },
  {
    id: "render-anime-painterly",
    operation: "render",
    name: "二次元厚涂",
    description: "保留二次元造型的细腻厚涂",
    prompt: {
      openai: `${RENDER_LOCK} Render as polished semi-realistic anime game key art with confident painterly modeling. Add sculpted form, nuanced skin, rich material response, controlled edges, cinematic key light and refined brushwork.`,
      gemini: `${RENDER_LOCK} Develop the base image into premium painterly anime game art. Model volumes with elegant brushwork, detailed materials, luminous skin and cinematic but readable lighting.`
    },
    recommendedReferences: ["style", "material", "character"],
    defaultOutput: "final"
  },
  {
    id: "render-guofeng",
    operation: "render",
    name: "国风插画",
    description: "东方色彩、云气与细腻材质",
    prompt: {
      openai: `${RENDER_LOCK} Render as sophisticated Chinese fantasy game illustration. Combine refined digital painting with subtle mineral-pigment and silk texture, elegant flowing atmosphere, restrained gold accents and poetic directional light.`,
      gemini: `${RENDER_LOCK} Finish as premium Chinese fantasy concept art with graceful Eastern color harmony, delicate textile and ornament detail, subtle ink-and-mineral-pigment character, layered mist and poetic lighting.`
    },
    recommendedReferences: ["style", "material", "palette"],
    defaultOutput: "final"
  },
  {
    id: "render-western-concept",
    operation: "render",
    name: "欧美概念设计",
    description: "扎实结构与电影级材质设计",
    prompt: {
      openai: `${RENDER_LOCK} Render as AAA Western game concept art. Emphasize believable construction, functional costume details, strong value grouping, weathered material storytelling and cinematic environmental light.`,
      gemini: `${RENDER_LOCK} Create a production-ready Western AAA character concept finish. Add grounded anatomy, practical material definition, subtle wear, strong readable values and cinematic atmosphere.`
    },
    recommendedReferences: ["material", "style"],
    defaultOutput: "final"
  },
  {
    id: "render-cinematic",
    operation: "render",
    name: "电影写实",
    description: "真实材质与戏剧化电影灯光",
    prompt: {
      openai: `${RENDER_LOCK} Translate the artwork into cinematic realistic character key art. Use physically plausible skin and materials, natural micro-detail, dramatic motivated lighting, filmic contrast and subtle depth of field.`,
      gemini: `${RENDER_LOCK} Render the same character and design with cinematic realism. Add realistic material physics, nuanced skin, believable micro-texture, motivated film lighting and restrained lens depth.`
    },
    recommendedReferences: ["character", "material", "style"],
    defaultOutput: "final"
  },
  {
    id: "render-3d-character",
    operation: "render",
    name: "3D 角色渲染",
    description: "高质量角色模型宣传图效果",
    prompt: {
      openai: `${RENDER_LOCK} Render as a high-end stylized 3D game character promotional image. Use clean modeled forms, premium PBR materials, detailed hair cards, subsurface skin, studio-quality three-point lighting and a polished real-time engine finish.`,
      gemini: `${RENDER_LOCK} Convert the existing design into a premium stylized 3D character render. Use production PBR materials, sculpted forms, realistic hair treatment, soft skin scattering, controlled studio lighting and game-engine polish.`
    },
    recommendedReferences: ["material", "style", "character"],
    defaultOutput: "final"
  }
];

export const BUILTIN_PRESETS: Preset[] = BUILTIN_PRESET_DEFINITIONS.map((preset) => ({
  ...preset,
  source: preset.source ?? DEFAULT_PROMPT_SOURCE
}));

export function presetsForOperation(operation: Operation, extra: Preset[] = []): Preset[] {
  return [...BUILTIN_PRESETS, ...extra].filter((preset) => preset.operation === operation);
}

export function composePrompt(preset: Preset, provider: ProviderId, userPrompt = ""): string {
  const base = promptForProvider(preset, provider);
  const user = userPrompt.trim();
  return user ? `${base}\n\nAdditional art direction: ${user}` : base;
}

export function promptForProvider(preset: Preset, provider: ProviderId): string {
  if (provider === "aixoras-banana") return preset.prompt[provider] ?? preset.prompt.gemini;
  return preset.prompt[provider] ?? preset.prompt.openai;
}

export function createFreePreset(operation: Operation, prompt: string): Preset {
  return {
    id: `free-${operation}`,
    operation,
    name: "自由创作",
    description: "只使用你填写的完整提示词，不追加任何内置模板",
    prompt: { openai: prompt, gemini: prompt },
    recommendedReferences: [],
    defaultOutput: "preview"
  };
}

export function validatePreset(preset: Preset): string[] {
  const errors: string[] = [];
  if (!preset || typeof preset !== "object") return ["预设格式无效"];
  if (typeof preset.id !== "string" || !preset.id.trim()) errors.push("id 不能为空");
  if (typeof preset.name !== "string" || !preset.name.trim()) errors.push("名称不能为空");
  if (typeof preset.prompt?.openai !== "string" || !preset.prompt.openai.trim()) errors.push("OpenAI 提示词不能为空");
  if (typeof preset.prompt?.gemini !== "string" || !preset.prompt.gemini.trim()) errors.push("Gemini 提示词不能为空");
  return errors;
}
