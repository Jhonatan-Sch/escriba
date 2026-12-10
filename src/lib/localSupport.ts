import type { HardwareInfo } from "@/core";

/** Texto discreto para Ajustes y la bienvenida cuando el procesador no admite el motor local. */
export const LOCAL_UNSUPPORTED_NOTE =
  "Tu procesador no es compatible con el motor local (necesita AVX2). Puedes transcribir con el modo rápido en la nube.";

/**
 * ¿El equipo puede usar el motor local? Solo se dice que no cuando Rust lo informa de forma
 * explícita (`localEngineSupported === false` o motor "unsupported"); sin datos se asume que sí
 * para no ocultar el motor por un fallo de lectura.
 */
export function isLocalEngineSupported(
  hardware: Pick<HardwareInfo, "localEngineSupported"> | null,
  engineBackend?: string | null,
): boolean {
  return hardware?.localEngineSupported !== false && engineBackend !== "unsupported";
}

/** ¿Va el proveedor local en la cadena del router? */
export function includeLocalProvider(opts: {
  hasLocalEngine: boolean;
  supported: boolean;
  mode: "local" | "cloud";
  activeReady: boolean;
}): boolean {
  return opts.hasLocalEngine && opts.supported && (opts.mode === "local" || opts.activeReady);
}
