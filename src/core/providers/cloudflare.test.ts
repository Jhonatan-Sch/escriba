import { describe, expect, it, vi } from "vitest";
import { AuthError, FatalProviderError, RateLimitError, TransientError } from "../errors";
import { createCloudflareProvider, secondsUntilNextUtcMidnight } from "./cloudflare";

const audio = new Blob([new Uint8Array([1, 2, 3])], { type: "audio/wav" });
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });

const make = (fetchFn: unknown, now?: () => number) =>
  createCloudflareProvider({
    accountId: "acc1",
    apiToken: "tok",
    fetchFn: fetchFn as typeof fetch,
    now,
  });

describe("createCloudflareProvider", () => {
  it("expone id y capacidades (acepta trozos de 600 s)", () => {
    const p = make(vi.fn());
    expect(p.id).toBe("cloudflare");
    expect(p.capabilities.timestamps).toBe(true);
    expect(p.capabilities.maxBytes).toBeGreaterThan(19_200_044);
  });

  it("envía el audio en base64 y mapea los segmentos", async () => {
    const f = vi.fn(async () =>
      json({
        success: true,
        result: {
          text: "hola mundo",
          segments: [
            { start: 0, end: 1.5, text: " hola", words: [] },
            { start: 1.5, end: 3, text: " mundo" },
          ],
          transcription_info: { language: "es" },
        },
      }),
    );
    const r = await make(f).transcribe(audio, { language: "es" });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      "https://api.cloudflare.com/client/v4/accounts/acc1/ai/run/@cf/openai/whisper-large-v3-turbo",
    );
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tok");
    expect(JSON.parse(init.body as string)).toEqual({
      audio: "AQID",
      task: "transcribe",
      language: "es",
    });
    expect(r).toEqual({
      segments: [
        { start: 0, end: 1.5, text: " hola" },
        { start: 1.5, end: 3, text: " mundo" },
      ],
      language: "es",
      provider: "cloudflare",
    });
  });

  it("omite language si no viene", async () => {
    const f = vi.fn(async () => json({ success: true, result: { segments: [] } }));
    await make(f).transcribe(audio, {});
    const init = (f.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(JSON.parse(init.body as string)).not.toHaveProperty("language");
  });

  it("cuota diaria agotada -> RateLimitError hasta las 00:00 UTC", async () => {
    const f = vi.fn(async () =>
      json(
        {
          success: false,
          errors: [{ code: 3036, message: "daily free allocation of 10,000 neurons used" }],
        },
        429,
      ),
    );
    const now = () => Date.UTC(2026, 11, 7, 22, 30, 0);
    const err = await make(f, now)
      .transcribe(audio, {})
      .catch((e) => e);
    expect(err).toBeInstanceOf(RateLimitError);
    expect(err.retryAfterSec).toBe(90 * 60);
  });

  it("429 sin código de cuota usa retry-after", async () => {
    const f = vi.fn(async () => json({ success: false, errors: [] }, 429, { "retry-after": "5" }));
    const err = await make(f)
      .transcribe(audio, {})
      .catch((e) => e);
    expect(err).toBeInstanceOf(RateLimitError);
    expect(err.retryAfterSec).toBe(5);
  });

  it("401/403 -> AuthError", async () => {
    for (const status of [401, 403]) {
      const f = vi.fn(async () =>
        json(
          { success: false, errors: [{ code: 10000, message: "Authentication error" }] },
          status,
        ),
      );
      await expect(make(f).transcribe(audio, {})).rejects.toBeInstanceOf(AuthError);
    }
  });

  it("5xx y fallo de red -> TransientError", async () => {
    await expect(
      make(vi.fn(async () => json({}, 503))).transcribe(audio, {}),
    ).rejects.toBeInstanceOf(TransientError);
    const fn = vi.fn(async () => {
      throw new TypeError("network down");
    });
    await expect(make(fn).transcribe(audio, {})).rejects.toBeInstanceOf(TransientError);
  });

  it("otro 4xx -> FatalProviderError", async () => {
    const f = vi.fn(async () =>
      json({ success: false, errors: [{ code: 1, message: "too big" }] }, 413),
    );
    const err = await make(f)
      .transcribe(audio, {})
      .catch((e) => e);
    expect(err).toBeInstanceOf(FatalProviderError);
    expect(err.message).toBe("too big");
  });
});

describe("secondsUntilNextUtcMidnight", () => {
  it("calcula hasta la próxima medianoche UTC, también a fin de mes", () => {
    expect(secondsUntilNextUtcMidnight(Date.UTC(2026, 11, 31, 23, 59, 0))).toBe(60);
    expect(secondsUntilNextUtcMidnight(Date.UTC(2026, 0, 1, 0, 0, 0))).toBe(86400);
  });
});
