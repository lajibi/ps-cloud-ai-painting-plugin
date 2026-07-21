import type { CaptureResult, DocumentContext, ImageAsset, ImportTarget, Rect, SourceMode } from "../core/types";
import { rectSize } from "../core/sizing";
import { createLayerName } from "../core/naming";
import {
  encodeRawJpeg, encodeRawPng, decodeAsset, placeInBounds, resizeCover, resizeToFit, type RawImage
} from "./codec";
import { base64ToBytes } from "../providers/utils";

function ps(): any {
  const module = window.require?.("photoshop");
  if (!module) throw new Error("请在 Photoshop UXP 环境中运行插件。");
  return module;
}

function asNumber(value: any): number {
  return typeof value === "number" ? value : Number(value?._value ?? value ?? 0);
}

function normalizeBounds(bounds: any): Rect {
  return {
    left: Math.round(asNumber(bounds.left)),
    top: Math.round(asNumber(bounds.top)),
    right: Math.round(asNumber(bounds.right)),
    bottom: Math.round(asNumber(bounds.bottom))
  };
}

function fullDocumentBounds(doc: any): Rect {
  return { left: 0, top: 0, right: Math.round(asNumber(doc.width)), bottom: Math.round(asNumber(doc.height)) };
}

function findLayerById(layers: any[], layerId: number): any | undefined {
  for (const layer of layers) {
    if (layer.id === layerId) return layer;
    const nested = layer.layers ? findLayerById(Array.from(layer.layers), layerId) : undefined;
    if (nested) return nested;
  }
  return undefined;
}

function findLayersByName(layers: any[], layerName: string, matches: any[] = []): any[] {
  for (const layer of layers) {
    if (layer.name === layerName) matches.push(layer);
    if (layer.layers) findLayersByName(Array.from(layer.layers), layerName, matches);
  }
  return matches;
}

function intersectBounds(first: Rect, second: Rect): Rect | undefined {
  const bounds = {
    left: Math.max(first.left, second.left),
    top: Math.max(first.top, second.top),
    right: Math.min(first.right, second.right),
    bottom: Math.min(first.bottom, second.bottom)
  };
  return bounds.right > bounds.left && bounds.bottom > bounds.top ? bounds : undefined;
}

function pixelsTo8Bit(data: Uint8Array | Uint16Array | Float32Array): Uint8Array {
  if (data instanceof Uint8Array) return data;
  const output = new Uint8Array(data.length);
  if (data instanceof Uint16Array) {
    for (let index = 0; index < data.length; index += 1) output[index] = Math.round(data[index] * 255 / 65_535);
    return output;
  }
  for (let index = 0; index < data.length; index += 1) {
    output[index] = Math.round(Math.min(1, Math.max(0, data[index])) * 255);
  }
  return output;
}

export interface ReferenceAssetBundle {
  image: ImageAsset;
  preview: ImageAsset;
}

function jpegPreviewFromRaw(source: ImageAsset, raw: RawImage, maxEdge = 1_280): ImageAsset {
  const preview = resizeToFit(raw, maxEdge);
  return {
    id: `${source.id}-preview`,
    name: source.name.replace(/\.(png|jpe?g)$/i, ".jpg"),
    mimeType: "image/jpeg",
    base64: encodeRawJpeg(preview, 86),
    width: preview.width,
    height: preview.height
  };
}

export function createUxpDisplayPreview(source: ImageAsset, maxEdge = 1_280): ImageAsset {
  return jpegPreviewFromRaw(source, decodeAsset(source), maxEdge);
}

async function selectionCapture(doc: any, fullBounds: Rect): Promise<{ asset: ImageAsset; bounds: Rect } | undefined> {
  const { imaging } = ps();
  const domBounds = doc.selection?.bounds;
  if (!domBounds) return undefined;
  const bounds = intersectBounds(normalizeBounds(domBounds), fullBounds);
  if (!bounds) return undefined;

  let result: any;
  try {
    result = await imaging.getSelection({ documentID: doc.id, sourceBounds: bounds });
    const raw = await result.imageData.getData({ chunky: true, fullRange: true });
    const data = pixelsTo8Bit(raw);
    const sourceBounds = normalizeBounds(result.sourceBounds ?? bounds);
    const components = Math.max(1, result.imageData.components ?? 1);
    const width = bounds.right - bounds.left;
    const height = bounds.bottom - bounds.top;
    const mask = new Uint8Array(width * height * 4);
    let hasSelection = false;
    for (let sourceY = 0; sourceY < result.imageData.height; sourceY += 1) {
      const targetY = sourceY + sourceBounds.top - bounds.top;
      if (targetY < 0 || targetY >= height) continue;
      for (let sourceX = 0; sourceX < result.imageData.width; sourceX += 1) {
        const targetX = sourceX + sourceBounds.left - bounds.left;
        if (targetX < 0 || targetX >= width) continue;
        const value = data[(sourceY * result.imageData.width + sourceX) * components];
        hasSelection ||= value > 0;
        const index = (targetY * width + targetX) * 4;
        mask[index] = 255;
        mask[index + 1] = 255;
        mask[index + 2] = 255;
        mask[index + 3] = value;
      }
    }
    if (!hasSelection) return undefined;
    return {
      bounds,
      asset: {
        id: `selection-${Date.now()}`,
        name: "selection-mask.png",
        mimeType: "image/png",
        base64: encodeRawPng({ width, height, data: mask, channels: 4 }),
        width,
        height,
        bounds
      }
    };
  } finally {
    result?.imageData?.dispose();
  }
}

export async function hasOpenDocument(): Promise<boolean> {
  try {
    return Boolean(ps().app.activeDocument);
  } catch {
    return false;
  }
}

export async function getDocumentContext(): Promise<DocumentContext | null> {
  try {
    const doc = ps().app.activeDocument;
    if (!doc) return null;
    const layer = doc.activeLayers?.[0];
    const bounds = doc.selection?.bounds;
    return {
      documentId: doc.id,
      documentName: String(doc.title ?? doc.name ?? "未命名文档"),
      documentWidth: Math.round(asNumber(doc.width)),
      documentHeight: Math.round(asNumber(doc.height)),
      activeLayerId: layer?.id,
      activeLayerName: layer?.name ? String(layer.name) : undefined,
      hasSelection: Boolean(bounds && normalizeBounds(bounds).right > normalizeBounds(bounds).left)
    };
  } catch {
    return null;
  }
}

export async function captureSource(sourceMode: SourceMode, useSelection: boolean): Promise<CaptureResult> {
  const { core } = ps();
  return core.executeAsModal(
    () => captureSourceInModal(sourceMode, useSelection),
    { commandName: "读取 AI 绘画输入" }
  );
}

async function captureSourceInModal(sourceMode: SourceMode, useSelection: boolean): Promise<CaptureResult> {
  const { app, imaging } = ps();
  const doc = app.activeDocument;
  if (!doc) throw new Error("请先打开一个 Photoshop 文档。");
  const fullBounds = fullDocumentBounds(doc);
  const selection = useSelection ? await selectionCapture(doc, fullBounds) : undefined;
  const activeLayer = doc.activeLayers?.[0];
  if (sourceMode === "current-layer" && !activeLayer) throw new Error("请先选择一个图层。");

  const layerBounds = activeLayer ? normalizeBounds(activeLayer.boundsNoEffects ?? activeLayer.bounds) : undefined;
  const requestedBounds = selection?.bounds
    ?? (sourceMode === "current-layer" && layerBounds && layerBounds.right > layerBounds.left && layerBounds.bottom > layerBounds.top
      ? layerBounds
      : fullBounds);
  const requestedSize = rectSize(requestedBounds);
  let normalized: RawImage = {
    width: requestedSize.width,
    height: requestedSize.height,
    data: new Uint8Array(requestedSize.width * requestedSize.height * 4),
    channels: 4 as const
  };
  const shouldReadPixels = sourceMode === "visible-composite"
    || Boolean(layerBounds && intersectBounds(layerBounds, requestedBounds));

  if (shouldReadPixels) {
    const result = await imaging.getPixels({
      documentID: doc.id,
      ...(sourceMode === "current-layer" ? { layerID: activeLayer.id } : {}),
      sourceBounds: requestedBounds,
      colorSpace: "RGB",
      colorProfile: "sRGB IEC61966-2.1",
      componentSize: 8,
      applyAlpha: false
    });
    try {
      const buffer = await result.imageData.getData({ chunky: true });
      const data = pixelsTo8Bit(buffer);
      const channels = result.imageData.components as 1 | 2 | 3 | 4;
      const actualBounds = normalizeBounds(result.sourceBounds ?? requestedBounds);
      normalized = placeInBounds({
        width: result.imageData.width,
        height: result.imageData.height,
        data,
        channels
      }, actualBounds, requestedBounds);
    } finally {
      result.imageData.dispose();
    }
  }
  const image: ImageAsset = {
    id: `canvas-${Date.now()}`,
    name: "photoshop-input.png",
    mimeType: "image/png",
    base64: encodeRawPng(normalized),
    width: normalized.width,
    height: normalized.height,
    bounds: requestedBounds
  };

  return {
    primaryImage: image,
    selectionMask: selection?.asset,
    targetBounds: requestedBounds,
    documentId: doc.id,
    documentName: String(doc.title ?? doc.name ?? "未命名文档"),
    documentWidth: Math.round(asNumber(doc.width)),
    documentHeight: Math.round(asNumber(doc.height)),
    sourceLayerId: activeLayer?.id,
    sourceLayerName: activeLayer?.name ? String(activeLayer.name) : undefined
  };
}

async function ensureLayerMask(layer: any): Promise<void> {
  const { action } = ps();
  layer.selected = true;
  await action.batchPlay([{
    _obj: "make",
    new: { _class: "channel" },
    at: { _ref: "channel", _enum: "channel", _value: "mask" },
    using: { _enum: "userMaskEnabled", _value: "hideAll" },
    _options: { dialogOptions: "dontDisplay" }
  }], {});
}

export async function importResult(
  result: ImageAsset,
  capture: ImportTarget,
  operation: Parameters<typeof createLayerName>[0],
  provider: Parameters<typeof createLayerName>[1],
  presetName: string
): Promise<number> {
  const { app, constants, core, imaging } = ps();
  const size = rectSize(capture.targetBounds);
  const decoded = resizeCover(decodeAsset(result), size.width, size.height);

  return core.executeAsModal(async () => {
    const documents = Array.from(app.documents) as any[];
    let doc = documents.find((item: any) => item.id === capture.documentId);
    if (!doc) {
      const matching = documents.filter((item: any) => (
        String(item.title ?? item.name ?? "") === capture.documentName
        && Math.round(asNumber(item.width)) === capture.documentWidth
        && Math.round(asNumber(item.height)) === capture.documentHeight
      ));
      if (matching.length === 1) doc = matching[0];
    }
    if (!doc) throw new Error("找不到生成时的原 Photoshop 文档。结果仍可另存为图像文件。");
    app.activeDocument = doc;
    let sourceLayer = capture.sourceLayerId
      ? findLayerById(Array.from(doc.layers), capture.sourceLayerId)
      : undefined;
    if (!sourceLayer && capture.sourceLayerName) {
      const byName = findLayersByName(Array.from(doc.layers), capture.sourceLayerName);
      if (byName.length === 1) sourceLayer = byName[0];
    }
    const layer = await doc.createPixelLayer({ name: createLayerName(operation, provider, presetName) });
    if (!layer) throw new Error("Photoshop 未能创建结果图层。");
    try {
      if (sourceLayer) layer.move(sourceLayer, constants.ElementPlacement.PLACEBEFORE);
      const imageData = await imaging.createImageDataFromBuffer(decoded.data, {
        width: decoded.width,
        height: decoded.height,
        components: 4,
        chunky: true,
        colorSpace: "RGB",
        colorProfile: "sRGB IEC61966-2.1"
      });
      try {
        await imaging.putPixels({
          documentID: doc.id,
          layerID: layer.id,
          imageData,
          replace: true,
          targetBounds: { left: capture.targetBounds.left, top: capture.targetBounds.top },
          commandName: "导入 AI 绘画结果"
        });
      } finally {
        imageData.dispose();
      }

      if (capture.selectionMask) {
        await ensureLayerMask(layer);
        const maskDecoded = decodeAsset(capture.selectionMask);
        const alpha = new Uint8Array(maskDecoded.width * maskDecoded.height);
        const rgba = maskDecoded.data;
        for (let pixel = 0; pixel < alpha.length; pixel += 1) {
          alpha[pixel] = rgba[pixel * maskDecoded.channels + (maskDecoded.channels - 1)];
        }
        const maskData = await imaging.createImageDataFromBuffer(alpha, {
          width: maskDecoded.width,
          height: maskDecoded.height,
          components: 1,
          chunky: false,
          colorSpace: "Grayscale",
          colorProfile: "Gray Gamma 2.2"
        });
        try {
          await imaging.putLayerMask({
            documentID: doc.id,
            layerID: layer.id,
            kind: "user",
            imageData: maskData,
            replace: true,
            targetBounds: { left: capture.targetBounds.left, top: capture.targetBounds.top },
            commandName: "应用原始选区蒙版"
          });
        } finally {
          maskData.dispose();
        }
      }
      return layer.id;
    } catch (error) {
      await layer.delete().catch(() => undefined);
      throw error;
    }
  }, { commandName: "PS 云 AI 绘画" });
}

export async function captureCurrentLayerAsReference(): Promise<ReferenceAssetBundle> {
  const { app, core, imaging } = ps();
  return core.executeAsModal(async () => {
    const doc = app.activeDocument;
    if (!doc) throw new Error("请先打开一个 Photoshop 文档。");
    const layer = doc.activeLayers?.[0];
    if (!layer) throw new Error("请先选择一个图层。");

    const layerBounds = normalizeBounds(layer.boundsNoEffects ?? layer.bounds);
    const sourceBounds = intersectBounds(layerBounds, fullDocumentBounds(doc));
    if (!sourceBounds) throw new Error("当前图层在画布内没有可读取的像素，请选择包含可见内容的图层。");
    const sourceSize = rectSize(sourceBounds);
    const maxEdge = Math.max(sourceSize.width, sourceSize.height);
    const targetSize = maxEdge > 2_048
      ? sourceSize.width >= sourceSize.height ? { width: 2_048 } : { height: 2_048 }
      : undefined;

    let result: any;
    try {
      result = await imaging.getPixels({
        documentID: doc.id,
        layerID: layer.id,
        sourceBounds,
        ...(targetSize ? { targetSize } : {}),
        colorSpace: "RGB",
        colorProfile: "sRGB IEC61966-2.1",
        componentSize: 8,
        applyAlpha: true
      });
      if (!result?.imageData?.width || !result?.imageData?.height) {
        throw new Error("当前图层没有可读取的像素，请选择普通像素图层或包含可见内容的图层。");
      }
      const buffer = await result.imageData.getData({ chunky: true });
      const raw: RawImage = {
        width: result.imageData.width,
        height: result.imageData.height,
        data: pixelsTo8Bit(buffer),
        channels: result.imageData.components as 1 | 2 | 3 | 4
      };
      const layerName = String(layer.name ?? "当前图层").replace(/[\\/:*?"<>|]/g, "_");
      const image: ImageAsset = {
        id: `layer-reference-${Date.now()}`,
        name: `${layerName}.png`,
        mimeType: "image/png",
        base64: encodeRawPng(raw),
        width: raw.width,
        height: raw.height
      };
      const encodedPreview = await imaging.encodeImageData({ imageData: result.imageData, base64: true });
      const preview: ImageAsset = {
        id: `${image.id}-preview`,
        name: `${layerName}-preview.jpg`,
        mimeType: "image/jpeg",
        base64: String(encodedPreview),
        width: raw.width,
        height: raw.height
      };
      return { image, preview };
    } finally {
      result?.imageData?.dispose();
    }
  }, { commandName: "读取参考图图层" });
}

export async function pickReferenceFile(): Promise<ReferenceAssetBundle | undefined> {
  const fs = window.require?.("uxp")?.storage?.localFileSystem;
  if (!fs) return undefined;
  const file = await fs.getFileForOpening({ types: ["png", "jpg", "jpeg"] });
  if (!file) return undefined;
  const data = new Uint8Array(await file.read({ format: window.require?.("uxp")?.storage?.formats?.binary }));
  const lower = file.name.toLowerCase();
  const mimeType = lower.endsWith(".jpg") || lower.endsWith(".jpeg") ? "image/jpeg" : "image/png";
  let binary = "";
  for (let i = 0; i < data.length; i += 0x8000) binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
  const asset: ImageAsset = { id: `file-${Date.now()}`, name: file.name, mimeType, base64: btoa(binary) };
  try {
    const decoded = decodeAsset(asset);
    const image = { ...asset, width: decoded.width, height: decoded.height };
    return { image, preview: jpegPreviewFromRaw(image, decoded) };
  } catch {
    throw new Error(`无法读取参考图“${file.name}”，请改用有效的 PNG 或 JPEG 文件。`);
  }
}

export async function saveResultToFile(result: ImageAsset): Promise<boolean> {
  const uxp = window.require?.("uxp");
  const fs = uxp?.storage?.localFileSystem;
  if (!fs) throw new Error("当前 UXP 环境无法打开文件保存窗口。");
  const extension = result.mimeType === "image/jpeg" ? "jpg" : "png";
  const suggestedName = result.name?.replace(/\.(png|jpe?g)$/i, `.${extension}`) || `ai-result.${extension}`;
  const file = await fs.getFileForSaving(suggestedName, { types: [extension] });
  if (!file) return false;
  const bytes = base64ToBytes(result.base64);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  await file.write(buffer, { format: uxp.storage.formats.binary });
  return true;
}
