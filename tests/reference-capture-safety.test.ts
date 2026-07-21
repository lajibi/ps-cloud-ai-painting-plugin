// @ts-nocheck
import fs from "node:fs";
import { describe, expect, it } from "vitest";

describe("Photoshop reference capture safety", () => {
  it("clips layer bounds, caps native pixel reads and always disposes the buffer", () => {
    const bridge = fs.readFileSync(new URL("../src/photoshop/bridge.ts", import.meta.url), "utf8");
    const start = bridge.indexOf("export async function captureCurrentLayerAsReference");
    const end = bridge.indexOf("export async function pickReferenceFile", start);
    const capture = bridge.slice(start, end);

    expect(capture).toContain("intersectBounds(layerBounds, fullDocumentBounds(doc))");
    expect(capture).toContain("maxEdge > 2_048");
    expect(capture).toContain("targetSize");
    expect(capture).toContain("applyAlpha: true");
    expect(capture).toContain("imaging.encodeImageData");
    expect(capture).toContain("result?.imageData?.dispose()");
    expect(capture).not.toContain('captureSource("current-layer"');
  });

  it("never assigns original PNG provider assets directly to UXP image elements", () => {
    const app = fs.readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    expect(app).toContain("dataUrl(resultPreview)");
    expect(app).toContain("dataUrl(item.preview)");
    expect(app).toContain("dataUrl(selectedReference.preview)");
    expect(app).not.toContain("dataUrl(result.image)");
    expect(app).not.toContain("dataUrl(item.image)");
    expect(app).not.toContain("dataUrl(selectedReference.image)");
  });
});
