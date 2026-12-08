import type { CooldownStore } from "@/core";

const PREFIX = "escriba.cooldown.";

/**
 * Enfriamientos guardados en localStorage: una cuota agotada se recuerda entre
 * transcripciones y reinicios de la app. Si no hay almacenamiento, funciona en memoria.
 */
export function createLocalStorageCooldownStore(): CooldownStore {
  const memory = new Map<string, number>();
  return {
    get(providerId) {
      try {
        const raw = localStorage.getItem(PREFIX + providerId);
        const n = raw === null ? NaN : Number(raw);
        if (Number.isFinite(n)) return n;
      } catch {
        // Sin almacenamiento: se usa la memoria.
      }
      return memory.get(providerId);
    },
    set(providerId, untilMs) {
      memory.set(providerId, untilMs);
      try {
        localStorage.setItem(PREFIX + providerId, String(untilMs));
      } catch {
        // Solo en memoria.
      }
    },
  };
}
