import type { FinalResolution, OutputMode, ProviderId, Rect } from "./types";

const GEMINI_RATIOS = [
  [1, 1], [1, 4], [1, 8], [2, 3], [3, 2], [3, 4], [4, 1],
  [4, 3], [4, 5], [5, 4], [8, 1], [9, 16], [16, 9], [21, 9]
] as const;

export function rectSize(bounds: Rect) {
  return {
    width: Math.max(1, Math.round(bounds.right - bounds.left)),
    height: Math.max(1, Math.round(bounds.bottom - bounds.top))
  };
}

export function closestGeminiAspect(width: number, height: number): string {
  const target = width / height;
  let best: readonly [number, number] = GEMINI_RATIOS[0];
  let bestError = Infinity;
  for (const ratio of GEMINI_RATIOS) {
    const error = Math.abs(Math.log(target / (ratio[0] / ratio[1])));
    if (error < bestError) {
      best = ratio;
      bestError = error;
    }
  }
  return `${best[0]}:${best[1]}`;
}

const OPENAI_MIN_PIXELS = 655_360;
const OPENAI_MAX_PIXELS = 8_294_400;
const OPENAI_MAX_EDGE = 3_840;

export function openAIOutputSize(
  width: number,
  height: number,
  mode: OutputMode,
  finalResolution: FinalResolution = "2K"
): { width: number; height: number } {
  const inputWidth = Math.max(1, width);
  const inputHeight = Math.max(1, height);
  const landscape = inputWidth >= inputHeight;
  const targetRatio = Math.min(3, Math.max(1, landscape ? inputWidth / inputHeight : inputHeight / inputWidth));
  const inputLongEdge = Math.max(inputWidth, inputHeight);
  const desiredLongEdge = mode === "preview"
    ? Math.min(1_536, Math.max(1_024, inputLongEdge))
    : finalResolution === "4K"
      ? OPENAI_MAX_EDGE
      : Math.min(OPENAI_MAX_EDGE, Math.max(2_048, inputLongEdge));

  let best: { long: number; short: number; score: number } | undefined;
  for (let long = 16; long <= OPENAI_MAX_EDGE; long += 16) {
    const short = Math.max(16, Math.round((long / targetRatio) / 16) * 16);
    const pixels = long * short;
    const ratio = long / short;
    if (short > OPENAI_MAX_EDGE || ratio > 3 || pixels < OPENAI_MIN_PIXELS || pixels > OPENAI_MAX_PIXELS) continue;
    const aspectError = Math.abs(Math.log(ratio / targetRatio));
    const edgeError = Math.abs(long - desiredLongEdge) / desiredLongEdge;
    const score = aspectError * 8 + edgeError;
    if (!best || score < best.score) best = { long, short, score };
  }

  if (!best) throw new Error("无法为 GPT Image 2 计算有效输出尺寸。");
  return landscape
    ? { width: best.long, height: best.short }
    : { width: best.short, height: best.long };
}

export function providerOutput(
  provider: ProviderId,
  mode: OutputMode,
  width: number,
  height: number,
  finalResolution: FinalResolution = "2K"
) {
  if (provider === "gemini") {
    return {
      aspectRatio: closestGeminiAspect(width, height),
      imageSize: mode === "preview" ? "1K" : finalResolution,
      width,
      height
    };
  }

  const size = openAIOutputSize(width, height, mode, finalResolution);
  return {
    size: `${size.width}x${size.height}`,
    quality: mode === "preview" ? "low" : finalResolution === "4K" ? "high" : "medium",
    ...size
  };
}
