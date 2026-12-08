import { describe, expect, it } from "vitest";
import { toTxt } from "./txt";

describe("toTxt", () => {
  it("une segmentos y separa párrafos con pausas > 2 s", () => {
    const out = toTxt([
      { start: 0, end: 1, text: "Hola" },
      { start: 1.5, end: 3, text: "mundo." },
      { start: 6, end: 7, text: "Otro párrafo." },
    ]);
    expect(out).toBe("Hola mundo.\n\nOtro párrafo.");
  });

  it("respeta paragraphStart aunque no haya pausas", () => {
    expect(
      toTxt([
        { start: 0, end: 1, text: "a", paragraphStart: true },
        { start: 1, end: 2, text: "b", paragraphStart: true },
        { start: 2, end: 3, text: "c" },
      ]),
    ).toBe("a\n\nb c");
  });

  it("pausa de exactamente 2 s no separa; vacío -> ''", () => {
    expect(
      toTxt([
        { start: 0, end: 1, text: "a" },
        { start: 3, end: 4, text: "b" },
      ]),
    ).toBe("a b");
    expect(toTxt([])).toBe("");
  });
});
