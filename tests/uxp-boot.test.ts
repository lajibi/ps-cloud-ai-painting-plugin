// @ts-nocheck
import fs from "node:fs";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

describe("UXP startup compatibility layer", () => {
  it("renders startup failures as text instead of HTML", () => {
    const source = fs.readFileSync(new URL("../public/boot.js", import.meta.url), "utf8");
    expect(source).not.toContain("innerHTML");
    expect(source).toContain("document.createTextNode");
    expect(source).toContain("title.textContent");
  });

  it("provides UTF-8 and latin1 encoding when UXP lacks TextEncoder/TextDecoder", () => {
    const source = fs.readFileSync(new URL("../public/boot.js", import.meta.url), "utf8");
    const sandbox: Record<string, any> = {
      Uint8Array,
      ArrayBuffer,
      String,
      Math,
      document: { getElementById: () => null },
      addEventListener: () => undefined
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;

    vm.runInNewContext(source, sandbox);

    const encoded = new sandbox.TextEncoder().encode("A中😀");
    expect(Array.from(encoded)).toEqual([65, 228, 184, 173, 240, 159, 152, 128]);
    expect(new sandbox.TextDecoder().decode(encoded)).toBe("A中😀");
    expect(new sandbox.TextDecoder("latin1").decode(new Uint8Array([65, 233]))).toBe("Aé");
  });
});
