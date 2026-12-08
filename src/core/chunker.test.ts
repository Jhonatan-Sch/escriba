import { describe, expect, it } from "vitest";
import { planChunks, planChunksAtSilences } from "./chunker";
import type { EnergyProfile } from "./types";

describe("planChunks", () => {
  it("duración 0 -> vacío", () => {
    expect(planChunks(0)).toEqual([]);
  });

  it("un solo trozo si cabe", () => {
    expect(planChunks(100)).toEqual([{ index: 0, start: 0, end: 100 }]);
  });

  it("trozos con solape y último termina en la duración", () => {
    const p = planChunks(1500, { chunkSec: 600, overlapSec: 3 });
    expect(p).toEqual([
      { index: 0, start: 0, end: 600 },
      { index: 1, start: 597, end: 1197 },
      { index: 2, start: 1194, end: 1500 },
    ]);
  });

  it("fusiona un último trozo demasiado corto", () => {
    // Sin fusión el último sería [597, 602] (5 s < 6 s).
    const p = planChunks(602, { chunkSec: 600, overlapSec: 3 });
    expect(p).toEqual([{ index: 0, start: 0, end: 602 }]);
    const q = planChunks(1198, { chunkSec: 600, overlapSec: 3 });
    expect(q).toHaveLength(2);
    expect(q[1].end).toBe(1198);
  });

  it("valida argumentos", () => {
    expect(() => planChunks(-1)).toThrow(RangeError);
    expect(() => planChunks(NaN)).toThrow(RangeError);
    expect(() => planChunks(10, { chunkSec: 6, overlapSec: 3 })).toThrow(RangeError);
    expect(() => planChunks(10, { chunkSec: 60, overlapSec: -1 })).toThrow(RangeError);
  });
});

describe("planChunksAtSilences", () => {
  const STEP = 0.1;
  /** Perfil con ruido de fondo 0.2 y huecos (silencios) en los tramos indicados [desde, hasta). */
  function profile(durationSec: number, gaps: [number, number][], floor = 0.2): EnergyProfile {
    const rms = new Float32Array(Math.ceil(durationSec / STEP));
    for (let i = 0; i < rms.length; i++) {
      const t = i * STEP;
      rms[i] = gaps.some(([a, b]) => t >= a && t < b) ? 0.001 : floor;
    }
    return { stepSec: STEP, rms };
  }

  it("duración 0 -> vacío; audio corto -> un trozo", () => {
    expect(planChunksAtSilences(0, profile(0, []))).toEqual([]);
    expect(planChunksAtSilences(100, profile(100, []), { chunkSec: 600 })).toEqual([
      { index: 0, start: 0, end: 100 },
    ]);
  });

  it("corta en el centro del silencio dentro de la ventana", () => {
    // Ventana del primer corte: [40, 60]; silencio claro en [51, 52] (centro 51.5).
    const p = planChunksAtSilences(100, profile(100, [[51, 52]]), {
      chunkSec: 60,
      searchSec: 20,
    });
    expect(p).toHaveLength(2);
    expect(p[0].end).toBeCloseTo(51.5, 6);
    expect(p[1].start).toBe(p[0].end);
    expect(p[1].end).toBe(100);
  });

  it("ignora silencios fuera de la ventana", () => {
    const p = planChunksAtSilences(
      100,
      profile(100, [
        [10, 11],
        [70, 71],
      ]),
      {
        chunkSec: 60,
        searchSec: 20,
      },
    );
    expect(p[0].end).toBeGreaterThanOrEqual(40);
    expect(p[0].end).toBeLessThanOrEqual(60);
  });

  it("con varios silencios iguales corta en el centro de uno, no entre ellos", () => {
    const p = planChunksAtSilences(
      100,
      profile(100, [
        [43, 44],
        [55, 56],
      ]),
      {
        chunkSec: 60,
        searchSec: 20,
      },
    );
    expect(p[0].end).toBeCloseTo(55.5, 6);
  });

  it("sin silencio claro corta en el mínimo, dentro de la ventana", () => {
    const rms = new Float32Array(1000).fill(0.3);
    rms[500] = 0.1; // mínimo local en t = 50 s
    const p = planChunksAtSilences(100, { stepSec: STEP, rms }, { chunkSec: 60, searchSec: 20 });
    expect(p[0].end).toBeGreaterThanOrEqual(40);
    expect(p[0].end).toBeLessThanOrEqual(60);
    expect(Math.abs(p[0].end - 50)).toBeLessThan(0.3);
  });

  it("trozos contiguos, sin solape y cubren [0, duración]", () => {
    const dur = 1000;
    const gaps: [number, number][] = [];
    for (let t = 7; t < dur; t += 23) gaps.push([t, t + 0.6]);
    const p = planChunksAtSilences(dur, profile(dur, gaps), { chunkSec: 120, searchSec: 30 });
    expect(p[0].start).toBe(0);
    expect(p[p.length - 1].end).toBe(dur);
    p.forEach((c, i) => {
      expect(c.index).toBe(i);
      expect(c.end - c.start).toBeLessThanOrEqual(120 + 1e-9);
      if (i < p.length - 1) {
        expect(c.end - c.start).toBeGreaterThanOrEqual(90 - 1e-9);
        expect(p[i + 1].start).toBe(c.end);
      }
    });
  });

  it("valida parámetros", () => {
    const pr = profile(10, []);
    expect(() => planChunksAtSilences(-1, pr)).toThrow(RangeError);
    expect(() => planChunksAtSilences(10, pr, { chunkSec: 30, searchSec: 30 })).toThrow(RangeError);
  });
});
