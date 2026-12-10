import { describe, expect, it } from "vitest";
import { languageName } from "./languages";

describe("languageName", () => {
  it("traduce códigos ISO", () => {
    expect(languageName("es")).toBe("Español");
    expect(languageName("EN")).toBe("Inglés");
    expect(languageName("ja")).toBe("Japonés");
  });

  it("traduce los nombres en inglés que devuelve Whisper en la nube", () => {
    expect(languageName("spanish")).toBe("Español");
    expect(languageName("Spanish")).toBe("Español");
    expect(languageName("german")).toBe("Alemán");
    expect(languageName("japanese")).toBe("Japonés");
  });

  it("deja tal cual lo que no reconoce y avisa si no hay idioma", () => {
    expect(languageName("klingon")).toBe("klingon");
    expect(languageName(undefined)).toBe("no detectado");
    expect(languageName("")).toBe("no detectado");
  });
});
