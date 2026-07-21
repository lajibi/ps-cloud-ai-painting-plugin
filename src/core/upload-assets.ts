import type { ImageAsset, Operation, ProviderId, ReferenceImage } from "./types";
import {
  decodeAsset, encodeRawJpeg, encodeRawPng, resizeExact, resizeToFit, type RawImage
} from "../photoshop/codec";

const MIB = 1024 * 1024;
export const GEMINI_INLINE_BUDGET = 18 * MIB;
export const OPENAI_FILE_BUDGET = 49 * MIB;

export function base64ByteLength(value: string): number {
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor(value.length * 3 / 4) - padding);
}

export function generationImageBytes(
  primaryImage: ImageAsset,
  selectionMask: ImageAsset | undefined,
  references: ReferenceImage[]
): number {
  return [primaryImage, selectionMask, ...references.map((item) => item.image)]
    .filter(Boolean)
    .reduce((total, image) => total + base64ByteLength((image as ImageAsset).base64), 0);
}

function withExtension(name: string, mimeType: ImageAsset["mimeType"]): string {
  const base = name.replace(/\.(png|jpe?g)$/i, "") || "image";
  return `${base}.${mimeType === "image/jpeg" ? "jpg" : "png"}`;
}

function encodedAsset(
  source: ImageAsset,
  raw: RawImage,
  mimeType: ImageAsset["mimeType"],
  quality = 90
): ImageAsset {
  return {
    ...source,
    name: withExtension(source.name, mimeType),
    mimeType,
    base64: mimeType === "image/jpeg" ? encodeRawJpeg(raw, quality) : encodeRawPng(raw),
    width: raw.width,
    height: raw.height
  };
}

function optimizeOne(
  source: ImageAsset,
  maxEdge: number,
  mimeType: ImageAsset["mimeType"],
  quality = 90
): ImageAsset {
  let raw: RawImage;
  try {
    raw = resizeToFit(decodeAsset(source), maxEdge);
  } catch {
    throw new Error(`无法读取图像“${source.name}”，请改用有效的 PNG 或 JPEG 文件。`);
  }
  return encodedAsset(source, raw, mimeType, quality);
}

function optimizePair(
  primary: ImageAsset,
  mask: ImageAsset,
  maxEdge: number,
  primaryMime: ImageAsset["mimeType"],
  quality = 90
): { primaryImage: ImageAsset; selectionMask: ImageAsset } {
  let rawPrimary: RawImage;
  let rawMask: RawImage;
  try {
    rawPrimary = resizeToFit(decodeAsset(primary), maxEdge);
    rawMask = resizeExact(decodeAsset(mask), rawPrimary.width, rawPrimary.height);
  } catch {
    throw new Error("无法读取主图或选区蒙版，请重新建立选区后再试。");
  }
  return {
    primaryImage: encodedAsset(primary, rawPrimary, primaryMime, quality),
    selectionMask: encodedAsset(mask, rawMask, "image/png")
  };
}

function optimizeReferences(
  references: ReferenceImage[],
  maxEdge: number,
  quality = 88,
  preserveOriginalMime = false
): ReferenceImage[] {
  return references.slice(0, 4).map((reference) => ({
    ...reference,
    image: optimizeOne(
      reference.image,
      maxEdge,
      preserveOriginalMime ? reference.image.mimeType : "image/jpeg",
      quality
    )
  }));
}

function assertOpenAIBudget(primaryImage: ImageAsset, selectionMask: ImageAsset | undefined, references: ReferenceImage[]) {
  const oversized = [primaryImage, selectionMask, ...references.map((item) => item.image)]
    .filter(Boolean)
    .find((image) => base64ByteLength((image as ImageAsset).base64) >= OPENAI_FILE_BUDGET);
  if (oversized) {
    throw new Error(`图像“${(oversized as ImageAsset).name}”压缩后仍接近 50MB，已在上传前停止。请缩小画布或参考图。`);
  }
  if (selectionMask && (
    primaryImage.mimeType !== selectionMask.mimeType
    || primaryImage.width !== selectionMask.width
    || primaryImage.height !== selectionMask.height
  )) {
    throw new Error("OpenAI 主图与选区蒙版必须保持同格式、同尺寸，已在上传前停止。");
  }
}

function prepareOpenAI(
  operation: Operation,
  primaryImage: ImageAsset,
  selectionMask: ImageAsset | undefined,
  references: ReferenceImage[]
) {
  const optimizedReferences = optimizeReferences(references, 2_048, 90);
  if (selectionMask) {
    let pair = optimizePair(primaryImage, selectionMask, 3_840, "image/png");
    if (base64ByteLength(pair.primaryImage.base64) >= OPENAI_FILE_BUDGET) {
      pair = optimizePair(primaryImage, selectionMask, 2_560, "image/png");
    }
    assertOpenAIBudget(pair.primaryImage, pair.selectionMask, optimizedReferences);
    return { ...pair, references: optimizedReferences };
  }

  let preparedPrimary = optimizeOne(
    primaryImage,
    3_840,
    operation === "lineart" ? "image/png" : "image/jpeg",
    92
  );
  if (base64ByteLength(preparedPrimary.base64) >= OPENAI_FILE_BUDGET) {
    preparedPrimary = optimizeOne(primaryImage, 2_560, "image/jpeg", 88);
  }
  assertOpenAIBudget(preparedPrimary, undefined, optimizedReferences);
  return { primaryImage: preparedPrimary, selectionMask: undefined, references: optimizedReferences };
}

function prepareGemini(
  operation: Operation,
  primaryImage: ImageAsset,
  selectionMask: ImageAsset | undefined,
  references: ReferenceImage[]
) {
  const build = (primaryEdge: number, referenceEdge: number, forceJpeg: boolean, quality: number) => {
    const primaryMime: ImageAsset["mimeType"] = forceJpeg ? "image/jpeg" : primaryImage.mimeType;
    const pair = selectionMask
      ? optimizePair(primaryImage, selectionMask, primaryEdge, primaryMime, quality)
      : { primaryImage: optimizeOne(primaryImage, primaryEdge, primaryMime, quality), selectionMask: undefined };
    return {
      ...pair,
      references: optimizeReferences(references, referenceEdge, Math.max(82, quality - 2), !forceJpeg)
    };
  };

  let prepared = build(3_072, 2_048, false, 92);
  if (generationImageBytes(prepared.primaryImage, prepared.selectionMask, prepared.references) > GEMINI_INLINE_BUDGET) {
    prepared = build(2_048, 1_536, true, 88);
  }
  if (generationImageBytes(prepared.primaryImage, prepared.selectionMask, prepared.references) > GEMINI_INLINE_BUDGET) {
    prepared = build(1_536, 1_024, true, 84);
  }
  if (generationImageBytes(prepared.primaryImage, prepared.selectionMask, prepared.references) > GEMINI_INLINE_BUDGET) {
    throw new Error("主图与参考图压缩后仍超过 Gemini 的安全上传预算，已在上传前停止。请减少参考图或缩小画布。");
  }
  return prepared;
}

export function prepareGenerationAssets(
  provider: ProviderId,
  operation: Operation,
  primaryImage: ImageAsset,
  selectionMask: ImageAsset | undefined,
  references: ReferenceImage[]
): { primaryImage: ImageAsset; selectionMask?: ImageAsset; references: ReferenceImage[] } {
  if (provider === "gemini") return prepareGemini(operation, primaryImage, selectionMask, references);
  if (provider === "aixoras" || provider === "aixoras-banana") {
    const prepared = prepareOpenAI(operation, primaryImage, undefined, []);
    return { primaryImage: prepared.primaryImage, selectionMask: undefined, references: [] };
  }
  return prepareOpenAI(operation, primaryImage, selectionMask, references);
}
