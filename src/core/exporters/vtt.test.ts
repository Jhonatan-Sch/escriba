import { describe, expect, it } from "vitest";
import { toVtt } from "./vtt";

describe("toVtt", () => {
  it("genera formato WebVTT con punto en los milisegundos", () => {
    const out = toVtt([
      { start: 0, end: 1.5, text: "Hola" },
      { start: 3661.25, end: 3662, text: " Adiós " },
    ]);
    expect(out).toBe(
      "WEBVTT\n\n00:00:00.000 --> 00:00:01.500\nHola\n\n01:01:01.250 --> 01:01:02.000\nAdiós\n",
    );
  });

  it("vacío -> solo la cabecera", () => {
    expect(toVtt([])).toBe("WEBVTT\n");
  });
});
