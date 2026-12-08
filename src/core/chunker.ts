import type { EnergyProfile } from "./types";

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

export interface SilenceChunkOptions {
  /** Duración máxima de cada trozo (por defecto 600 s). */
  chunkSec?: number;
  /** Ancho de la ventana, anterior al límite, donde se busca el silencio (por defecto 60 s, o chunkSec / 2 si es menor). */
  searchSec?: number;
  /** Duración del tramo cuya energía media se minimiza (por defecto 0,3 s). */
  minSilenceSec?: number;
}

/**
 * Divide una duración en trozos contiguos (sin solape) cortando en silencios.
 *
 * Regla: desde `start`, si lo que queda (`durationSec - start`) es <= `chunkSec`, el trozo
 * termina en `durationSec`. Si no, el corte se busca en `[start + chunkSec - searchSec,
 * start + chunkSec]`: se elige el tramo de `minSilenceSec` con menor energía media (media móvil
 * sobre el perfil) y se corta en su centro. Si varios tramos empatan en el mínimo (p. ej. un
 * silencio digital largo), se usa el centro de la última racha contigua de empate. Así todos los trozos
 * miden entre `chunkSec - searchSec` y `chunkSec`, salvo el último, que puede ser más corto.
 */
export function planChunksAtSilences(
  durationSec: number,
  profile: EnergyProfile,
  {
    chunkSec = 600,
    searchSec = Math.min(60, chunkSec / 2),
    minSilenceSec = 0.3,
  }: SilenceChunkOptions = {},
): ChunkPlan[] {
  if (!Number.isFinite(durationSec) || durationSec < 0) {
    throw new RangeError("durationSec debe ser un número finito >= 0");
  }
  if (
    !Number.isFinite(chunkSec) ||
    !Number.isFinite(searchSec) ||
    !Number.isFinite(minSilenceSec)
  ) {
    throw new RangeError("chunkSec, searchSec y minSilenceSec deben ser finitos");
  }
  if (searchSec < 0 || searchSec >= chunkSec) {
    throw new RangeError("searchSec debe estar en [0, chunkSec)");
  }
  if (!(profile.stepSec > 0)) throw new RangeError("stepSec debe ser > 0");
  if (durationSec === 0) return [];

  const { stepSec, rms } = profile;
  const win = Math.max(1, Math.round(minSilenceSec / stepSec));
  // Suma acumulada para obtener la media de cualquier tramo en O(1).
  const prefix = new Float64Array(rms.length + 1);
  for (let i = 0; i < rms.length; i++) prefix[i + 1] = prefix[i] + rms[i];

  const findCut = (start: number): number => {
    const lo = start + chunkSec - searchSec;
    const hi = start + chunkSec;
    // Índices de ventana [i, i + win) dentro de [lo, hi] y del perfil.
    const first = Math.max(0, Math.ceil(lo / stepSec - 1e-9));
    const last = Math.min(Math.floor(hi / stepSec + 1e-9), rms.length) - win;
    if (last < first) return hi;
    let best = Infinity;
    for (let i = first; i <= last; i++) best = Math.min(best, prefix[i + win] - prefix[i]);
    // Tramos empatados en el mínimo: se toma la última racha contigua (la más cercana al
    // límite, para trozos más largos) y se corta en su centro.
    const tol = 1e-6 * win;
    let a = -1;
    let b = -1;
    for (let i = last; i >= first; i--) {
      const tied = prefix[i + win] - prefix[i] <= best + tol;
      if (tied && b < 0) b = a = i;
      else if (tied) a = i;
      else if (b >= 0) break;
    }
    const cut = ((a + b) / 2 + win / 2) * stepSec;
    return Math.min(hi, Math.max(lo, cut));
  };

  const plans: ChunkPlan[] = [];
  let start = 0;
  for (;;) {
    if (durationSec - start <= chunkSec) {
      plans.push({ index: plans.length, start, end: durationSec });
      break;
    }
    const end = findCut(start);
    plans.push({ index: plans.length, start, end });
    start = end;
  }
  return plans;
}
