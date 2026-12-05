import { isTauri } from "@tauri-apps/api/core";
import type { Platform } from "./index";

/** Elige la implementación según el entorno (carga diferida para no incluir la otra). */
export async function getPlatform(): Promise<Platform> {
  if (isTauri()) {
    return (await import("./tauri")).tauriPlatform;
  }
  return (await import("./web")).webPlatform;
}
