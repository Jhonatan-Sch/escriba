import { useCallback, useEffect, useRef, useState } from "react";
import { cleanKey, matchesKeyFormat, type KeyKind } from "@/lib/keyFormats";

/**
 * Lectura del portapapeles con privacidad estricta. Solo lee mientras `active` es true (el
 * paso "pegar el código") y solo al recuperar el foco la ventana o al llamar a `pasteNow`
 * (el botón "Pegar"). Si lo leído no tiene el formato esperado se descarta sin guardarlo ni
 * mostrarlo; tampoco se registra nada en consola.
 */
export function useClipboardOffer(
  readText: (() => Promise<string>) | undefined,
  kind: KeyKind,
  active: boolean,
) {
  const [offer, setOffer] = useState<string | null>(null);
  const readRef = useRef(readText);
  useEffect(() => {
    readRef.current = readText;
  }, [readText]);

  /** Lee una vez; devuelve el código si coincide con el formato, o null. */
  const readOnce = useCallback(async (): Promise<string | null> => {
    const read = readRef.current;
    if (!read) return null;
    try {
      const text = await read();
      return matchesKeyFormat(kind, text) ? cleanKey(text) : null;
    } catch {
      return null; // permiso denegado o portapapeles vacío: se pega a mano
    }
  }, [kind]);

  useEffect(() => {
    if (!active || !readText) return;
    let alive = true;
    const onBack = () => {
      if (document.visibilityState !== "visible") return;
      void readOnce().then((code) => {
        if (alive && code !== null) setOffer(code);
      });
    };
    window.addEventListener("focus", onBack);
    document.addEventListener("visibilitychange", onBack);
    return () => {
      alive = false;
      window.removeEventListener("focus", onBack);
      document.removeEventListener("visibilitychange", onBack);
    };
  }, [active, readText, readOnce]);

  return {
    /** Código encontrado al volver a la ventana, pendiente de que el usuario lo confirme. */
    offer,
    clearOffer: () => setOffer(null),
    /** Botón "Pegar": lee ahora. null si no hay un código válido. */
    pasteNow: readOnce,
    canRead: readText !== undefined,
  };
}
