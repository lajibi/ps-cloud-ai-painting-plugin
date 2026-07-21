import type { ImageProvider, ProviderId } from "../core/types";
import { GeminiProvider } from "./gemini";
import { OpenAIProvider } from "./openai";
import { AixorasProvider } from "./aixoras";

const providers: Record<ProviderId, ImageProvider> = {
  openai: new OpenAIProvider(),
  gemini: new GeminiProvider(),
  aixoras: new AixorasProvider("aixoras"),
  "aixoras-banana": new AixorasProvider("aixoras-banana")
};

export function getProvider(id: ProviderId): ImageProvider {
  return providers[id];
}
