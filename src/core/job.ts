import { planChunks, planChunksAtSilences } from "./chunker";
import { AuthError, FatalProviderError, RateLimitError, TransientError } from "./errors";
import { mergeChunks } from "./merger";
import type { ChunkPlan } from "./chunker";
import type { AudioSource, Provider, Segment, TranscriptionResult } from "./types";

/** Se lanza cuando el trabajo se cancela mediante `signal`. */
export class JobAbortedError extends Error {
  constructor() {
    super("Transcripción cancelada");
    this.name = "JobAbortedError";
  }
}

export interface JobProgress {
  completedChunks: number;
  totalChunks: number;
  currentChunk: number;
  status: "transcribing" | "waiting" | "retrying";
  waitSec?: number;
  /** Progreso dentro del trozo actual (0..1), si el proveedor lo informa. */
  chunkFraction?: number;
}

export interface JobOptions {
  source: AudioSource;
  provider: Provider;
  language?: string;
  chunkSec?: number;
  overlapSec?: number;
  onProgress?: (p: JobProgress) => void;
  signal?: AbortSignal;
  /** Plan de trozos ya calculado (al reanudar): evita replanificar y que cambien los cortes. */
  plans?: ChunkPlan[];
  /** Resultados de los trozos ya terminados, por índice (al reanudar). No se vuelven a pedir. */
  completed?: Record<number, TranscriptionResult>;
  /**
   * Se llama tras terminar CADA trozo, para que la capa de arriba guarde el avance.
   * Recibe el plan completo para poder persistirlo junto con los resultados.
   */
  onChunkDone?: (index: number, result: TranscriptionResult, plans: ChunkPlan[]) => void;
  /** Espera inyectable (ms); por defecto setTimeout. */
  sleep?: (ms: number) => Promise<void>;
}

export interface JobResult {
  segments: Segment[];
  chunks: { index: number; start: number; end: number; provider: string }[];
  language?: string;
  /** true si algún trozo vino de un proveedor sin marcas de tiempo (SRT/VTT no serían precisos). */
  withoutTimestamps: boolean;
}

const MAX_RETRIES = 3;
const MAX_RATE_LIMIT_WAIT_SEC = 60;

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Planifica los trozos: en silencios (sin solape) si la fuente ofrece perfil de energía;
 * si no lo ofrece o falla, a intervalos fijos con solape.
 */
async function planFor(
  source: AudioSource,
  chunkSec?: number,
  overlapSec?: number,
): Promise<ChunkPlan[]> {
  if (source.energyProfile) {
    try {
      const profile = await source.energyProfile();
      return planChunksAtSilences(source.durationSec, profile, { chunkSec });
    } catch {
      // Sin perfil utilizable: se usa el plan de intervalos fijos.
    }
  }
  return planChunks(source.durationSec, { chunkSec, overlapSec });
}

/** Transcribe una fuente de audio por trozos, con reintentos, y une el resultado. */
export async function runJob(opts: JobOptions): Promise<JobResult> {
  const { source, provider, language, onProgress, signal, sleep = defaultSleep } = opts;
  const plans = opts.plans ?? (await planFor(source, opts.chunkSec, opts.overlapSec));
  const total = plans.length;
  const checkAbort = () => {
    if (signal?.aborted) throw new JobAbortedError();
  };
  const wait = async (ms: number) => {
    checkAbort();
    await sleep(ms);
    checkAbort();
  };

  // Trozos terminados por índice (los reanudados y los nuevos). El merge usa siempre todos,
  // en orden de plan, así que el resultado no depende de si hubo interrupciones.
  const doneByIndex = new Map<number, { plan: ChunkPlan; result: TranscriptionResult }>();
  for (const plan of plans) {
    const prev = opts.completed?.[plan.index];
    if (prev) doneByIndex.set(plan.index, { plan, result: prev });
  }

  for (const plan of plans) {
    checkAbort();
    if (doneByIndex.has(plan.index)) continue;
    const progress = (status: JobProgress["status"], waitSec?: number, chunkFraction?: number) =>
      onProgress?.({
        completedChunks: doneByIndex.size,
        totalChunks: total,
        currentChunk: plan.index,
        status,
        ...(waitSec !== undefined ? { waitSec } : {}),
        ...(chunkFraction !== undefined ? { chunkFraction } : {}),
      });

    const blob = await source.readChunk(plan.start, plan.end);
    if (blob.size > provider.capabilities.maxBytes) {
      throw new FatalProviderError(
        `El trozo ${plan.index} pesa ${blob.size} bytes y supera el máximo de ${provider.capabilities.maxBytes} bytes de ${provider.id}`,
        provider.id,
      );
    }

    let transientTries = 0;
    let rateTries = 0;
    for (;;) {
      checkAbort();
      progress("transcribing");
      try {
        const result = await provider.transcribe(blob, {
          language,
          signal,
          onProgress: (f) => progress("transcribing", undefined, Math.min(1, Math.max(0, f))),
        });
        doneByIndex.set(plan.index, { plan, result });
        opts.onChunkDone?.(plan.index, result, plans);
        break;
      } catch (e) {
        if (e instanceof AuthError || e instanceof FatalProviderError) throw e;
        if (e instanceof RateLimitError) {
          const sec = e.retryAfterSec;
          if (sec === undefined || sec > MAX_RATE_LIMIT_WAIT_SEC || rateTries >= MAX_RETRIES)
            throw e;
          rateTries++;
          progress("waiting", sec);
          await wait(sec * 1000);
        } else if (e instanceof TransientError) {
          if (transientTries >= MAX_RETRIES) throw e;
          const sec = 2 ** transientTries;
          transientTries++;
          progress("retrying", sec);
          await wait(sec * 1000);
        } else {
          throw e;
        }
      }
    }
  }

  const done = plans.flatMap((p) => doneByIndex.get(p.index) ?? []);
  const detected = done.find(({ result }) => result.language)?.result.language;
  return {
    segments: mergeChunks(done),
    chunks: done.map(({ plan, result }) => ({
      index: plan.index,
      start: plan.start,
      end: plan.end,
      provider: result.provider,
    })),
    language: language ?? detected,
    withoutTimestamps: done.some(({ result }) => result.timestamps === false),
  };
}
