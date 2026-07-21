import type { CaptureResult, GenerationResult, ImportTarget, Operation } from "../core/types";

const POINTER_KEY = "ps-cloud-ai:result-cache-slot";
const FALLBACK_PREFIX = "ps-cloud-ai:result-cache:";
const SLOT_FILES = { a: "last-result-a.json", b: "last-result-b.json" } as const;
type Slot = keyof typeof SLOT_FILES;

export interface CachedResultContext {
  target: ImportTarget;
  operation: Operation;
  presetName: string;
}

export interface CachedGenerationResult {
  version: 1;
  savedAt: number;
  imported: boolean;
  result: GenerationResult;
  context: CachedResultContext;
}

export function toImportTarget(capture: CaptureResult): ImportTarget {
  return {
    selectionMask: capture.selectionMask,
    targetBounds: capture.targetBounds,
    documentId: capture.documentId,
    documentName: capture.documentName,
    documentWidth: capture.documentWidth,
    documentHeight: capture.documentHeight,
    sourceLayerId: capture.sourceLayerId,
    sourceLayerName: capture.sourceLayerName
  };
}

function activeSlot(): Slot {
  return localStorage.getItem(POINTER_KEY) === "b" ? "b" : "a";
}

function uxpFileSystem(): any | null {
  try {
    return window.require?.("uxp")?.storage?.localFileSystem ?? null;
  } catch {
    return null;
  }
}

async function readSlot(slot: Slot): Promise<string | null> {
  const fs = uxpFileSystem();
  if (!fs) return localStorage.getItem(`${FALLBACK_PREFIX}${slot}`);
  try {
    const folder = await fs.getDataFolder();
    const file = await folder.getEntry(SLOT_FILES[slot]);
    return await file.read();
  } catch {
    return null;
  }
}

async function writeSlot(slot: Slot, value: string): Promise<void> {
  const fs = uxpFileSystem();
  if (!fs) {
    localStorage.setItem(`${FALLBACK_PREFIX}${slot}`, value);
    return;
  }
  const folder = await fs.getDataFolder();
  const file = await folder.createFile(SLOT_FILES[slot], { overwrite: true });
  await file.write(value);
}

function parseCache(value: string | null): CachedGenerationResult | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as CachedGenerationResult;
    if (
      parsed?.version !== 1
      || !parsed.result?.image?.base64
      || !parsed.context?.target?.targetBounds
      || !parsed.context?.presetName
    ) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function loadCachedResult(): Promise<CachedGenerationResult | null> {
  const primary = activeSlot();
  const secondary: Slot = primary === "a" ? "b" : "a";
  return parseCache(await readSlot(primary)) ?? parseCache(await readSlot(secondary));
}

export async function saveCachedResult(cache: CachedGenerationResult): Promise<void> {
  const next: Slot = activeSlot() === "a" ? "b" : "a";
  const serialized = JSON.stringify(cache);
  await writeSlot(next, serialized);
  // The pointer changes only after the new slot has been completely written.
  localStorage.setItem(POINTER_KEY, next);
}

export async function markCachedResultImported(imported: boolean): Promise<void> {
  const cache = await loadCachedResult();
  if (!cache) return;
  await saveCachedResult({ ...cache, imported, savedAt: Date.now() });
}

export async function clearCachedResult(): Promise<void> {
  const fs = uxpFileSystem();
  if (!fs) {
    localStorage.removeItem(`${FALLBACK_PREFIX}a`);
    localStorage.removeItem(`${FALLBACK_PREFIX}b`);
  } else {
    const folder = await fs.getDataFolder();
    for (const fileName of Object.values(SLOT_FILES)) {
      try {
        const file = await folder.getEntry(fileName);
        await file.delete();
      } catch {
        // Missing cache slots are already clear.
      }
    }
  }
  localStorage.removeItem(POINTER_KEY);
}
