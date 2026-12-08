import {
  AllProvidersFailedError,
  AuthError,
  FatalProviderError,
  RateLimitError,
  TransientError,
} from "./errors";
import { JobAbortedError } from "./job";
import type { Provider, TranscribeOptions, TranscriptionResult } from "./types";

/** Guarda hasta cuándo (epoch ms) está enfriado cada proveedor. */
export interface CooldownStore {
  get(providerId: string): number | undefined;
  set(providerId: string, untilMs: number): void;
}

/** Almacén de enfriamientos en memoria (se pierde al cerrar la app). */
export function createMemoryCooldownStore(): CooldownStore {
  const map = new Map<string, number>();
  return {
    get: (id) => map.get(id),
    set: (id, until) => {
      map.set(id, until);
    },
  };
}

export type FallbackReason = "rate-limit" | "auth" | "transient" | "fatal" | "too-large";
export type SkipReason = "cooldown" | "no-timestamps" | "too-large" | "disabled";

export type RouterEvent =
  | { type: "attempt"; providerId: string }
  | { type: "fallback"; from: string; to: string; reason: FallbackReason }
  | { type: "skipped"; providerId: string; reason: SkipReason }
  /** Un proveedor falló (para diagnóstico; la UI no lo muestra). */
  | { type: "failed"; providerId: string; error: unknown };

export interface RouterOptions {
  /** Proveedores en orden de prioridad. */
  providers: Provider[];
  /** Saltar proveedores sin marcas de tiempo (por defecto true). */
  requireTimestamps?: boolean;
  cooldowns?: CooldownStore;
  now?: () => number;
  /** Espera inyectable (ms) para el reintento de errores transitorios. */
  sleep?: (ms: number) => Promise<void>;
  /** Enfriamiento para un 429 sin `retry-after` (por defecto 60 s). */
  defaultCooldownSec?: number;
  onEvent?: (e: RouterEvent) => void;
}

const TRANSIENT_RETRY_MS = 1000;
const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function reasonOf(e: unknown): FallbackReason {
  if (e instanceof RateLimitError) return "rate-limit";
  if (e instanceof AuthError) return "auth";
  if (e instanceof TransientError) return "transient";
  return "fatal";
}

/**
 * Router de proveedores (patrón Composite): es un `Provider` que delega cada trozo en el
 * primero disponible y pasa al siguiente ante cuota agotada, errores o credenciales inválidas.
 */
export function createRouter(opts: RouterOptions): Provider {
  const {
    providers,
    requireTimestamps = true,
    cooldowns = createMemoryCooldownStore(),
    now = Date.now,
    sleep = defaultSleep,
    defaultCooldownSec = 60,
    onEvent,
  } = opts;
  const disabled = new Map<string, AuthError>();
  const eligible = providers.filter((p) => !requireTimestamps || p.capabilities.timestamps);

  const checkAbort = (signal?: AbortSignal) => {
    if (signal?.aborted) throw new JobAbortedError();
  };

  /** Intenta con un proveedor, con 1 reintento si el fallo es transitorio. */
  async function attempt(
    p: Provider,
    blob: Blob,
    o: TranscribeOptions,
  ): Promise<TranscriptionResult> {
    try {
      return await p.transcribe(blob, o);
    } catch (e) {
      if (!(e instanceof TransientError)) throw e;
      checkAbort(o.signal);
      await sleep(TRANSIENT_RETRY_MS);
      checkAbort(o.signal);
      onEvent?.({ type: "attempt", providerId: p.id });
      return await p.transcribe(blob, o);
    }
  }

  return {
    id: "router",
    capabilities: {
      timestamps: eligible.some((p) => p.capabilities.timestamps),
      maxBytes: eligible.reduce((m, p) => Math.max(m, p.capabilities.maxBytes), 0),
    },
    async transcribe(blob, o) {
      checkAbort(o.signal);
      const causes: { providerId: string; error: unknown }[] = [];
      // Proveedores que solo se saltaron por enfriamiento (para el RateLimitError final).
      const cooled: number[] = [];
      let tried = 0;
      let lastFailed: string | null = null;
      // Aviso de fallback pendiente: se emite al conocer el siguiente proveedor.
      let pending: FallbackReason | null = null;

      for (const p of providers) {
        if (requireTimestamps && !p.capabilities.timestamps) {
          onEvent?.({ type: "skipped", providerId: p.id, reason: "no-timestamps" });
          continue;
        }
        const authError = disabled.get(p.id);
        if (authError) {
          causes.push({ providerId: p.id, error: authError });
          onEvent?.({ type: "skipped", providerId: p.id, reason: "disabled" });
          continue;
        }
        const until = cooldowns.get(p.id);
        if (until !== undefined && until > now()) {
          cooled.push(until);
          onEvent?.({ type: "skipped", providerId: p.id, reason: "cooldown" });
          continue;
        }
        if (blob.size > p.capabilities.maxBytes) {
          onEvent?.({ type: "skipped", providerId: p.id, reason: "too-large" });
          continue;
        }

        if (lastFailed !== null && pending !== null) {
          onEvent?.({ type: "fallback", from: lastFailed, to: p.id, reason: pending });
        }
        tried++;
        onEvent?.({ type: "attempt", providerId: p.id });
        try {
          return await attempt(p, blob, o);
        } catch (e) {
          if (e instanceof JobAbortedError || o.signal?.aborted) {
            if (e instanceof JobAbortedError) throw e;
            throw new JobAbortedError();
          }
          if (e instanceof RateLimitError) {
            const sec = e.retryAfterSec ?? defaultCooldownSec;
            cooldowns.set(p.id, now() + sec * 1000);
          } else if (e instanceof AuthError) {
            disabled.set(p.id, e);
          } else if (!(e instanceof TransientError || e instanceof FatalProviderError)) {
            // Error desconocido: no se oculta con un fallback.
            throw e;
          }
          onEvent?.({ type: "failed", providerId: p.id, error: e });
          causes.push({ providerId: p.id, error: e });
          lastFailed = p.id;
          pending = reasonOf(e);
        }
      }

      // Si el último fallo no tuvo siguiente proveedor, no hay fallback que avisar.
      const onlyQuota =
        causes.every((c) => c.error instanceof RateLimitError) &&
        (causes.length > 0 || cooled.length > 0);
      if (onlyQuota && tried === causes.length) {
        const nowMs = now();
        const untils = [...cooled, ...causes.map((c) => cooldowns.get(c.providerId) ?? nowMs)];
        const waitSec = Math.max(0, Math.ceil((Math.min(...untils) - nowMs) / 1000));
        throw new RateLimitError(
          "Todos los proveedores alcanzaron su límite de uso",
          "router",
          waitSec,
        );
      }
      if (causes.length === 0 && cooled.length === 0) {
        const msg =
          providers.length === 0
            ? "No hay ningún proveedor de transcripción configurado."
            : "Ningún proveedor disponible admite este audio.";
        throw new AllProvidersFailedError(msg, []);
      }
      throw new AllProvidersFailedError(
        `Ningún proveedor pudo completar la transcripción (${causes
          .map((c) => c.providerId)
          .join(", ")}).`,
        causes,
      );
    },
  };
}
