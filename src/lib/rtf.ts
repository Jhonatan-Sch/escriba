import { updateRtf, type Backend } from "@/core";

const key = (backend: Backend, modelId: string) => `escriba.rtf.${backend}.${modelId}`;

/** RTF medido y guardado para este modelo y backend, si existe. */
export function loadRtf(backend: Backend, modelId: string): number | undefined {
  try {
    const raw = localStorage.getItem(key(backend, modelId));
    const n = raw === null ? NaN : Number(raw);
    return Number.isFinite(n) && n > 0 ? n : undefined;
  } catch {
    return undefined;
  }
}

/** Mezcla una medida nueva con la guardada (media móvil) y la persiste. Devuelve el valor. */
export function saveRtf(backend: Backend, modelId: string, measured: number): number | undefined {
  const next = updateRtf(loadRtf(backend, modelId), measured);
  if (!Number.isFinite(next) || next <= 0) return undefined;
  try {
    localStorage.setItem(key(backend, modelId), String(next));
  } catch {
    // Sin almacenamiento: no se recuerda.
  }
  return next;
}
