import { useCallback, useEffect, useRef, useState } from "react";
import {
  emptySecrets,
  loadSecrets,
  saveSecret,
  type SecretName,
  type SecretValues,
} from "@/lib/secrets";
import type { SecretStore } from "@/platform";

/** Dónde se transcribe: en este equipo o en la nube. */
export type Mode = "local" | "cloud";

// Claves existentes: no cambiar, para no perder los datos de quien ya usa la app.
// (Los secretos —groqApiKey, cloudflareToken, geminiApiKey— viven en el almacén seguro.)
const MODEL_STORAGE = "escriba.localModel";
const MODE_STORAGE = "escriba.mode";
const LANGUAGE_STORAGE = "escriba.language";
const CF_ACCOUNT_STORAGE = "escriba.cloudflareAccountId";
const GEMINI_CONSENT_STORAGE = "escriba.geminiConsent";
const SAVE_HISTORY_STORAGE = "escriba.saveHistory";

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Sin almacenamiento: solo en memoria.
  }
}

/** Hook de un valor persistido en localStorage. */
function usePersisted(key: string, fallback: string) {
  const [value, setValue] = useState(() => read(key) ?? fallback);
  const set = useCallback(
    (v: string) => {
      setValue(v);
      write(key, v);
    },
    [key],
  );
  return [value, set] as const;
}

/** Espera tras la última pulsación antes de escribir un secreto en el almacén. */
const SAVE_DELAY_MS = 500;

/**
 * Secretos en el almacén de la plataforma (llavero del sistema en escritorio). La carga es
 * asíncrona: `loaded` es false hasta tener los valores. Las escrituras se retrasan
 * (debounce) y `flush` guarda de inmediato lo pendiente.
 */
function useSecrets(store: SecretStore | null) {
  const [values, setValues] = useState<SecretValues>(emptySecrets);
  const [loaded, setLoaded] = useState(false);
  const [fellBack, setFellBack] = useState(false);
  // No se pudo borrar un código del almacén seguro (podría reaparecer al reiniciar).
  const [deleteFailed, setDeleteFailed] = useState(false);
  const pending = useRef(new Map<SecretName, string>());
  const timers = useRef(new Map<SecretName, ReturnType<typeof setTimeout>>());
  // Cadena de escrituras: se aplican en orden aunque el almacén sea lento.
  const queue = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    if (!store) return;
    let alive = true;
    loadSecrets(store, localStorage)
      .then((r) => {
        if (!alive) return;
        setValues(r.values);
        if (r.fellBack) setFellBack(true);
      })
      .catch((e) => {
        console.warn("No se pudieron cargar los secretos.", e);
      })
      .finally(() => alive && setLoaded(true));
    return () => {
      alive = false;
    };
  }, [store]);

  const flush = useCallback(() => {
    if (!store) return;
    for (const t of timers.current.values()) clearTimeout(t);
    timers.current.clear();
    const entries = [...pending.current];
    pending.current.clear();
    for (const [name, value] of entries) {
      queue.current = queue.current.then(async () => {
        const r = await saveSecret(store, localStorage, name, value);
        if (r.fellBack) setFellBack(true);
        setDeleteFailed(r.deleteFailed === true);
      });
    }
  }, [store]);

  const set = useCallback(
    (name: SecretName, value: string) => {
      // Antes de cargar se ignora: evita pisar con vacío un valor que aún no llegó.
      if (!loaded) return;
      setValues((v) => ({ ...v, [name]: value }));
      pending.current.set(name, value);
      clearTimeout(timers.current.get(name));
      timers.current.set(name, setTimeout(flush, SAVE_DELAY_MS));
    },
    [loaded, flush],
  );

  // Guarda lo pendiente al cerrar la ventana o desmontar.
  useEffect(() => {
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [flush]);

  return { values, loaded, fellBack, deleteFailed, set, flush };
}

/**
 * Preferencias del usuario: ajustes en localStorage y claves en el almacén de secretos.
 * `hasLocalEngine` fuerza el modo nube cuando la plataforma no tiene motor local (web).
 * `secretStore` es `null` mientras la plataforma carga.
 */
export function useSettings(hasLocalEngine: boolean, secretStore: SecretStore | null) {
  const [language, setLanguage] = usePersisted(LANGUAGE_STORAGE, "auto");
  const [storedMode, setMode] = usePersisted(MODE_STORAGE, "local");
  const secrets = useSecrets(secretStore);
  const [cloudflareAccountId, setCloudflareAccountId] = usePersisted(CF_ACCOUNT_STORAGE, "");
  const [geminiConsentRaw, setGeminiConsentRaw] = usePersisted(GEMINI_CONSENT_STORAGE, "");
  // Historial activado por defecto; solo "0" lo apaga.
  const [saveHistoryRaw, setSaveHistoryRaw] = usePersisted(SAVE_HISTORY_STORAGE, "1");
  // Modelo elegido a mano; "" = nunca eligió (se usa el recomendado).
  const [chosenModel, setChosenModel] = usePersisted(MODEL_STORAGE, "");

  const mode: Mode = storedMode === "cloud" || !hasLocalEngine ? "cloud" : "local";

  return {
    language,
    setLanguage,
    mode,
    setMode: setMode as (m: Mode) => void,
    apiKey: secrets.values.groqApiKey,
    setApiKey: (v: string) => secrets.set("groqApiKey", v),
    cloudflareAccountId,
    setCloudflareAccountId,
    cloudflareToken: secrets.values.cloudflareToken,
    setCloudflareToken: (v: string) => secrets.set("cloudflareToken", v),
    geminiApiKey: secrets.values.geminiApiKey,
    setGeminiApiKey: (v: string) => secrets.set("geminiApiKey", v),
    /** Los secretos ya se leyeron del almacén (hasta entonces las claves están vacías). */
    secretsLoaded: secrets.loaded,
    /** Escribe ya los secretos pendientes (al perder el foco o cerrar Ajustes). */
    flushSecrets: secrets.flush,
    /** El almacén es el llavero del sistema (false en el navegador). */
    secretsSecure: secretStore?.secure ?? false,
    /** El almacén seguro falló y algún secreto está en localStorage sin cifrar. */
    secretsFellBack: secrets.fellBack,
    /** No se pudo borrar un código del almacén seguro: hay que avisar, no darlo por borrado. */
    secretsDeleteFailed: secrets.deleteFailed,
    geminiConsent: geminiConsentRaw === "1",
    setGeminiConsent: (v: boolean) => setGeminiConsentRaw(v ? "1" : ""),
    saveHistory: saveHistoryRaw !== "0",
    setSaveHistory: (v: boolean) => setSaveHistoryRaw(v ? "1" : "0"),
    chosenModel: chosenModel || null,
    setChosenModel,
  };
}

export type Settings = ReturnType<typeof useSettings>;
