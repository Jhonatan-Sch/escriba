import { AuthError, FatalProviderError, RateLimitError, TransientError } from "../errors";
import { checkCredential, type KeyValidation } from "./validation";
import type { Provider, Segment, TranscriptionResult } from "../types";
import { bytesToBase64 } from "./base64";

const ID = "cloudflare";
const MODEL = "@cf/openai/whisper-large-v3-turbo";

export interface CloudflareOptions {
  accountId: string;
  apiToken: string;
  /**
   * `fetch` sin restricciones CORS (api.cloudflare.com no admite peticiones desde el
   * navegador); en escritorio lo da la plataforma.
   */
  fetchFn?: typeof fetch;
  /** Reloj inyectable (ms desde epoch) para calcular la espera hasta las 00:00 UTC. */
  now?: () => number;
}

interface CfResponse {
  success?: boolean;
  errors?: { code?: number; message?: string }[];
  result?: CfResult;
  // Algunas respuestas de `run` pueden venir sin envoltorio.
  text?: string;
  segments?: CfSegment[];
  transcription_info?: { language?: string };
}
interface CfSegment {
  start: number;
  end: number;
  text: string;
}
interface CfResult {
  text?: string;
  segments?: CfSegment[];
  transcription_info?: { language?: string };
}

/** Código de error de Cloudflare cuando se agota la cuota diaria gratuita de Neurons. */
const DAILY_QUOTA_CODE = 3036;

/** Segundos que faltan hasta las próximas 00:00 UTC (cuando se reinicia la cuota diaria). */
export function secondsUntilNextUtcMidnight(nowMs: number): number {
  const d = new Date(nowMs);
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  return Math.max(1, Math.ceil((next - nowMs) / 1000));
}

/** Proveedor Cloudflare Workers AI (Whisper large-v3-turbo vía REST). */
export function createCloudflareProvider({
  accountId,
  apiToken,
  fetchFn = (...args) => fetch(...args),
  now = Date.now,
}: CloudflareOptions): Provider {
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(
    accountId,
  )}/ai/run/${MODEL}`;

  return {
    id: ID,
    // Cloudflare no documenta un tamaño máximo; 20 MiB deja pasar los trozos de 600 s (~19,2 MB).
    capabilities: { timestamps: true, maxBytes: 20 * 1024 * 1024 },
    async transcribe(audio, { language, signal }): Promise<TranscriptionResult> {
      const body: Record<string, unknown> = {
        audio: bytesToBase64(new Uint8Array(await audio.arrayBuffer())),
        task: "transcribe",
      };
      if (language) body.language = language;

      let res: Response;
      try {
        res = await fetchFn(endpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
          signal,
        });
      } catch (e) {
        if (signal?.aborted) throw e;
        throw new TransientError(`Fallo de red: ${(e as Error).message}`, ID);
      }

      let data: CfResponse = {};
      try {
        data = (await res.json()) as CfResponse;
      } catch {
        // cuerpo no JSON
      }

      if (!res.ok || data.success === false) {
        const first = data.errors?.[0];
        const msg = first?.message ?? `HTTP ${res.status}`;
        if (first?.code === DAILY_QUOTA_CODE) {
          throw new RateLimitError(msg, ID, secondsUntilNextUtcMidnight(now()));
        }
        if (res.status === 429) {
          const raw = res.headers.get("retry-after");
          const n = raw === null ? NaN : Number(raw);
          throw new RateLimitError(msg, ID, Number.isFinite(n) && n >= 0 ? n : undefined);
        }
        if (res.status === 401 || res.status === 403) throw new AuthError(msg, ID);
        if (res.status >= 500) throw new TransientError(msg, ID);
        throw new FatalProviderError(msg, ID);
      }

      const r: CfResult = data.result ?? data;
      const segments: Segment[] = (r.segments ?? []).map((s) => ({
        start: s.start,
        end: s.end,
        text: s.text,
      }));
      // Sin segmentos pero con texto: un único tramo que abarca el trozo no es fiable aquí,
      // así que se usa el texto completo con tiempos 0..0 solo si no hay nada mejor.
      if (segments.length === 0 && r.text?.trim()) {
        segments.push({ start: 0, end: 0, text: r.text });
      }
      return { segments, language: r.transcription_info?.language, provider: ID };
    },
  };
}

/**
 * Comprueba a la vez el token y el ID de cuenta de Cloudflare buscando un modelo de Workers
 * AI (`GET /accounts/{id}/ai/models/search?per_page=1`): no ejecuta ningún modelo ni gasta
 * Neurons. El token que crea el botón "Create a Workers AI API Token" tiene el permiso de
 * lectura de Workers AI que este endpoint exige. Un ID de cuenta ajeno o mal escrito
 * responde 404 (o 403), y un token incorrecto 401/403. Fuente:
 * https://developers.cloudflare.com/api/resources/ai/subresources/models/methods/list/
 */
export function validateCloudflare(
  accountId: string,
  apiToken: string,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<KeyValidation> {
  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(
    accountId.trim(),
  )}/ai/models/search?per_page=1`;
  return checkCredential(
    fetchFn,
    url,
    { Authorization: `Bearer ${apiToken.trim()}` },
    (status) => status === 401 || status === 403 || status === 404,
  );
}
