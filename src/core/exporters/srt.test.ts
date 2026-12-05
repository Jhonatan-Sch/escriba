import { describe, expect, it } from "vitest";
import { toSrt } from "./srt";

describe("toSrt", () => {
  it("genera formato SRT", () => {
    const out = toSrt([
      { start: 0, end: 1.5, text: "Hola" },
      { start: 3661.25, end: 3662, text: " Adiós " },
    ]);
    expect(out).toBe(
      "1\n00:00:00,000 --> 00:00:01,500\nHola\n\n2\n01:01:01,250 --> 01:01:02,000\nAdiós\n",
    );
  });

  it("vacío -> ''", () => {
    expect(toSrt([])).toBe("");
  });
});
