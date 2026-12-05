/** Trozo planificado del audio, en segundos. */
export interface ChunkPlan {
  index: number;
  start: number;
  end: number;
}

export interface ChunkOptions {
  /** Duración objetivo de cada trozo (por defecto 600 s). */
  chunkSec?: number;
  /** Solape entre trozos consecutivos (por defecto 3 s). */
  overlapSec?: number;
}

/**
 * Divide una duración en trozos con solape. El último termina exactamente en
 * `durationSec`; si quedara más corto que `overlapSec * 2` se fusiona con el anterior.
 */
export function planChunks(
  durationSec: number,
  { chunkSec = 600, overlapSec = 3 }: ChunkOptions = {},
): ChunkPlan[] {
  if (!Number.isFinite(durationSec) || durationSec < 0) {
    throw new RangeError("durationSec debe ser un número finito >= 0");
  }
  if (!Number.isFinite(chunkSec) || !Number.isFinite(overlapSec) || overlapSec < 0) {
    throw new RangeError("chunkSec y overlapSec deben ser finitos y overlapSec >= 0");
  }
  if (chunkSec <= overlapSec * 2) {
    throw new RangeError("chunkSec debe ser mayor que overlapSec * 2");
  }
  if (durationSec === 0) return [];

  const plans: ChunkPlan[] = [];
  let start = 0;
  for (;;) {
    const end = Math.min(start + chunkSec, durationSec);
    plans.push({ index: plans.length, start, end });
    if (end >= durationSec) break;
    start = end - overlapSec;
  }

  if (plans.length > 1) {
    const last = plans[plans.length - 1];
    if (last.end - last.start < overlapSec * 2) {
      plans.pop();
      plans[plans.length - 1].end = durationSec;
    }
  }
  return plans;
}
