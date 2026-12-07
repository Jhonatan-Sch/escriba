import type { HardwareInfo } from "./types";

export type Backend = "gpu" | "cpu";

export interface ModelRecommendation {
  modelId: string;
  /** Explicación corta y sin tecnicismos, para mostrar al usuario. */
  reason: string;
}

/** Recomienda un modelo local según el hardware detectado. */
export function recommendModel(hw: HardwareInfo): ModelRecommendation {
  const vram = hw.gpu?.vramMB ?? 0;
  if (vram >= 2048) {
    return {
      modelId: "large-v3-turbo-q5_0",
      reason:
        "Tu equipo tiene una tarjeta gráfica potente: puedes usar el modelo de máxima calidad.",
    };
  }
  if (vram >= 1024) {
    return {
      modelId: "small",
      reason:
        "Tu equipo tiene tarjeta gráfica: el modelo equilibrado va rápido y con buena calidad.",
    };
  }
  if (hw.cpuCores >= 8 && hw.ramMB >= 8000) {
    return {
      modelId: "small",
      reason: "Tu equipo tiene un procesador potente: el modelo equilibrado es una buena opción.",
    };
  }
  if (hw.cpuCores >= 4) {
    return {
      modelId: "base",
      reason:
        "Tu equipo es de gama media: el modelo básico es rápido y suficiente en la mayoría de casos.",
    };
  }
  return {
    modelId: "tiny",
    reason: "Tu equipo es modesto: el modelo mínimo es el que mejor se adapta.",
  };
}

/**
 * RTF inicial (segundos de proceso / segundos de audio) por modelo y backend.
 * Medido en i5-12500H (12 núcleos físicos) / RTX 3050, con 121 s de voz.
 * `small` NO está medido: es una interpolación estimada entre `base` y `large-v3-turbo-q5_0`.
 */
const BASE_RTF: Record<Backend, Record<string, number>> = {
  cpu: { tiny: 0.038, base: 0.066, small: 0.25, "large-v3-turbo-q5_0": 1.15 },
  gpu: { tiny: 0.009, base: 0.012, small: 0.03, "large-v3-turbo-q5_0": 0.061 },
};

/** Núcleos físicos del equipo donde se midió la tabla de CPU. */
const REFERENCE_CORES = 12;
/** RTF por defecto si el modelo no está en la tabla (conservador). */
const FALLBACK_RTF: Record<Backend, number> = { cpu: 1.15, gpu: 0.061 };

/**
 * RTF de la tabla. En CPU se escala por `12 / cpuCores`: heurística grosera (supone que el
 * tiempo es inversamente proporcional a los núcleos), solo para una primera estimación.
 */
export function baseRtf(modelId: string, backend: Backend, cpuCores?: number): number {
  const rtf = BASE_RTF[backend][modelId] ?? FALLBACK_RTF[backend];
  if (backend === "cpu" && cpuCores && cpuCores > 0) {
    return rtf * (REFERENCE_CORES / cpuCores);
  }
  return rtf;
}

/**
 * Segundos estimados para transcribir `audioSec`. Usa el RTF medido si es válido;
 * si no, la tabla (con `cpuCores` para escalar en CPU).
 */
export function estimateSeconds(
  audioSec: number,
  modelId: string,
  backend: Backend,
  measuredRtf?: number,
  cpuCores?: number,
): number {
  const rtf =
    measuredRtf !== undefined && Number.isFinite(measuredRtf) && measuredRtf > 0
      ? measuredRtf
      : baseRtf(modelId, backend, cpuCores);
  return audioSec * rtf;
}

const RTF_ALPHA = 0.3;

/** Media móvil exponencial del RTF (α = 0.3). Ignora medidas absurdas. */
export function updateRtf(previous: number | undefined, measured: number): number {
  const valid = (n: number | undefined): n is number =>
    n !== undefined && Number.isFinite(n) && n > 0;
  if (!valid(measured)) return valid(previous) ? previous : measured;
  if (!valid(previous)) return measured;
  return RTF_ALPHA * measured + (1 - RTF_ALPHA) * previous;
}

/** Formatea una duración: "~3 min" (≥ 1 min) o "~40 s". */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s >= 60) return `~${Math.round(s / 60)} min`;
  return `~${s} s`;
}
