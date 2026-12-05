import { describe, expect, it } from "vitest";
import { planChunks } from "./chunker";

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
