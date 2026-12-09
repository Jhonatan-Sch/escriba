import { AuthError, FatalProviderError, RateLimitError, TransientError } from "../errors";
import { checkCredential, type KeyValidation } from "./validation";
import type { Provider, Segment, TranscriptionResult } from "../types";

const ENDPOINT = "https://api.groq.com/openai/v1/audio/transcriptions";
const ID = "groq";

export interface GroqOptions {
  apiKey: string;
  model?: string;
  fetchFn?: typeof fetch;
}

interface VerboseJson {
  text?: string;
  language?: string;
  segments?: { start: number; end: number; text: string }[];
}

/** Lee el mensaje de error del cuerpo JSON de Groq, con respaldo al status. */
async function errorMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: { message?: string } };
    if (body.error?.message) return body.error.message;
  } catch {
    // cuerpo no JSON
  }
  return `HTTP ${res.status}`;
}

/** Proveedor Groq (Whisper vía API compatible con OpenAI). */
export function createGroqProvider({
  apiKey,
  model = "whisper-large-v3-turbo",
  fetchFn = (...args) => fetch(...args),
}: GroqOptions): Provider {
  return {
    id: ID,
    capabilities: { timestamps: true, maxBytes: 25 * 1024 * 1024 },
    async transcribe(audio, { language, signal }): Promise<TranscriptionResult> {
      const form = new FormData();
      form.append("file", audio, "chunk.wav");
      form.append("model", model);
      form.append("response_format", "verbose_json");
      form.append("timestamp_granularities[]", "segment");
      if (language) form.append("language", language);
      form.append("temperature", "0");

      let res: Response;
      try {
        res = await fetchFn(ENDPOINT, {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}` },
          body: form,
          // Pausar o cancelar corta la petición en curso, sin esperar a que termine.
          signal,
        });
      } catch (e) {
        if (signal?.aborted) throw e;
        throw new TransientError(`Fallo de red: ${(e as Error).message}`, ID);
      }

      if (!res.ok) {
        const msg = await errorMessage(res);
        if (res.status === 429) {
          const raw = res.headers.get("retry-after");
          const n = raw === null ? NaN : Number(raw);
          throw new RateLimitError(msg, ID, Number.isFinite(n) && n >= 0 ? n : undefined);
        }
        if (res.status === 401 || res.status === 403) throw new AuthError(msg, ID);
        if (res.status >= 500) throw new TransientError(msg, ID);
        throw new FatalProviderError(msg, ID);
      }

      const data = (await res.json()) as VerboseJson;
      const segments: Segment[] = (data.segments ?? []).map((s) => ({
        start: s.start,
        end: s.end,
        text: s.text,
      }));
      return { segments, language: data.language, provider: ID };
    },
  };
}

/**
 * Comprueba un código de Groq listando los modelos: no gasta cuota de transcripción.
 * `fetchFn` es inyectable para las pruebas.
 */
export function validateGroqKey(
  apiKey: string,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<KeyValidation> {
  return checkCredential(
    fetchFn,
    "https://api.groq.com/openai/v1/models",
    { Authorization: `Bearer ${apiKey.trim()}` },
    (status) => status === 401 || status === 403,
  );
}
