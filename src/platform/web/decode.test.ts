import { describe, expect, it } from "vitest";
import { computeEnergyProfile } from "./decode";

describe("computeEnergyProfile", () => {
  it("silencio -> 0 y seno -> A/raíz(2), con ventana final parcial", () => {
    const n = 1600 * 2 + 800;
    const amp = 16384;
    const s = new Int16Array(n);
    for (let i = 0; i < n; i++) s[i] = Math.round(amp * Math.sin((2 * Math.PI * 1000 * i) / 16000));
    const p = computeEnergyProfile(s);
    expect(p.stepSec).toBeCloseTo(0.1, 9);
    expect(p.rms).toHaveLength(3);
    for (const v of p.rms) expect(v).toBeCloseTo(amp / 32768 / Math.SQRT2, 3);
    expect(Array.from(computeEnergyProfile(new Int16Array(3200)).rms)).toEqual([0, 0]);
  });
});
