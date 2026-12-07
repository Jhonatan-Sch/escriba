import { useEffect, useState } from "react";
import { getPlatform } from "@/platform/detect";
import type { Platform } from "@/platform";

/** Carga la implementación de plataforma (Tauri o web). `null` mientras carga. */
export function usePlatform(): Platform | null {
  const [platform, setPlatform] = useState<Platform | null>(null);
  useEffect(() => {
    let alive = true;
    getPlatform()
      .then((p) => alive && setPlatform(p))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return platform;
}
