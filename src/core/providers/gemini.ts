import { AuthError, FatalProviderError, RateLimitError, TransientError } from "../errors";
import type { Provider, TranscriptionResult } from "../types";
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

function prompt(language?: string): string {
  const lang = language
    ? `The audio is in the language with ISO 639-1 code "${language}".`
    : "Keep the original language of the audio.";
  return (
    "Transcribe this audio verbatim. Do not summarize, translate, or add comments. " +
    "Do not add timestamps or speaker labels. " +
    `${lang} Return only the transcribed text. If there is no speech, return an empty response.`
  );
}

/**
 * Proveedor Gemini (modelo Flash con nivel gratuito). No da marcas de tiempo: devuelve un
 * único segmento que abarca todo el trozo. Si el trozo no cabe en línea, usa la Files API.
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
            contents: [{ parts: [{ text: prompt(language) }, audioPart] }],
            generationConfig: { temperature: 0 },
          }),
          signal,
        });
        const data = (await res.json()) as GenerateResponse;
        const text = (data.candidates?.[0]?.content?.parts ?? [])
          .map((p) => p.text ?? "")
          .join("")
          .trim();
        if (!text && data.promptFeedback?.blockReason) {
          throw new FatalProviderError(
            `Gemini bloqueó la petición (${data.promptFeedback.blockReason})`,
            ID,
          );
        }
        const segments = text ? [{ start: 0, end: wavDurationSec(audio.size), text }] : [];
        return { segments, language, provider: ID, timestamps: false };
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
