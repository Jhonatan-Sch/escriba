import { describe, expect, it, vi } from "vitest";
import { AuthError, FatalProviderError, RateLimitError, TransientError } from "../errors";
import { createGeminiProvider } from "./gemini";

/** WAV falso de `sec` segundos (PCM 16 kHz mono 16-bit: 32000 B/s + 44 de cabecera). */
const wav = (sec: number, extra = 0) => new Blob([new Uint8Array(sec * 32000 + 44 + extra)]);
const small = wav(2);
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });
const reply = (text: string) => json({ candidates: [{ content: { parts: [{ text }] } }] });

const make = (fetchFn: unknown, extra = {}) =>
  createGeminiProvider({
    apiKey: "key",
    fetchFn: fetchFn as typeof fetch,
    sleep: async () => {},
    ...extra,
  });

describe("createGeminiProvider", () => {
  it("expone id y capacidades (sin timestamps)", () => {
    const p = make(vi.fn());
    expect(p.id).toBe("gemini");
    expect(p.capabilities.timestamps).toBe(false);
    expect(p.capabilities.maxBytes).toBeGreaterThan(19_200_044);
  });

  it("audio pequeño: en línea, un único segmento que abarca el trozo", async () => {
    const f = vi.fn(async () => reply(" Hola a todos. "));
    const r = await make(f).transcribe(small, { language: "es" });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent",
    );
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("key");
    const body = JSON.parse(init.body as string);
    const parts = body.contents[0].parts;
    expect(parts[0].text).toContain("verbatim");
    expect(parts[0].text).toContain('"es"');
    expect(parts[1].inline_data.mime_type).toBe("audio/wav");
    expect(typeof parts[1].inline_data.data).toBe("string");
    expect(r).toEqual({
      segments: [{ start: 0, end: 2, text: "Hola a todos.", paragraphStart: true }],
      language: "es",
      provider: "gemini",
      timestamps: false,
    });
  });

  it("idioma elegido: texto plano, prompt de párrafos y sin esquema JSON", async () => {
    const f = vi.fn(async () => reply("Uno.\n\nDos."));
    await make(f).transcribe(small, { language: "es" });
    const body = JSON.parse(
      (f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string,
    );
    expect(body.generationConfig.responseMimeType).toBeUndefined();
    expect(body.contents[0].parts[0].text).toContain("blank line");
  });

  it("idioma automático: pide JSON, separa idioma y reparte párrafos por longitud", async () => {
    const f = vi.fn(async () =>
      reply(JSON.stringify({ language: "FR", text: "Bonjour.\n\nÇa va bien aujourd'hui." })),
    );
    const r = await make(f).transcribe(wav(10), {});
    const body = JSON.parse(
      (f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string,
    );
    expect(body.generationConfig.responseMimeType).toBe("application/json");
    expect(body.generationConfig.responseSchema.required).toEqual(["language", "text"]);
    expect(r.language).toBe("fr");
    expect(r.segments.map((s) => s.text)).toEqual(["Bonjour.", "Ça va bien aujourd'hui."]);
    expect(r.segments.every((s) => s.paragraphStart)).toBe(true);
    expect(r.segments[0].start).toBe(0);
    expect(r.segments[0].end).toBeCloseTo(r.segments[1].start);
    expect(r.segments[1].end).toBeCloseTo(10);
  });

  it("idioma automático: si la respuesta no es JSON válido, cae a texto plano sin idioma", async () => {
    const f = vi.fn(async () => reply("Hola.\n\nAdiós."));
    const r = await make(f).transcribe(small, {});
    expect(r.language).toBeUndefined();
    expect(r.segments.map((s) => s.text)).toEqual(["Hola.", "Adiós."]);
  });

  it("sin voz: sin segmentos", async () => {
    const f = vi.fn(async () => json({ candidates: [{ content: { parts: [] } }] }));
    const r = await make(f).transcribe(small, {});
    expect(r.segments).toEqual([]);
  });

  it("trozo grande: sube con la Files API, referencia por file_uri y borra el archivo", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const f = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url.endsWith("/upload/v1beta/files")) {
        return new Response("{}", { headers: { "x-goog-upload-url": "https://up.example/s1" } });
      }
      if (url === "https://up.example/s1") {
        return json({ file: { name: "files/abc", uri: "https://g/files/abc", state: "ACTIVE" } });
      }
      if (url.includes(":generateContent")) return reply("texto largo");
      return new Response("{}"); // DELETE
    });
    const big = wav(600);
    expect(big.size).toBeGreaterThan(19_000_000);
    const r = await make(f).transcribe(big, {});
    expect(r.segments).toEqual([{ start: 0, end: 600, text: "texto largo", paragraphStart: true }]);

    const start = calls[0];
    const h = start.init.headers as Record<string, string>;
    expect(h["X-Goog-Upload-Command"]).toBe("start");
    expect(h["X-Goog-Upload-Header-Content-Length"]).toBe(String(big.size));
    const fin = calls[1].init.headers as Record<string, string>;
    expect(fin["X-Goog-Upload-Command"]).toBe("upload, finalize");
    const gen = JSON.parse(calls[2].init.body as string);
    expect(gen.contents[0].parts[1].file_data).toEqual({
      mime_type: "audio/wav",
      file_uri: "https://g/files/abc",
    });
    expect(calls[3].url).toBe("https://generativelanguage.googleapis.com/v1beta/files/abc");
    expect(calls[3].init.method).toBe("DELETE");
  });

  it("Files API: espera a que el archivo deje de estar en proceso", async () => {
    let polls = 0;
    const f = vi.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith("/upload/v1beta/files")) {
        return new Response("{}", { headers: { "x-goog-upload-url": "https://up.example/s1" } });
      }
      if (url === "https://up.example/s1") {
        return json({ file: { name: "files/abc", uri: "u", state: "PROCESSING" } });
      }
      if (url.endsWith("/v1beta/files/abc") && init.method !== "DELETE") {
        polls++;
        return json({ name: "files/abc", uri: "u", state: polls < 2 ? "PROCESSING" : "ACTIVE" });
      }
      if (url.includes(":generateContent")) return reply("ok");
      return new Response("{}");
    });
    const r = await make(f).transcribe(wav(600), {});
    expect(polls).toBe(2);
    expect(r.segments[0].text).toBe("ok");
  });

  it("429 -> RateLimitError con retryDelay", async () => {
    const f = vi.fn(async () =>
      json(
        {
          error: {
            code: 429,
            status: "RESOURCE_EXHAUSTED",
            message: "quota",
            details: [
              { "@type": "type.googleapis.com/google.rpc.Help" },
              { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "34s" },
            ],
          },
        },
        429,
      ),
    );
    const err = await make(f)
      .transcribe(small, {})
      .catch((e) => e);
    expect(err).toBeInstanceOf(RateLimitError);
    expect(err.retryAfterSec).toBe(34);
  });

  it("429 sin retryDelay -> retryAfterSec indefinido", async () => {
    const f = vi.fn(async () => json({ error: { status: "RESOURCE_EXHAUSTED" } }, 429));
    const err = await make(f)
      .transcribe(small, {})
      .catch((e) => e);
    expect(err).toBeInstanceOf(RateLimitError);
    expect(err.retryAfterSec).toBeUndefined();
  });

  it("clave inválida (400, 401, 403) -> AuthError", async () => {
    const bad = json(
      { error: { code: 400, status: "INVALID_ARGUMENT", message: "API key not valid." } },
      400,
    );
    await expect(make(vi.fn(async () => bad)).transcribe(small, {})).rejects.toBeInstanceOf(
      AuthError,
    );
    for (const status of [401, 403]) {
      const f = vi.fn(async () => json({ error: { message: "denied" } }, status));
      await expect(make(f).transcribe(small, {})).rejects.toBeInstanceOf(AuthError);
    }
  });

  it("otro 400 -> FatalProviderError", async () => {
    const f = vi.fn(async () => json({ error: { message: "bad request" } }, 400));
    await expect(make(f).transcribe(small, {})).rejects.toBeInstanceOf(FatalProviderError);
  });

  it("5xx y fallo de red -> TransientError", async () => {
    const f5 = vi.fn(async () => json({ error: { status: "UNAVAILABLE" } }, 503));
    await expect(make(f5).transcribe(small, {})).rejects.toBeInstanceOf(TransientError);
    const fn = vi.fn(async () => {
      throw new TypeError("network down");
    });
    await expect(make(fn).transcribe(small, {})).rejects.toBeInstanceOf(TransientError);
  });

  it("petición bloqueada sin texto -> FatalProviderError", async () => {
    const f = vi.fn(async () => json({ promptFeedback: { blockReason: "OTHER" } }));
    await expect(make(f).transcribe(small, {})).rejects.toBeInstanceOf(FatalProviderError);
  });
});
