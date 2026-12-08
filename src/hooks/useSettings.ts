import { useCallback, useState } from "react";

/** Dónde se transcribe: en este equipo o en la nube. */
export type Mode = "local" | "cloud";

// Claves existentes: no cambiar, para no perder los datos de quien ya usa la app.
const KEY_STORAGE = "escriba.groqApiKey";
const MODEL_STORAGE = "escriba.localModel";
const MODE_STORAGE = "escriba.mode";
const LANGUAGE_STORAGE = "escriba.language";
const CF_ACCOUNT_STORAGE = "escriba.cloudflareAccountId";
const CF_TOKEN_STORAGE = "escriba.cloudflareToken";
const GEMINI_KEY_STORAGE = "escriba.geminiApiKey";
const GEMINI_CONSENT_STORAGE = "escriba.geminiConsent";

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

/**
 * Preferencias del usuario, guardadas en localStorage.
 * `hasLocalEngine` fuerza el modo nube cuando la plataforma no tiene motor local (web).
 */
export function useSettings(hasLocalEngine: boolean) {
  const [language, setLanguage] = usePersisted(LANGUAGE_STORAGE, "auto");
  const [storedMode, setMode] = usePersisted(MODE_STORAGE, "local");
  const [apiKey, setApiKey] = usePersisted(KEY_STORAGE, "");
  const [cloudflareAccountId, setCloudflareAccountId] = usePersisted(CF_ACCOUNT_STORAGE, "");
  const [cloudflareToken, setCloudflareToken] = usePersisted(CF_TOKEN_STORAGE, "");
  const [geminiApiKey, setGeminiApiKey] = usePersisted(GEMINI_KEY_STORAGE, "");
  const [geminiConsentRaw, setGeminiConsentRaw] = usePersisted(GEMINI_CONSENT_STORAGE, "");
  // Modelo elegido a mano; "" = nunca eligió (se usa el recomendado).
  const [chosenModel, setChosenModel] = usePersisted(MODEL_STORAGE, "");

  const mode: Mode = storedMode === "cloud" || !hasLocalEngine ? "cloud" : "local";

  return {
    language,
    setLanguage,
    mode,
    setMode: setMode as (m: Mode) => void,
    apiKey,
    setApiKey,
    cloudflareAccountId,
    setCloudflareAccountId,
    cloudflareToken,
    setCloudflareToken,
    geminiApiKey,
    setGeminiApiKey,
    geminiConsent: geminiConsentRaw === "1",
    setGeminiConsent: (v: boolean) => setGeminiConsentRaw(v ? "1" : ""),
    chosenModel: chosenModel || null,
    setChosenModel,
  };
}

export type Settings = ReturnType<typeof useSettings>;
