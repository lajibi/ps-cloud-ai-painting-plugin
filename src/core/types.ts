export type Operation = "lineart" | "flat-color" | "render";
export type ProviderId = "openai" | "gemini" | "aixoras" | "aixoras-banana";
export type ReferenceRole = "style" | "character" | "material" | "palette";
export type SourceMode = "current-layer" | "visible-composite";
export type OutputMode = "preview" | "final";
export type FinalResolution = "2K" | "4K";
export type PromptMode = "preset" | "free";

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface ImageAsset {
  id: string;
  name: string;
  mimeType: "image/png" | "image/jpeg";
  base64: string;
  width?: number;
  height?: number;
  bounds?: Rect;
}

export interface ReferenceImage {
  image: ImageAsset;
  preview?: ImageAsset;
  role: ReferenceRole;
  source?: "photoshop-layer" | "local-file";
}

export interface GenerationRequest {
  operation: Operation;
  prompt: string;
  primaryImage: ImageAsset;
  selectionMask?: ImageAsset;
  references: ReferenceImage[];
  output: {
    mode: OutputMode;
    finalResolution: FinalResolution;
    width: number;
    height: number;
  };
  signal?: AbortSignal;
  onProgress?: (event: GenerationProgress) => void;
  retryLimit?: 0 | 1 | 2;
}

export interface GenerationProgress {
  stage: "uploading" | "waiting" | "retrying";
  retryAttempt?: number;
  retryLimit?: number;
  message?: string;
}

export interface GenerationResult {
  id: string;
  provider: ProviderId;
  model: string;
  image: ImageAsset;
  elapsedMs: number;
  requestId?: string;
}

export interface ProviderConnection {
  baseUrl?: string;
  model?: string;
}

export interface ImageProvider {
  id: ProviderId;
  model: string;
  validateCredential(apiKey: string, signal?: AbortSignal, connection?: ProviderConnection): Promise<void>;
  generate(apiKey: string, request: GenerationRequest, connection?: ProviderConnection): Promise<GenerationResult>;
}

export interface Preset {
  id: string;
  operation: Operation;
  name: string;
  description: string;
  prompt: Record<"openai" | "gemini", string> & Partial<Record<ProviderId, string>>;
  recommendedReferences: ReferenceRole[];
  defaultOutput: OutputMode;
  source?: string;
  custom?: boolean;
}

export interface ImportTarget {
  selectionMask?: ImageAsset;
  targetBounds: Rect;
  documentId: number;
  documentName: string;
  documentWidth: number;
  documentHeight: number;
  sourceLayerId?: number;
  sourceLayerName?: string;
}

export interface CaptureResult extends ImportTarget {
  primaryImage: ImageAsset;
}

export interface DocumentContext {
  documentId: number;
  documentName: string;
  documentWidth: number;
  documentHeight: number;
  activeLayerId?: number;
  activeLayerName?: string;
  hasSelection: boolean;
}

export interface AppSettings {
  provider: ProviderId;
  promptMode: PromptMode;
  sourceMode: SourceMode;
  outputMode: OutputMode;
  finalResolution: FinalResolution;
  autoImport: boolean;
  autoRetry: boolean;
  useSelection: boolean;
  consentedToUpload: boolean;
  aixoras: {
    previewModel: string;
    final2KModel: string;
    final4KModel: string;
  };
  aixorasBanana: {
    previewModel: string;
    final2KModel: string;
    final4KModel: string;
  };
}
