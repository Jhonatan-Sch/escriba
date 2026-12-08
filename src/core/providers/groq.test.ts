import { describe, expect, it, vi } from "vitest";
import { AuthError, FatalProviderError, RateLimitError, TransientError } from "../errors";
import { createGroqProvider } from "./groq";

const audio = new Blob(["x"], { type: "audio/wav" });
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });

const make = (fetchFn: typeof fetch) => createGroqProvider({ apiKey: "k", fetchFn });

describe("createGroqProvider", () => {
  it("expone id y capacidades", () => {
    const p = make(vi.fn() as unknown as typeof fetch);
    expect(p.id).toBe("groq");
    expect(p.capabilities).toEqual({ timestamps: true, maxBytes: 25 * 1024 * 1024 });
  });

  it("pausar corta la petición en curso (no la trata como fallo de red)", async () => {
    // fetch simulado que, como el real, rechaza con AbortError al abortar la señal.
    const fetchFn = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        }),
    );
    const controller = new AbortController();
    const pending = make(fetchFn as unknown as typeof fetch).transcribe(audio, {
      signal: controller.signal,
    });
    controller.abort();
    const err = await pending.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DOMException);
    expect(err).not.toBeInstanceOf(TransientError);
  });

  it("envía la petición correcta y mapea la respuesta", async () => {
    const fetchFn = vi.fn(async () =>
      json({
        text: "hola",
        language: "spanish",
        segments: [{ start: 0, end: 1, text: " hola", id: 0 }],
      }),
    );
    const r = await make(fetchFn as unknown as typeof fetch).transcribe(audio, { language: "es" });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.groq.com/openai/v1/audio/transcriptions");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer k");
    const form = init.body as FormData;
    expect((form.get("file") as File).name).toBe("chunk.wav");
    expect(form.get("model")).toBe("whisper-large-v3-turbo");
    expect(form.get("response_format")).toBe("verbose_json");
    expect(form.get("timestamp_granularities[]")).toBe("segment");
    expect(form.get("language")).toBe("es");
    expect(form.get("temperature")).toBe("0");
    expect(r).toEqual({
      segments: [{ start: 0, end: 1, text: " hola" }],
      language: "spanish",
      provider: "groq",
    });
  });

  it("omite language si no viene", async () => {
    const fetchFn = vi.fn(async () => json({ segments: [] }));
    await make(fetchFn as unknown as typeof fetch).transcribe(audio, {});
    const init = (fetchFn.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect((init.body as FormData).has("language")).toBe(false);
  });

  it("429 -> RateLimitError con retry-after decimal", async () => {
    const f = vi.fn(async () =>
      json({ error: { message: "slow" } }, 429, { "retry-after": "7.5" }),
    );
    const err = await make(f as unknown as typeof fetch)
      .transcribe(audio, {})
      .catch((e) => e);
    expect(err).toBeInstanceOf(RateLimitError);
    expect(err.retryAfterSec).toBe(7.5);
  });

  it("429 sin retry-after -> retryAfterSec indefinido", async () => {
    const f = vi.fn(async () => json({}, 429));
    const err = await make(f as unknown as typeof fetch)
      .transcribe(audio, {})
      .catch((e) => e);
    expect(err).toBeInstanceOf(RateLimitError);
    expect(err.retryAfterSec).toBeUndefined();
  });

  it("401/403 -> AuthError", async () => {
    for (const status of [401, 403]) {
      const f = vi.fn(async () => json({ error: { message: "bad key" } }, status));
      await expect(make(f as unknown as typeof fetch).transcribe(audio, {})).rejects.toBeInstanceOf(
        AuthError,
      );
    }
  });

  it("5xx y fallo de red -> TransientError", async () => {
    const f5 = vi.fn(async () => json({}, 503));
    await expect(make(f5 as unknown as typeof fetch).transcribe(audio, {})).rejects.toBeInstanceOf(
      TransientError,
    );
    const fn = vi.fn(async () => {
      throw new TypeError("network down");
    });
    await expect(make(fn as unknown as typeof fetch).transcribe(audio, {})).rejects.toBeInstanceOf(
      TransientError,
    );
  });

  it("otro 4xx -> FatalProviderError con el mensaje del API", async () => {
    const f = vi.fn(async () => json({ error: { message: "file too large" } }, 413));
    const err = await make(f as unknown as typeof fetch)
      .transcribe(audio, {})
      .catch((e) => e);
    expect(err).toBeInstanceOf(FatalProviderError);
    expect(err.message).toBe("file too large");
  });
});
