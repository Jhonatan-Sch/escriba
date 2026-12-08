import { describe, expect, it } from "vitest";
import { enabledCloud, type CloudCredentials } from "./cloud";

const empty: CloudCredentials = {
  apiKey: "",
  cloudflareAccountId: "",
  cloudflareToken: "",
  geminiApiKey: "",
  geminiConsent: false,
};

describe("enabledCloud", () => {
  it("sin credenciales no hay servicios", () => {
    expect(enabledCloud(empty, true)).toEqual({
      groq: false,
      cloudflare: false,
      gemini: false,
      any: false,
    });
  });

  it("Cloudflare necesita cuenta, token y fetch sin CORS", () => {
    const c = { ...empty, cloudflareAccountId: "a", cloudflareToken: "t" };
    expect(enabledCloud(c, true).cloudflare).toBe(true);
    expect(enabledCloud(c, false).cloudflare).toBe(false);
    expect(enabledCloud({ ...c, cloudflareToken: " " }, true).cloudflare).toBe(false);
  });

  it("Gemini necesita clave y consentimiento", () => {
    const c = { ...empty, geminiApiKey: "k" };
    expect(enabledCloud(c, true).gemini).toBe(false);
    expect(enabledCloud({ ...c, geminiConsent: true }, true).gemini).toBe(true);
    expect(enabledCloud({ ...empty, geminiConsent: true }, true).gemini).toBe(false);
  });

  it("any refleja cualquier servicio disponible", () => {
    expect(enabledCloud({ ...empty, apiKey: "g" }, false).any).toBe(true);
  });
});
