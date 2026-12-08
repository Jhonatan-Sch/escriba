import {
  AllProvidersFailedError,
  AuthError,
  FatalProviderError,
  RateLimitError,
  TransientError,
  type JobProgress,
  type RouterEvent,
} from "@/core";

/** El archivo no se pudo abrir o decodificar (distinto de un fallo del motor de transcripción). */
export class AudioReadError extends Error {
  constructor(public readonly original: unknown) {
    super(original instanceof Error ? original.message : String(original));
    this.name = "AudioReadError";
  }
}

/** Convierte cualquier error del flujo en un mensaje amable, sin tecnicismos. */
export function describeError(e: unknown): string {
  if (e instanceof AllProvidersFailedError) {
    const causes = e.causes.map((c) => c.error);
    const base = "No pudimos completar la transcripción con ninguno de los métodos disponibles.";
    if (causes.length === 0) {
      return "No hay ningún método de transcripción disponible. Añade un código de acceso o descarga el motor de tu equipo en Ajustes.";
    }
    if (causes.some((c) => c instanceof AuthError)) {
      return `${base} El código de acceso no es válido: revísalo en Ajustes.`;
    }
    if (causes.some((c) => c instanceof TransientError)) {
      return `${base} Comprueba tu conexión a internet o usa la opción "En este equipo".`;
    }
    return `${base} Inténtalo de nuevo o prueba con otro archivo.`;
  }
  if (e instanceof AuthError) {
    return "El código del modo rápido no es válido. Revísalo en Ajustes.";
  }
  if (e instanceof RateLimitError) {
    return "Se alcanzó el límite gratuito del modo rápido. Inténtalo de nuevo más tarde.";
  }
  if (e instanceof TransientError) {
    return "No pudimos conectar con el servicio en la nube. Revisa tu conexión e inténtalo de nuevo.";
  }
  if (e instanceof AudioReadError) {
    // El aviso de archivo demasiado grande en la versión web ya es claro: se conserva.
    if (/500 MB/.test(e.message)) return e.message;
    return "No pudimos leer este archivo. Prueba con otro formato.";
  }
  if (e instanceof FatalProviderError) {
    return e.providerId === "local"
      ? "Algo salió mal al transcribir en tu equipo. Inténtalo de nuevo o prueba con otro archivo."
      : "El servicio en la nube no pudo procesar este archivo. Prueba con otro archivo.";
  }
  return "Algo salió mal. Inténtalo de nuevo.";
}

/** Nombre de un proveedor para mostrar al usuario, sin tecnicismos. */
export function providerLabel(id: string): string {
  if (id === "local") return "tu equipo";
  if (id === "cloudflare") return "Cloudflare";
  if (id === "gemini") return "Gemini";
  return "el servicio en la nube";
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Aviso amable para un evento del router; null si no merece avisar al usuario. */
export function describeRouterEvent(e: RouterEvent): string | null {
  if (e.type === "attempt" || e.type === "failed") return null;
  if (e.type === "skipped") {
    if (e.reason === "cooldown") {
      return `${capitalize(providerLabel(e.providerId))} sigue en su límite gratuito. Usamos otro método.`;
    }
    return null;
  }
  const from = capitalize(providerLabel(e.from));
  const to = providerLabel(e.to);
  switch (e.reason) {
    case "rate-limit":
      return `${from} alcanzó su límite gratuito. Continuamos en ${to}.`;
    case "auth":
      return `El código de acceso no es válido. Continuamos en ${to}.`;
    case "transient":
      return `${from} no responde. Continuamos en ${to}.`;
    default:
      return `${from} no pudo procesar una parte. Continuamos en ${to}.`;
  }
}

/** Quién transcribió: "Transcrito en tu equipo", "…en la nube" o mixto con el detalle. */
export function describeTranscriber(chunks: { provider: string }[]): string {
  const total = chunks.length;
  const local = chunks.filter((c) => c.provider === "local").length;
  if (total === 0 || local === total) return "Transcrito en tu equipo";
  const clouds = [...new Set(chunks.filter((c) => c.provider !== "local").map((c) => c.provider))];
  const named = clouds.filter((id) => id === "cloudflare" || id === "gemini");
  const where =
    named.length === 0 || named.length < clouds.length
      ? "en la nube"
      : `en ${named.map(providerLabel).join(" y ")}`;
  if (local === 0) return `Transcrito ${where}`;
  return `Transcrito ${where} y en tu equipo (${local} de ${total} partes en tu equipo)`;
}

/** Fracción global (0..1) del trabajo, contando el avance dentro del trozo actual. */
export function overallFraction(jp: JobProgress | null): number {
  if (!jp || jp.totalChunks <= 0) return 0;
  return Math.min(1, Math.max(0, (jp.completedChunks + (jp.chunkFraction ?? 0)) / jp.totalChunks));
}

/** Etapa en lenguaje humano para mostrar mientras se trabaja. */
export function stageLabel(phase: "preparing" | "transcribing", jp: JobProgress | null): string {
  if (phase === "preparing") return "Preparando el audio…";
  if (jp?.status === "waiting") {
    return `Esperando a que el servicio en la nube esté disponible (${jp.waitSec ?? 0} s)…`;
  }
  if (jp?.status === "retrying") return "Reintentando…";
  return `Transcribiendo… ${Math.round(overallFraction(jp) * 100)} %`;
}

/**
 * Segundos restantes. Con ≥ 5 % de avance extrapola lo medido; antes, usa la estimación
 * total previa (restando lo ya transcurrido).
 */
export function remainingSeconds(
  elapsedSec: number,
  progress: number,
  estimatedTotalSec: number,
): number {
  if (progress >= 0.05) return (Math.max(0, elapsedSec) * (1 - progress)) / progress;
  return Math.max(0, estimatedTotalSec - elapsedSec);
}

/** Duración corta de un audio: "40 s", "19 min", "1 h 5 min". */
export function formatAudioLength(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest === 0 ? `${h} h` : `${h} h ${rest} min`;
}

/** Tiempo transcurrido: "45 s", "1 min 12 s". */
export function formatElapsed(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return r === 0 ? `${m} min` : `${m} min ${r} s`;
}

/** Tamaño legible: "466 MB", "1.5 GB". */
export function formatSize(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.max(1, Math.round(mb))} MB`;
}
