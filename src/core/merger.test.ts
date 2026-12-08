import { describe, expect, it } from "vitest";
import { mergeChunks } from "./merger";
import type { TranscriptionResult } from "./types";

const res = (segments: { start: number; end: number; text: string }[]): TranscriptionResult => ({
  segments,
  provider: "t",
});

describe("mergeChunks", () => {
  it("conserva paragraphStart", () => {
    const out = mergeChunks([
      {
        plan: { index: 0, start: 10, end: 20 },
        result: {
          segments: [{ start: 0, end: 5, text: "a", paragraphStart: true }],
          provider: "gemini",
        },
      },
    ]);
    expect(out).toEqual([{ start: 10, end: 15, text: "a", paragraphStart: true }]);
  });

  it("desplaza los tiempos por plan.start", () => {
    const out = mergeChunks([
      {
        plan: { index: 0, start: 100, end: 200 },
        result: res([{ start: 1, end: 2, text: "hola" }]),
      },
    ]);
    expect(out).toEqual([{ start: 101, end: 102, text: "hola" }]);
  });

  it("deduplica una frase presente en el solape", () => {
    // Trozo 0: [0,10], trozo 1: [7,17]. Frontera = (7+10)/2 = 8.5.
    const a = res([
      { start: 0, end: 5, text: "uno" },
      { start: 8, end: 9.5, text: "frase repetida" }, // abs 8..9.5, medio 8.75 -> pertenece al 1
    ]);
    const b = res([
      { start: 1, end: 2.5, text: "frase repetida" }, // abs 8..9.5
      { start: 4, end: 8, text: "dos" },
    ]);
    const out = mergeChunks([
      { plan: { index: 0, start: 0, end: 10 }, result: a },
      { plan: { index: 1, start: 7, end: 17 }, result: b },
    ]);
    expect(out.map((s) => s.text)).toEqual(["uno", "frase repetida", "dos"]);
    expect(out[1].start).toBe(8);
  });

  it("une trozos contiguos sin solape: la frontera es el punto de corte", () => {
    const a = res([
      { start: 0, end: 4, text: "uno" },
      { start: 8, end: 10, text: "dos" }, // abs 8..10 -> trozo 0
    ]);
    const b = res([
      { start: 0, end: 3, text: "tres" }, // abs 10..13 -> trozo 1
      { start: 5, end: 7, text: "cuatro" },
    ]);
    const out = mergeChunks([
      { plan: { index: 0, start: 0, end: 10 }, result: a },
      { plan: { index: 1, start: 10, end: 20 }, result: b },
    ]);
    expect(out.map((x) => x.text)).toEqual(["uno", "dos", "tres", "cuatro"]);
    expect(out.map((x) => x.start)).toEqual([0, 8, 10, 15]);
  });

  it("recorta espacios, descarta vacíos y ordena", () => {
    const out = mergeChunks([
      {
        plan: { index: 1, start: 10, end: 20 },
        result: res([
          { start: 2, end: 3, text: "  b  " },
          { start: 4, end: 5, text: "   " },
        ]),
      },
      { plan: { index: 0, start: 0, end: 12 }, result: res([{ start: 0, end: 1, text: "a" }]) },
    ]);
    expect(out).toEqual([
      { start: 0, end: 1, text: "a" },
      { start: 12, end: 13, text: "b" },
    ]);
  });
});
