import { useEffect, useRef, useState } from "react";
import type { FileRef, Platform } from "@/platform";

/**
 * Escucha archivos soltados sobre la ventana. Devuelve si hay archivos encima (`hovering`).
 * Si `enabled` es false, los archivos soltados se ignoran.
 */
export function useFileDrop(
  platform: Platform | null,
  enabled: boolean,
  onFile: (file: FileRef) => void,
): boolean {
  const [hovering, setHovering] = useState(false);
  const enabledRef = useRef(enabled);
  const onFileRef = useRef(onFile);
  useEffect(() => {
    enabledRef.current = enabled;
    onFileRef.current = onFile;
  });

  useEffect(() => {
    if (!platform) return;
    return platform.subscribeFileDrop({
      onHover: (h) => setHovering(h && enabledRef.current),
      onDrop: (f) => {
        if (enabledRef.current) onFileRef.current(f);
      },
    });
  }, [platform]);

  return hovering && enabled;
}
