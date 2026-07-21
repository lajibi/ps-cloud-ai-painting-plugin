import { afterEach, describe, expect, it, vi } from "vitest";
import { OpenAIProvider } from "../src/providers/openai";
import { GeminiProvider } from "../src/providers/gemini";
import { AixorasProvider } from "../src/providers/aixoras";
import type { GenerationRequest, ImageAsset } from "../src/core/types";

const image: ImageAsset = {
  id: "input",
  name: "input.png",
  mimeType: "image/png",
  base64: "iVBORw0KGgo="
};

const request: GenerationRequest = {
  operation: "lineart",
  prompt: "clean line art",
  primaryImage: image,
  references: [{ image: { ...image, id: "ref", name: "ref.png" }, role: "style" }],
  output: { mode: "preview", finalResolution: "2K", width: 1024, height: 1024 }
};

afterEach(() => vi.unstubAllGlobals());

describe("Aixoras relay provider", () => {
  const connection = { baseUrl: "https://api.aixoras.com", model: "gpt-image-2-1k" };

  it("validates a relay token without a billable image request", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(new AixorasProvider().validateCredential("relay-key", undefined, connection)).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.aixoras.com/v1/models");
    expect(fetchMock.mock.calls[0][1]).not.toHaveProperty("signal");
  });

  it("rejects an unavailable configured model and surfaces image-model candidates", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      data: [{ id: "gpt-image-2-1k" }, { id: "account-banana-image" }]
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(new AixorasProvider("aixoras-banana").validateCredential(
      "relay-key",
      undefined,
      { baseUrl: "https://api.aixoras.com", model: "nano-banana-2" }
    )).rejects.toMatchObject({ code: "model_unavailable", message: expect.stringContaining("account-banana-image") });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("posts the documented single-image edit shape and parses Base64", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      id: "relay-result",
      data: [{ b64_json: "relay-image", mime_type: "image/png" }]
    }), { status: 200, headers: { "x-request-id": "relay-request" } }));
    vi.stubGlobal("fetch", fetchMock);

    const relayRequest = { ...request, references: [] };
    const result = await new AixorasProvider().generate("relay-key", relayRequest, connection);
    const [url, init] = fetchMock.mock.calls[0];
    const form = init.body as FormData;
    expect(url).toBe("https://api.aixoras.com/v1/images/edits");
    expect(form.get("model")).toBe("gpt-image-2-1k");
    expect(form.getAll("image")).toHaveLength(1);
    expect(form.getAll("image[]")).toHaveLength(0);
    expect(form.get("response_format")).toBe("b64_json");
    expect(form.has("mask")).toBe(false);
    expect(result).toMatchObject({ id: "relay-result", provider: "aixoras", model: "gpt-image-2-1k" });
    expect(result.requestId).toBe("relay-request");
  });

  it("uses the same reviewed edit endpoint for the separately configured Banana relay", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      id: "banana-relay-result",
      data: [{ b64_json: "banana-image", mime_type: "image/jpeg" }]
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const bananaConnection = { baseUrl: "https://api.aixoras.com", model: "account-banana-model" };
    const result = await new AixorasProvider("aixoras-banana").generate(
      "relay-key",
      { ...request, references: [] },
      bananaConnection
    );
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.aixoras.com/v1/images/edits");
    expect((init.body as FormData).get("model")).toBe("account-banana-model");
    expect((init.body as FormData).get("size")).toBe("1K");
    expect(result).toMatchObject({ provider: "aixoras-banana", model: "account-banana-model" });
    expect(result.image.name).toBe("banana-relay.jpg");
  });

  it("rejects references instead of silently dropping them", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(new AixorasProvider().generate("relay-key", request, connection))
      .rejects.toMatchObject({ code: "unsupported_references" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects an unapproved relay origin before any network request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(new AixorasProvider().generate("relay-key", { ...request, references: [] }, {
      baseUrl: "https://example.invalid",
      model: "gpt-image-2-1k"
    })).rejects.toMatchObject({ code: "unsafe_base_url" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("downloads a URL-only result when it stays on the whitelisted relay origin", async () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        id: "relay-url-result",
        data: [{ url: "https://api.aixoras.com/v1/files/generated.png" }]
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(pngBytes, { status: 200, headers: { "content-type": "image/png" } }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await new AixorasProvider().generate("relay-key", { ...request, references: [] }, connection);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe("https://api.aixoras.com/v1/files/generated.png");
    expect(fetchMock.mock.calls[1][1].headers).toMatchObject({ Authorization: "Bearer relay-key" });
    expect(result.image).toMatchObject({ base64: "iVBORw==", mimeType: "image/png" });
  });

  it("does not fetch an arbitrary URL-only response", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      data: [{ url: "https://unknown.invalid/image.png" }]
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(new AixorasProvider().generate("relay-key", { ...request, references: [] }, connection))
      .rejects.toMatchObject({ code: "url_only_response" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("rejects an oversized relay download before reading it into memory", async () => {
    const readBody = vi.fn();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: [{ url: "https://api.aixoras.com/v1/files/oversized.png" }]
      }), { status: 200 }))
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        url: "https://api.aixoras.com/v1/files/oversized.png",
        headers: new Headers({ "content-length": String(65 * 1024 * 1024) }),
        arrayBuffer: readBody
      });
    vi.stubGlobal("fetch", fetchMock);

    await expect(new AixorasProvider().generate("relay-key", { ...request, references: [] }, connection))
      .rejects.toMatchObject({ code: "invalid_download" });
    expect(readBody).not.toHaveBeenCalled();
  });

  it("rejects a same-origin download that is not actually PNG or JPEG", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: [{ url: "https://api.aixoras.com/v1/files/not-an-image.png" }]
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(new TextEncoder().encode("<html>error</html>"), {
        status: 200,
        headers: { "content-type": "text/html" }
      }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(new AixorasProvider().generate("relay-key", { ...request, references: [] }, connection))
      .rejects.toMatchObject({ code: "invalid_download" });
  });
});

describe("OpenAI provider", () => {
  it("omits an undefined signal while validating in UXP", async () => {
    const fetchMock = vi.fn().mockImplementation((_url, init) => {
      if (Object.prototype.hasOwnProperty.call(init, "signal") && init.signal === undefined) {
        throw new TypeError("Cannot read properties of undefined (reading 'addEventListener')");
      }
      return Promise.resolve(new Response("{}", { status: 200 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(new OpenAIProvider().validateCredential("key")).resolves.toBeUndefined();
    expect(fetchMock.mock.calls[0][1]).not.toHaveProperty("signal");
  });

  it("posts multipart image edits using gpt-image-2", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [{ b64_json: "result" }] }), {
      status: 200,
      headers: { "Content-Type": "application/json", "x-request-id": "req-1" }
    }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await new OpenAIProvider().generate("key", request);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain("/images/edits");
    expect(init.body).toBeInstanceOf(FormData);
    expect((init.body as FormData).get("model")).toBe("gpt-image-2");
    expect((init.body as FormData).getAll("image[]")).toHaveLength(2);
    expect(result.requestId).toBe("req-1");
  });

  it("surfaces a moderation code without retrying", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { message: "blocked", code: "moderation_blocked" } }), {
      status: 400,
      headers: { "Content-Type": "application/json" }
    }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(new OpenAIProvider().generate("key", request)).rejects.toMatchObject({ code: "moderation_blocked" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries rate limits twice before returning an image", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "busy" } }), { status: 429 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "busy" } }), { status: 429 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ b64_json: "result" }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(new OpenAIProvider().generate("key", request)).resolves.toMatchObject({ provider: "openai" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  }, 5_000);

  it("does not retry when automatic retry is disabled", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { message: "busy" } }), { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(new OpenAIProvider().generate("key", { ...request, retryLimit: 0 })).rejects.toMatchObject({ status: 429 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("Gemini provider", () => {
  it("omits an undefined signal while validating in UXP", async () => {
    const fetchMock = vi.fn().mockImplementation((_url, init) => {
      if (Object.prototype.hasOwnProperty.call(init, "signal") && init.signal === undefined) {
        throw new TypeError("Cannot read properties of undefined (reading 'addEventListener')");
      }
      return Promise.resolve(new Response("{}", { status: 200 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(new GeminiProvider().validateCredential("key")).resolves.toBeUndefined();
    expect(fetchMock.mock.calls[0][1]).not.toHaveProperty("signal");
  });

  it("posts Interactions API inputs and parses output_image", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      id: "interaction-1",
      output_image: { data: "result", mime_type: "image/png" }
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await new GeminiProvider().generate("key", request);
    const [url, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init.body);
    expect(url).toContain("/interactions");
    expect(body.model).toBe("gemini-3.1-flash-image");
    expect(body.input.filter((item: any) => item.type === "image")).toHaveLength(2);
    expect(body.response_format.image_size).toBe("1K");
    expect(body.response_format.mime_type).toBe("image/jpeg");
    expect(result.id).toBe("interaction-1");
  });

  it("parses image content from the current Interactions REST steps shape", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      id: "interaction-steps",
      status: "completed",
      steps: [
        { type: "thought", signature: "hidden" },
        {
          type: "model_output",
          content: [{ type: "image", data: "jpeg-result", mime_type: "image/jpeg" }]
        }
      ]
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(new GeminiProvider().generate("key", request)).resolves.toMatchObject({
      id: "interaction-steps",
      image: { base64: "jpeg-result", mimeType: "image/jpeg", name: "nano-banana-2.jpg" }
    });
  });

  it("retries transient Gemini server failures", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "down" } }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        id: "interaction-2",
        output_image: { data: "result", mime_type: "image/png" }
      }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(new GeminiProvider().generate("key", request)).resolves.toMatchObject({ id: "interaction-2" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  }, 5_000);

  it("reports automatic retry progress", async () => {
    const onProgress = vi.fn();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "down" } }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        id: "interaction-progress",
        output_image: { data: "result", mime_type: "image/jpeg" }
      }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await new GeminiProvider().generate("key", { ...request, retryLimit: 1, onProgress });
    expect(onProgress).toHaveBeenCalledWith(expect.objectContaining({
      stage: "retrying",
      retryAttempt: 1,
      retryLimit: 1
    }));
  }, 3_000);

  it("maps a safety-blocked response to an actionable error without retrying", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      id: "interaction-blocked",
      status: "blocked",
      safety_ratings: [{ blocked: true }]
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(new GeminiProvider().generate("key", request)).rejects.toMatchObject({ code: "safety_blocked" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("rejects a successful response that contains no image", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      id: "interaction-empty",
      output: [{ type: "text", text: "no image" }]
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(new GeminiProvider().generate("key", request)).rejects.toMatchObject({ code: "empty_image" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
