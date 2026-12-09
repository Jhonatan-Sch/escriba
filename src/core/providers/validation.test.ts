import { describe, expect, it, vi } from "vitest";
import { validateCloudflare } from "./cloudflare";
import { validateGemini } from "./gemini";
import { validateGroqKey } from "./groq";

const reply = (status: number, body = "{}") =>
  vi.fn(async () => new Response(body, { status })) as unknown as typeof fetch;
const offline = vi.fn(async () => {
  throw new TypeError("Failed to fetch");
}) as unknown as typeof fetch;

type Case = [string, (f: typeof fetch) => ReturnType<typeof validateGroqKey>];
const cases: Case[] = [
  ["groq", (f) => validateGroqKey(" gsk_x ", f)],
  ["gemini", (f) => validateGemini("AIza", f)],
  ["cloudflare", (f) => validateCloudflare("abc", "tok", f)],
];

describe.each(cases)("validación de %s", (_name, run) => {
  it("ok con 200", async () => {
    expect(await run(reply(200))).toEqual({ ok: true });
  });
  it("401 y 403 son código inválido", async () => {
    for (const s of [401, 403]) {
      expect(await run(reply(s))).toMatchObject({ ok: false, reason: "invalid" });
    }
  });
  it("error de red", async () => {
    expect(await run(offline)).toMatchObject({ ok: false, reason: "network" });
  });
  it("429 es límite", async () => {
    expect(await run(reply(429))).toMatchObject({ ok: false, reason: "rate-limit" });
  });
  it("500 es desconocido", async () => {
    expect(await run(reply(500))).toMatchObject({ ok: false, reason: "unknown" });
  });
});

describe("peticiones", () => {
  it("groq: GET /models con Bearer recortado", async () => {
    const f = reply(200);
    await validateGroqKey(" gsk_x \n", f);
    const [url, init] = (f as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://api.groq.com/openai/v1/models");
    expect(init.method).toBe("GET");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer gsk_x");
  });
  it("gemini: cabecera x-goog-api-key y 400 de clave inválida", async () => {
    const f = reply(400, '{"error":{"status":"INVALID_ARGUMENT","message":"API key not valid"}}');
    expect(await validateGemini("AIzaX", f)).toMatchObject({ ok: false, reason: "invalid" });
    const [url, init] = (f as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("AIzaX");
  });
  it("gemini: otro 400 no es clave inválida", async () => {
    expect(
      await validateGemini("k", reply(400, '{"error":{"message":"otra cosa"}}')),
    ).toMatchObject({ reason: "unknown" });
  });
  it("cloudflare: endpoint de búsqueda de modelos; 404 = cuenta incorrecta", async () => {
    const f = reply(404);
    expect(await validateCloudflare(" a1b ", "tok", f)).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    const [url] = (f as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string];
    expect(url).toBe(
      "https://api.cloudflare.com/client/v4/accounts/a1b/ai/models/search?per_page=1",
    );
  });
});
