import { AuthError, FatalProviderError, RateLimitError, TransientError } from "../errors";
import { checkCredential, type KeyValidation } from "./validation";
import type { Provider, Segment, TranscriptionResult } from "../types";
import { bytesToBase64 } from "./base64";

const ID = "gemini";
const BASE = "https://generativelanguage.googleapis.com";
/** Modelo Flash con nivel gratuito vigente (diciembre de 2026). */
export const GEMINI_DEFAULT_MODEL = "gemini-3.8-flash";

/**
 * Por encima de este tamaño el audio no va en línea: el límite de Google es de ~20 MB por
 * petición TOTAL y el base64 pesa un 33 % más. 14 MB de WAV ≈ 18,7 MB en base64.
 */
const INLINE_MAX_BYTES = 14 * 1024 * 1024;
/** Bytes por segundo del WAV de los trozos (PCM 16-bit, mono, 16 kHz) y cabecera. */
const WAV_BYTES_PER_SEC = 32000;
const WAV_HEADER_BYTES = 44;
const FILE_POLL_TRIES = 10;
const FILE_POLL_MS = 1000;

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export interface GeminiOptions {
  apiKey: string;
  model?: string;
  fetchFn?: typeof fetch;
  /** Espera inyectable (ms) para el sondeo del estado del archivo subido. */
  sleep?: (ms: number) => Promise<void>;
}

interface GeminiError {
  error?: {
    code?: number;
    message?: string;
    status?: string;
    details?: { "@type"?: string; retryDelay?: string }[];
  };
}

interface GeminiFile {
  name?: string;
  uri?: string;
  state?: string;
}

interface GenerateResponse {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
}

/** "34s" o "34.5s" -> segundos; undefined si no es un formato válido. */
function parseRetryDelay(raw: string | undefined): number | undefined {
  const m = /^(\d+(?:\.\d+)?)s$/.exec(raw ?? "");
  return m ? Number(m[1]) : undefined;
}

/** Convierte una respuesta de error de la API de Gemini en el error de proveedor adecuado. */
async function throwForStatus(res: Response): Promise<never> {
  let body: GeminiError = {};
  try {
    body = (await res.json()) as GeminiError;
  } catch {
    // cuerpo no JSON
  }
  const msg = body.error?.message ?? `HTTP ${res.status}`;
  if (res.status === 429) {
    const info = body.error?.details?.find((d) => d.retryDelay !== undefined);
    throw new RateLimitError(msg, ID, parseRetryDelay(info?.retryDelay));
  }
  if (res.status === 401 || res.status === 403) throw new AuthError(msg, ID);
  // Una clave inválida llega como 400 INVALID_ARGUMENT ("API key not valid").
  if (res.status === 400 && /api key|API_KEY_INVALID/i.test(`${msg} ${JSON.stringify(body)}`)) {
    throw new AuthError(msg, ID);
  }
  if (res.status >= 500) throw new TransientError(msg, ID);
  throw new FatalProviderError(msg, ID);
}

/** Duración (s) de un trozo WAV PCM 16-bit mono 16 kHz, a partir de su tamaño. */
function wavDurationSec(bytes: number): number {
  return Math.max(0, bytes - WAV_HEADER_BYTES) / WAV_BYTES_PER_SEC;
}

const PARAGRAPH_RULE =
  "Separate paragraphs with one blank line: start a new paragraph when the speaker changes " +
  "or when the topic changes. Do not add labels, headings, or anything that was not said.";

/** Prompt de texto plano (idioma ya conocido). */
function prompt(language: string): string {
  return (
    "Transcribe this audio verbatim. Do not summarize, translate, or add comments. " +
    "Do not add timestamps or speaker labels. " +
    PARAGRAPH_RULE +
    " " +
    `The audio is in the language with ISO 639-1 code "${language}". ` +
    "Return only the transcribed text. If there is no speech, return an empty response."
  );
}

/** Prompt para idioma automático: la respuesta es JSON { language, text }. */
function promptWithLanguage(): string {
  return (
    "Transcribe this audio verbatim. Do not summarize, translate, or add comments. " +
    "Do not add timestamps or speaker labels. Keep the original language of the audio. " +
    'Return JSON with "language" (the ISO 639-1 code of the spoken language, e.g. "es") and ' +
    '"text" (the transcription). In "text", separate paragraphs with a blank line ("\n\n"): ' +
    "start a new paragraph when the speaker changes or when the topic changes. " +
    "Do not add labels, headings, or anything that was not said. " +
    'If there is no speech, return an empty "text".'
  );
}

const LANGUAGE_SCHEMA = {
  type: "OBJECT",
  properties: { language: { type: "STRING" }, text: { type: "STRING" } },
  required: ["language", "text"],
};

/** Interpreta la respuesta JSON { language, text }; null si no tiene esa forma. */
function parseStructured(raw: string): { language?: string; text: string } | null {
  try {
    const o = JSON.parse(raw) as { language?: unknown; text?: unknown } | null;
    if (!o || typeof o !== "object" || typeof o.text !== "string") return null;
    const lang =
      typeof o.language === "string" && /^[a-z]{2,3}$/i.test(o.language.trim())
        ? o.language.trim().toLowerCase()
        : undefined;
    return { language: lang, text: o.text };
  } catch {
    return null;
  }
}

/**
 * Parte el texto en párrafos (líneas en blanco) y reparte los tiempos del trozo en
 * proporción a la longitud de cada uno. Los tiempos no son fiables, pero son continuos.
 */
export function splitParagraphs(text: string, durationSec: number): Segment[] {
  const paras = text
    .split(/\r?\n\s*\r?\n/)
    .map((t) => t.trim())
    .filter(Boolean);
  const total = paras.reduce((n, t) => n + t.length, 0);
  let acc = 0;
  return paras.map((t) => {
    const start = (acc / total) * durationSec;
    acc += t.length;
    return { start, end: (acc / total) * durationSec, text: t, paragraphStart: true };
  });
}

/**
 * Proveedor Gemini (modelo Flash con nivel gratuito). Sin tiempos fiables: devuelve un segmento
 * por párrafo, con tiempos repartidos por longitud dentro del trozo. Si el trozo no cabe en línea, usa la Files API.
 */
export function createGeminiProvider({
  apiKey,
  model = GEMINI_DEFAULT_MODEL,
  fetchFn = (...args) => fetch(...args),
  sleep = defaultSleep,
}: GeminiOptions): Provider {
  const auth = { "x-goog-api-key": apiKey };

  async function call(url: string, init: RequestInit): Promise<Response> {
    let res: Response;
    try {
      res = await fetchFn(url, init);
    } catch (e) {
      if (init.signal?.aborted) throw e;
      throw new TransientError(`Fallo de red: ${(e as Error).message}`, ID);
    }
    if (!res.ok) await throwForStatus(res);
    return res;
  }

  /** Sube el trozo con la Files API (subida reanudable) y devuelve el archivo. */
  async function upload(audio: Blob, signal?: AbortSignal): Promise<GeminiFile> {
    const start = await call(`${BASE}/upload/v1beta/files`, {
      method: "POST",
      headers: {
        ...auth,
        "Content-Type": "application/json",
        "X-Goog-Upload-Protocol": "resumable",
        "X-Goog-Upload-Command": "start",
        "X-Goog-Upload-Header-Content-Length": String(audio.size),
        "X-Goog-Upload-Header-Content-Type": "audio/wav",
      },
      body: JSON.stringify({ file: { display_name: "chunk.wav" } }),
      signal,
    });
    const uploadUrl = start.headers.get("x-goog-upload-url");
    if (!uploadUrl) throw new FatalProviderError("Gemini no devolvió la URL de subida", ID);
    const done = await call(uploadUrl, {
      method: "POST",
      headers: {
        ...auth,
        "X-Goog-Upload-Offset": "0",
        "X-Goog-Upload-Command": "upload, finalize",
      },
      body: audio,
      signal,
    });
    let file = ((await done.json()) as { file?: GeminiFile }).file;
    // El audio suele quedar listo al instante; si no, se espera a que deje de procesarse.
    for (let i = 0; file?.state === "PROCESSING" && file.name && i < FILE_POLL_TRIES; i++) {
      await sleep(FILE_POLL_MS);
      const r = await call(`${BASE}/v1beta/${file.name}`, { headers: auth, signal });
      file = (await r.json()) as GeminiFile;
    }
    if (!file?.uri || file.state === "FAILED") {
      throw new FatalProviderError("Gemini no pudo procesar el audio subido", ID);
    }
    return file;
  }

  return {
    id: ID,
    // Con la Files API el límite es de 2 GB; basta con admitir trozos de ~19,2 MB.
    capabilities: { timestamps: false, maxBytes: 25 * 1024 * 1024 },
    async transcribe(audio, { language, signal }): Promise<TranscriptionResult> {
      let uploaded: GeminiFile | undefined;
      try {
        const audioPart =
          audio.size <= INLINE_MAX_BYTES
            ? {
                inline_data: {
                  mime_type: "audio/wav",
                  data: bytesToBase64(new Uint8Array(await audio.arrayBuffer())),
                },
              }
            : {
                file_data: {
                  mime_type: "audio/wav",
                  file_uri: (uploaded = await upload(audio, signal)).uri,
                },
              };

        const res = await call(`${BASE}/v1beta/models/${model}:generateContent`, {
          method: "POST",
          headers: { ...auth, "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              { parts: [{ text: language ? prompt(language) : promptWithLanguage() }, audioPart] },
            ],
            // Con idioma automático se pide JSON { language, text } para separar el idioma.
            generationConfig: language
              ? { temperature: 0 }
              : {
                  temperature: 0,
                  responseMimeType: "application/json",
                  responseSchema: LANGUAGE_SCHEMA,
                },
          }),
          signal,
        });
        const data = (await res.json()) as GenerateResponse;
        const raw = (data.candidates?.[0]?.content?.parts ?? [])
          .map((p) => p.text ?? "")
          .join("")
          .trim();
        // Con idioma automático se espera JSON; si no se entiende, se usa como texto plano.
        const structured = language ? null : parseStructured(raw);
        const text = structured ? structured.text.trim() : raw;
        if (!text && data.promptFeedback?.blockReason) {
          throw new FatalProviderError(
            `Gemini bloqueó la petición (${data.promptFeedback.blockReason})`,
            ID,
          );
        }
        const segments = text ? splitParagraphs(text, wavDurationSec(audio.size)) : [];
        return {
          segments,
          language: language ?? structured?.language,
          provider: ID,
          timestamps: false,
        };
      } finally {
        // El archivo subido se borra en cuanto se usa (mejor esfuerzo; caduca solo a las 48 h).
        if (uploaded?.name) {
          try {
            await fetchFn(`${BASE}/v1beta/${uploaded.name}`, { method: "DELETE", headers: auth });
          } catch {
            // sin importancia
          }
        }
      }
    },
  };
}

/**
 * Comprueba una clave de Gemini pidiendo un modelo de la lista: no gasta cuota de
 * transcripción. Una clave inválida llega como 400 ("API key not valid") o 401/403.
 */
export function validateGemini(
  apiKey: string,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<KeyValidation> {
  return checkCredential(
    fetchFn,
    `${BASE}/v1beta/models?pageSize=1`,
    { "x-goog-api-key": apiKey.trim() },
    (status, body) =>
      status === 401 || status === 403 || (status === 400 && /api key|API_KEY_INVALID/i.test(body)),
  );
}
