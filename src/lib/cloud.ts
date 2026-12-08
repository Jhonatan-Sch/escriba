/** Credenciales de los servicios en la nube, tal como las guarda `useSettings`. */
export interface CloudCredentials {
  apiKey: string;
  cloudflareAccountId: string;
  cloudflareToken: string;
  geminiApiKey: string;
  /** El usuario aceptó que Google puede usar el audio con el nivel gratuito. */
  geminiConsent: boolean;
}

/** Qué servicios en la nube se añaden a la cadena del router. */
export interface EnabledCloud {
  groq: boolean;
  /** Requiere un `fetch` sin CORS (solo escritorio). */
  cloudflare: boolean;
  /** Requiere la clave y haber aceptado el aviso de privacidad. */
  gemini: boolean;
  any: boolean;
}

export function enabledCloud(c: CloudCredentials, hasHttpFetch: boolean): EnabledCloud {
  const groq = c.apiKey.trim() !== "";
  const cloudflare =
    hasHttpFetch && c.cloudflareAccountId.trim() !== "" && c.cloudflareToken.trim() !== "";
  const gemini = c.geminiApiKey.trim() !== "" && c.geminiConsent;
  return { groq, cloudflare, gemini, any: groq || cloudflare || gemini };
}
