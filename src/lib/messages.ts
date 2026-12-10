import {
  AllProvidersFailedError,
  AuthError,
  FatalProviderError,
  RateLimitError,
  TransientError,
  type JobProgress,
  type KeyValidation,
  type RouterEvent,
} from "@/core";

/** El archivo no se pudo abrir o decodificar (distinto de un fallo del motor de transcripción). */
export class AudioReadError extends Error {
  constructor(public readonly original: unknown) {
    super(original instanceof Error ? original.message : String(original));
    this.name = "AudioReadError";
  }
}

/** Espera legible: "en 40 s", "en 42 min", "en 1 h 5 min". */
export function formatWait(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  if (s < 60) return `en ${Math.max(1, s)} s`;
  const m = Math.ceil(s / 60);
  if (m < 60) return `en ${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest === 0 ? `en ${h} h` : `en ${h} h ${rest} min`;
}

/** Qué hay disponible en el equipo, para sugerir una salida en los mensajes de error. */
export interface ErrorContext {
  /** La plataforma tiene motor local. */
  hasLocalEngine?: boolean;
  /** El modelo local activo está descargado. */
  localReady?: boolean;
}

/** Convierte cualquier error del flujo en un mensaje amable, sin tecnicismos. */
export function describeError(e: unknown, ctx: ErrorContext = {}): string {
  if (e instanceof AllProvidersFailedError) {
    const causes = e.causes.map((c) => c.error);
    const base = "No pudimos completar la transcripción ni en la nube ni en tu equipo.";
    if (causes.length === 0) {
      if (ctx.hasLocalEngine === false) {
        return "No hay ninguna opción para transcribir ahora. Añade un código de acceso en Ajustes.";
      }
      return "No hay ninguna opción para transcribir ahora. Añade un código de acceso o descarga el motor de tu equipo en Ajustes.";
    }
    if (causes.some((c) => c instanceof AuthError)) {
      return `${base} El código de acceso no es válido: revísalo en Ajustes.`;
    }
    if (causes.some((c) => c instanceof TransientError)) {
      return ctx.hasLocalEngine === false
        ? `${base} Comprueba tu conexión a internet e inténtalo de nuevo.`
        : `${base} Comprueba tu conexión a internet o usa la opción "En este equipo".`;
    }
    return `${base} Inténtalo de nuevo o prueba con otro archivo.`;
  }
  if (e instanceof AuthError) {
    return "El código del modo rápido no es válido. Revísalo en Ajustes.";
  }
  if (e instanceof RateLimitError) {
    const when =
      e.retryAfterSec !== undefined && e.retryAfterSec > 0 ? formatWait(e.retryAfterSec) : null;
    const base = "Los servicios gratuitos en la nube alcanzaron su límite de uso por ahora.";
    const retry = when ? ` El primero vuelve a estar disponible ${when}.` : " Inténtalo más tarde.";
    let tip = "";
    if (ctx.localReady) {
      tip = ' Para seguir ahora, elige "En este equipo" en Ajustes.';
    } else if (ctx.hasLocalEngine) {
      tip = ' Para seguir ahora, descarga un motor en Ajustes (Avanzado) y elige "En este equipo".';
    }
    return base + retry + tip;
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
      return `${capitalize(providerLabel(e.providerId))} sigue en su límite gratuito. Usamos otra opción.`;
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
    return "Esperando a que el servicio en la nube esté disponible…";
  }
  if (jp?.status === "retrying") return "Reintentando…";
  const pct = `Transcribiendo… ${Math.round(overallFraction(jp) * 100)} %`;
  // Con varias partes se indica cuál va: ayuda a saber qué se conserva al pausar.
  if (jp && jp.totalChunks > 1) return `${pct} · parte ${jp.currentChunk + 1} de ${jp.totalChunks}`;
  return pct;
}

/**
 * Etapa para lectores de pantalla: igual que `stageLabel` pero sin el porcentaje, que cambia
 * a cada rato y resultaría molesto si se anunciara cada vez.
 */
export function stageAnnouncement(
  phase: "preparing" | "transcribing",
  jp: JobProgress | null,
): string {
  if (phase === "preparing" || (jp && jp.status !== "transcribing")) return stageLabel(phase, jp);
  if (jp && jp.totalChunks > 1) {
    return `Transcribiendo… parte ${jp.currentChunk + 1} de ${jp.totalChunks}`;
  }
  return "Transcribiendo…";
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

/** Mensaje sencillo para cada motivo de fallo al comprobar un código de acceso. */
export function describeKeyFailure(
  r: Extract<KeyValidation, { ok: false }>,
  invalidText = "Ese código no funciona. Comprueba que lo copiaste entero.",
): string {
  switch (r.reason) {
    case "invalid":
      return invalidText;
    case "network":
      return "No hay conexión. Inténtalo de nuevo.";
    case "rate-limit":
      return "El servicio está recibiendo demasiadas peticiones. Espera un momento e inténtalo de nuevo.";
    default:
      return "No pudimos comprobar el código. Inténtalo de nuevo en un rato.";
  }
}
