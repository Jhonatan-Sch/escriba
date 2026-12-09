import { describe, expect, it } from "vitest";
import { cleanKey, matchesKeyFormat, maskKey } from "./keyFormats";

const groq = `gsk_${"aB3".repeat(17)}x`; // 4 + 52
const gemini = `AIza${"aB_-".repeat(8)}abc`; // 39

describe("matchesKeyFormat", () => {
  it("reconoce Groq", () => {
    expect(groq).toHaveLength(56);
    expect(matchesKeyFormat("groq", groq)).toBe(true);
    expect(matchesKeyFormat("groq", ` ${groq}\r\n`)).toBe(true);
    expect(matchesKeyFormat("groq", groq.slice(1))).toBe(false);
    expect(matchesKeyFormat("groq", `${groq}a`)).toBe(false);
    expect(matchesKeyFormat("groq", "hola mundo")).toBe(false);
  });
  it("reconoce Gemini", () => {
    expect(gemini).toHaveLength(39);
    expect(matchesKeyFormat("gemini", gemini)).toBe(true);
    expect(matchesKeyFormat("gemini", gemini.replace("AIza", "BIza"))).toBe(false);
    expect(matchesKeyFormat("gemini", gemini + "a")).toBe(false);
  });
  it("reconoce el token y la cuenta de Cloudflare", () => {
    expect(matchesKeyFormat("cloudflareToken", "a".repeat(40))).toBe(true);
    expect(matchesKeyFormat("cloudflareToken", "a".repeat(39))).toBe(false);
    expect(matchesKeyFormat("cloudflareAccount", "0123456789abcdef".repeat(2))).toBe(true);
    expect(matchesKeyFormat("cloudflareAccount", "g".repeat(32))).toBe(false);
  });
});

describe("maskKey y cleanKey", () => {
  it("muestra 4 + 4 caracteres", () => {
    expect(maskKey(`  ${groq}\n`)).toBe(`gsk_…${groq.slice(-4)}`);
  });
  it("no revela códigos cortos", () => {
    expect(maskKey("abc")).toBe("…");
  });
  it("recorta", () => {
    expect(cleanKey("\n x \n")).toBe("x");
  });
});
