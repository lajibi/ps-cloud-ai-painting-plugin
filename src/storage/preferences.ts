import type { AppSettings, Preset } from "../core/types";
import { validatePreset } from "../core/presets";

const SETTINGS_KEY = "ps-cloud-ai:settings";
const PRESETS_FILE = "custom-presets.json";
const RELAY_MODELS_FILE = "relay-model-catalog.json";

export interface RelayModelCatalog {
  fetchedAt: number;
  modelIds: string[];
}

export const DEFAULT_SETTINGS: AppSettings = {
  provider: "openai",
  promptMode: "preset",
  sourceMode: "current-layer",
  outputMode: "preview",
  finalResolution: "2K",
  autoImport: false,
  autoRetry: true,
  useSelection: true,
  consentedToUpload: false,
  aixoras: {
    previewModel: "gpt-image-2-1k",
    final2KModel: "gpt-image-2-2k",
    final4KModel: "gpt-image-2-2k"
  },
  aixorasBanana: {
    previewModel: "nano-banana-2",
    final2KModel: "nano-banana-2",
    final4KModel: "nano-banana-2"
  }
};

function modelName(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 100) : fallback;
}

export function loadSettings(): AppSettings {
  try {
    const stored = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}");
    return {
      provider: stored.provider === "midjourney"
        ? "gemini"
        : stored.provider === "openai" || stored.provider === "gemini" || stored.provider === "aixoras" || stored.provider === "aixoras-banana"
          ? stored.provider
          : DEFAULT_SETTINGS.provider,
      promptMode: stored.promptMode === "free" || stored.promptMode === "preset"
        ? stored.promptMode
        : DEFAULT_SETTINGS.promptMode,
      sourceMode: stored.sourceMode === "visible-composite" || stored.sourceMode === "current-layer"
        ? stored.sourceMode
        : DEFAULT_SETTINGS.sourceMode,
      outputMode: stored.outputMode === "final" || stored.outputMode === "preview"
        ? stored.outputMode
        : DEFAULT_SETTINGS.outputMode,
      finalResolution: stored.finalResolution === "4K" || stored.finalResolution === "2K"
        ? stored.finalResolution
        : DEFAULT_SETTINGS.finalResolution,
      autoImport: typeof stored.autoImport === "boolean" ? stored.autoImport : DEFAULT_SETTINGS.autoImport,
      autoRetry: typeof stored.autoRetry === "boolean" ? stored.autoRetry : DEFAULT_SETTINGS.autoRetry,
      useSelection: typeof stored.useSelection === "boolean" ? stored.useSelection : DEFAULT_SETTINGS.useSelection,
      consentedToUpload: typeof stored.consentedToUpload === "boolean"
        ? stored.consentedToUpload
        : DEFAULT_SETTINGS.consentedToUpload,
      aixoras: {
        previewModel: modelName(stored.aixoras?.previewModel, DEFAULT_SETTINGS.aixoras.previewModel),
        final2KModel: modelName(stored.aixoras?.final2KModel, DEFAULT_SETTINGS.aixoras.final2KModel),
        final4KModel: modelName(stored.aixoras?.final4KModel, DEFAULT_SETTINGS.aixoras.final4KModel)
      },
      aixorasBanana: {
        previewModel: modelName(stored.aixorasBanana?.previewModel, DEFAULT_SETTINGS.aixorasBanana.previewModel),
        final2KModel: modelName(stored.aixorasBanana?.final2KModel, DEFAULT_SETTINGS.aixorasBanana.final2KModel),
        final4KModel: modelName(stored.aixorasBanana?.final4KModel, DEFAULT_SETTINGS.aixorasBanana.final4KModel)
      }
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

async function dataFile(create = false): Promise<any | null> {
  try {
    const fs = window.require?.("uxp")?.storage?.localFileSystem;
    if (!fs) return null;
    const folder = await fs.getDataFolder();
    try {
      return await folder.getEntry(PRESETS_FILE);
    } catch {
      return create ? folder.createFile(PRESETS_FILE, { overwrite: true }) : null;
    }
  } catch {
    return null;
  }
}

async function relayModelsFile(create = false): Promise<any | null> {
  try {
    const fs = window.require?.("uxp")?.storage?.localFileSystem;
    if (!fs) return null;
    const folder = await fs.getDataFolder();
    try {
      return await folder.getEntry(RELAY_MODELS_FILE);
    } catch {
      return create ? folder.createFile(RELAY_MODELS_FILE, { overwrite: true }) : null;
    }
  } catch {
    return null;
  }
}

export async function loadRelayModelCatalog(): Promise<RelayModelCatalog | null> {
  try {
    const file = await relayModelsFile(false);
    const parsed = JSON.parse(file ? await file.read() : localStorage.getItem("ps-cloud-ai:relay-model-catalog") ?? "null");
    if (!parsed || !Array.isArray(parsed.modelIds)) return null;
    return {
      fetchedAt: typeof parsed.fetchedAt === "number" ? parsed.fetchedAt : 0,
      modelIds: parsed.modelIds.filter((id: unknown): id is string => typeof id === "string")
    };
  } catch {
    return null;
  }
}

export async function saveRelayModelCatalog(modelIds: string[]): Promise<void> {
  const catalog: RelayModelCatalog = { fetchedAt: Date.now(), modelIds: [...new Set(modelIds)].sort() };
  const file = await relayModelsFile(true);
  if (file) await file.write(JSON.stringify(catalog, null, 2));
  else localStorage.setItem("ps-cloud-ai:relay-model-catalog", JSON.stringify(catalog));
}

export async function loadCustomPresets(): Promise<Preset[]> {
  const file = await dataFile(false);
  if (file) {
    try {
      const parsed = JSON.parse(await file.read());
      return Array.isArray(parsed)
        ? parsed.filter((preset): preset is Preset => Boolean(preset?.custom) && validatePreset(preset).length === 0)
        : [];
    } catch {
      return [];
    }
  }
  try {
    const parsed = JSON.parse(localStorage.getItem("ps-cloud-ai:custom-presets") ?? "[]");
    return Array.isArray(parsed)
      ? parsed.filter((preset): preset is Preset => Boolean(preset?.custom) && validatePreset(preset).length === 0)
      : [];
  } catch {
    return [];
  }
}

export async function saveCustomPresets(presets: Preset[]): Promise<void> {
  const file = await dataFile(true);
  if (file) await file.write(JSON.stringify(presets, null, 2));
  else localStorage.setItem("ps-cloud-ai:custom-presets", JSON.stringify(presets));
}
