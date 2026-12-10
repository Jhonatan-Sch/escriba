import { useCallback, useEffect, useRef, useState } from "react";
import {
  JobAbortedError,
  createCloudflareProvider,
  createGeminiProvider,
  createGroqProvider,
  createRouter,
  estimateSeconds,
  runJob,
  PdfUnsupportedTextError,
  toDocx,
  toParagraphs,
  toPdf,
  toSrt,
  toTxt,
  toVtt,
  type Backend,
  type JobProgress,
  type JobResult,
  type Provider,
  type Segment,
} from "@/core";
import { enabledCloud } from "@/lib/cloud";
import { createLocalStorageCooldownStore } from "@/lib/cooldowns";
import {
  AudioReadError,
  describeError,
  describeRouterEvent,
  formatAudioLength,
  overallFraction,
  remainingSeconds,
} from "@/lib/messages";
import {
  addHistoryEntry,
  clearActiveJob,
  clearHistory,
  deleteHistoryEntry,
  durationMatches,
  fileMatchesJob,
  fingerprintMatches,
  loadActiveJob,
  loadHistory,
  newJobId,
  saveActiveJob,
  type ActiveJob,
  type HistoryEntry,
} from "@/lib/jobStore";
import { languageName } from "@/lib/languages";
import { includeLocalProvider } from "@/lib/localSupport";
import { loadPdfFonts } from "@/lib/pdfFonts";
import { loadRtf, saveRtf } from "@/lib/rtf";
import type { FileRef, Platform } from "@/platform";
import type { LocalModels } from "./useLocalModels";
import type { Settings } from "./useSettings";

/**
 * Solo en desarrollo: `localStorage["escriba.debug.chunkSec"] = "60"` fuerza trozos más cortos
 * para probar pausar y reanudar sin esperar. En producción no hace nada.
 */
function debugChunkSec(): { chunkSec?: number } {
  if (!import.meta.env.DEV) return {};
  try {
    const n = Number(localStorage.getItem("escriba.debug.chunkSec"));
    return Number.isFinite(n) && n >= 20 ? { chunkSec: n } : {};
  } catch {
    return {};
  }
}

/** Modelos ya usados en esta sesión de la app (el motor los tiene cargados y "en caliente"). */
const warmModels = new Set<string>();

/** Cuotas agotadas, recordadas entre transcripciones y reinicios. */
const cooldowns = createLocalStorageCooldownStore();

/** Formatos en los que se puede guardar la transcripción. */
export type ExportKind = "txt" | "docx" | "pdf" | "srt" | "vtt";

const EXPORT_FILTERS: Record<ExportKind, { name: string; extensions: string[] }> = {
  txt: { name: "Texto", extensions: ["txt"] },
  docx: { name: "Documento de Word", extensions: ["docx"] },
  pdf: { name: "PDF", extensions: ["pdf"] },
  srt: { name: "Subtítulos SRT", extensions: ["srt"] },
  vtt: { name: "Subtítulos WebVTT", extensions: ["vtt"] },
};

export type Phase = "idle" | "preparing" | "transcribing";

export interface TranscriptionOutput {
  text: string;
  srt: string;
  vtt: string;
  /** Texto agrupado en párrafos (para DOCX y PDF). */
  paragraphs: string[];
  language?: string;
  /** Duración del audio, en segundos. */
  durationSec: number;
  /** Tiempo que tardó la transcripción, en segundos. */
  elapsedSec: number;
  baseName: string;
  /** Cuándo se transcribió (ms desde 1970), para la fecha de los documentos exportados. */
  createdAt: number;
  /** Qué proveedor transcribió cada trozo (para informar quién lo hizo). */
  chunks: { provider: string }[];
  /** Algún trozo vino de un servicio sin tiempos: SRT y VTT no serían precisos. */
  withoutTimestamps: boolean;
}

/** Datos de una transcripción terminada, de los que se regeneran todas las exportaciones. */
interface OutputData {
  segments: Segment[];
  language?: string | null;
  durationSec: number;
  elapsedSec: number;
  fileName: string;
  createdAt: number;
  chunks: { provider: string }[];
  withoutTimestamps: boolean;
}

function buildOutput(d: OutputData): TranscriptionOutput {
  return {
    text: toTxt(d.segments),
    srt: toSrt(d.segments),
    vtt: toVtt(d.segments),
    paragraphs: toParagraphs(d.segments),
    language: d.language ?? undefined,
    durationSec: d.durationSec,
    elapsedSec: d.elapsedSec,
    baseName: d.fileName.replace(/\.[^.]+$/, "") || "transcripcion",
    createdAt: d.createdAt,
    chunks: d.chunks.map((c) => ({ provider: c.provider })),
    withoutTimestamps: d.withoutTimestamps,
  };
}

/** El archivo vuelto a abrir no corresponde al trabajo a medias (dura distinto). */
class ResumeMismatchError extends Error {}

/**
 * Flujo completo: archivo → preparar audio → transcribir → resultado.
 * Incluye pausa y reanudación (el avance se guarda tras cada trozo), historial, tiempo restante y la medición de velocidad (RTF) en frío/caliente.
 */
export function useTranscription(
  platform: Platform | null,
  settings: Settings,
  local: LocalModels,
  canStart: boolean,
) {
  const { mode, language, apiKey, cloudflareAccountId, cloudflareToken } = settings;
  const { geminiApiKey, geminiConsent, saveHistory } = settings;
  const { activeModel, activeReady, backend, hardware, refreshEngineInfo, notifyRtfSaved } = local;
  // Sin soporte de procesador se trata como si la plataforma no tuviera motor local.
  const localEngine = local.supported ? platform?.localEngine : undefined;
  const httpFetch = platform?.httpFetch;

  const [file, setFile] = useState<FileRef | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [prepareProgress, setPrepareProgress] = useState(0);
  const [jobProgress, setJobProgress] = useState<JobProgress | null>(null);
  const [output, setOutput] = useState<TranscriptionOutput | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cancelled, setCancelled] = useState(false);
  /** Pantalla breve de "cancelada" que vuelve sola al inicio, sin pedir otro clic. */
  const [justCancelled, setJustCancelled] = useState(false);
  useEffect(() => {
    if (!justCancelled) return;
    const t = setTimeout(() => setJustCancelled(false), 2000);
    return () => clearTimeout(t);
  }, [justCancelled]);
  const [notice, setNotice] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  // Trabajo a medias guardado (uno solo) y su espejo en un ref para usarlo en callbacks.
  const [pending, setPendingState] = useState<ActiveJob | null>(null);
  const pendingRef = useRef<ActiveJob | null>(null);
  const activeIdRef = useRef<string | null>(null);
  // Se pidió cancelar (y no solo pausar): al detenerse el trabajo se descarta lo guardado.
  const cancelRequestedRef = useRef(false);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  // Al reanudar: hace falta volver a elegir el archivo, y por qué.
  const [resumeNeedsFile, setResumeNeedsFile] = useState(false);
  const [resumeMessage, setResumeMessage] = useState<string | null>(null);
  const setPending = useCallback((job: ActiveJob | null) => {
    pendingRef.current = job;
    setPendingState(job);
  }, []);
  // Inicio de la fase de transcripción (ms) y duración del audio, para el tiempo restante.
  const [transcribeStart, setTranscribeStart] = useState<{
    at: number;
    durationSec: number;
    /** Fracción ya hecha al empezar (al reanudar): el tiempo restante cuenta solo lo nuevo. */
    base: number;
  } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // Al abrir la app: trabajo a medias e historial guardados.
  useEffect(() => {
    if (!platform) return;
    let alive = true;
    Promise.all([loadActiveJob(platform.storage), loadHistory(platform.storage)])
      .then(([job, entries]) => {
        if (!alive) return;
        setPending(job);
        setHistory(entries);
      })
      .catch((e) => console.warn("[escriba] no se pudo leer lo guardado:", e));
    return () => {
      alive = false;
    };
  }, [platform, setPending]);

  const selectFile = useCallback((f: FileRef) => {
    if (abortRef.current) return;
    setFile(f);
    setOutput(null);
    setError(null);
    setCancelled(false);
    setJustCancelled(false);
    setActionError(null);
  }, []);

  const pickFile = useCallback(async () => {
    if (!platform || abortRef.current) return;
    try {
      const picked = await platform.pickAudioFile();
      if (picked) selectFile(picked);
    } catch {
      setError("No pudimos abrir el selector de archivos.");
    }
  }, [platform, selectFile]);

  /** Vuelve a la pantalla de inicio (sin archivo ni resultado). */
  const reset = useCallback(() => {
    if (abortRef.current) return;
    setFile(null);
    setOutput(null);
    setError(null);
    setCancelled(false);
    setActionError(null);
  }, []);

  /** Cierra un error o aviso de cancelación, conservando el archivo elegido. */
  const dismissMessage = useCallback(() => {
    setError(null);
    setCancelled(false);
    setActionError(null);
  }, []);

  /**
   * Transcribe `file`. Con `resume` continúa ese trabajo (mismo plan, trozos ya hechos);
   * sin él empieza uno nuevo y descarta el que hubiera a medias.
   */
  const run = useCallback(
    async (file: FileRef, resume: ActiveJob | null) => {
      if (!platform || !canStart || abortRef.current) return;
      const controller = new AbortController();
      abortRef.current = controller;
      cancelRequestedRef.current = false;
      // Desde el principio: si se cancela durante "Preparando", se borra el trabajo correcto
      // (el reanudado) y no uno obsoleto. Un trabajo nuevo recibe su id al abrir el audio.
      activeIdRef.current = resume?.id ?? null;
      setFile(file);
      setResumeNeedsFile(false);
      setResumeMessage(null);
      setError(null);
      setCancelled(false);
      setActionError(null);
      setOutput(null);
      setNotice(null);
      setJobProgress(null);
      setPrepareProgress(0);
      setPhase("preparing");
      let source: Awaited<ReturnType<Platform["openAudio"]>> | null = null;
      // Escrituras del avance, en orden; no se esperan durante la transcripción, solo al terminar.
      let saveQueue: Promise<void> = Promise.resolve();
      // El trabajo terminó con resultado: si se pidió cancelar justo entonces, manda el resultado.
      let succeeded = false;
      try {
        try {
          source = await platform.openAudio(file, (f) =>
            setPrepareProgress(Math.min(1, Math.max(0, f))),
          );
        } catch (e) {
          throw new AudioReadError(e);
        }
        if (controller.signal.aborted) throw new JobAbortedError();
        if (resume && !durationMatches(resume.durationSec, source.durationSec)) {
          throw new ResumeMismatchError();
        }
        // El archivo nuevo se abrió bien: ahora sí se descarta el trabajo anterior a medias.
        // (Si fallara al abrir o se cancelara antes, la tarjeta de reanudar sigue ahí.)
        if (!resume && pendingRef.current) {
          const old = pendingRef.current;
          setPending(null);
          await clearActiveJob(platform.storage, old.id).catch((e) =>
            console.warn("[escriba] no se pudo descartar el trabajo anterior:", e),
          );
        }
        // Trabajo persistido: el de antes al reanudar, o uno nuevo (con la huella del archivo).
        let active: ActiveJob;
        if (resume) {
          active = resume;
        } else {
          const fingerprint = await platform.fingerprintOf(file).catch(() => null);
          const now = Date.now();
          active = {
            version: 1,
            id: newJobId(),
            fileName: file.name,
            source: file.kind === "path" ? file.path : null,
            fingerprint,
            durationSec: source.durationSec,
            language,
            plans: [],
            completed: {},
            createdAt: now,
            updatedAt: now,
          };
        }
        activeIdRef.current = active.id;
        const savedCount = Object.keys(active.completed).length;
        setPhase("transcribing");
        const startedAt = Date.now();
        setTranscribeStart({
          at: startedAt,
          durationSec: source.durationSec,
          base: active.plans.length > 0 ? savedCount / active.plans.length : 0,
        });
        setNow(startedAt);
        // El primer uso de un modelo en la sesión es "en frío": incluye cargar el modelo y,
        // en GPU, preparar los shaders (hasta ~5x más lento). Esa medida no representa la
        // velocidad real, así que en frío solo medimos desde que termina el primer trozo.
        const warm = warmModels.has(activeModel);
        let firstChunkDoneAt: number | null = null;
        // Modo local: solo el equipo (el audio nunca sale). Modo nube: servicio en la nube y,
        // si está listo, el equipo como último recurso.
        const providers: Provider[] = [];
        if (mode === "cloud") {
          const cloud = enabledCloud(
            { apiKey, cloudflareAccountId, cloudflareToken, geminiApiKey, geminiConsent },
            httpFetch !== undefined,
          );
          if (cloud.groq) providers.push(createGroqProvider({ apiKey: apiKey.trim() }));
          if (cloud.cloudflare && httpFetch) {
            providers.push(
              createCloudflareProvider({
                accountId: cloudflareAccountId.trim(),
                apiToken: cloudflareToken.trim(),
                fetchFn: httpFetch,
              }),
            );
          }
          if (cloud.gemini) {
            // En escritorio sale por Rust: la subida de archivos lee una cabecera de respuesta
            // (x-goog-upload-url) que el navegador solo ve si Google la expone por CORS.
            providers.push(
              createGeminiProvider({
                apiKey: geminiApiKey.trim(),
                ...(httpFetch ? { fetchFn: httpFetch } : {}),
              }),
            );
          }
        }
        if (
          localEngine &&
          includeLocalProvider({ hasLocalEngine: true, supported: true, mode, activeReady })
        ) {
          providers.push(localEngine.createProvider(activeModel));
        }
        console.info(
          "[escriba] cadena:",
          providers.map((p) => p.id),
          { mode, activeModel, activeReady },
        );
        const router = createRouter({
          providers,
          // El formato de exportación se elige después: no se descartan proveedores sin tiempos
          // (Gemini). Si alguno interviene, el resultado desactiva SRT/VTT (withoutTimestamps).
          requireTimestamps: false,
          cooldowns,
          onEvent: (e) => {
            // Rastro técnico en la consola (F12) para diagnosticar la cadena.
            console.info("[escriba] router:", e);
            const msg = describeRouterEvent(e);
            if (msg) setNotice(msg);
          },
        });
        const result: JobResult = await runJob({
          source,
          provider: router,
          language: active.language === "auto" ? undefined : active.language,
          ...(resume ? { plans: resume.plans, completed: resume.completed } : {}),
          ...debugChunkSec(),
          onChunkDone: (index, chunk, plans) => {
            // Avance guardado tras CADA trozo: cerrar la app a mitad equivale a pausar.
            active = {
              ...active,
              plans,
              completed: { ...active.completed, [index]: chunk },
              updatedAt: Date.now(),
            };
            const snapshot = active;
            setPending(snapshot);
            saveQueue = saveQueue
              .then(() => saveActiveJob(platform.storage, snapshot))
              .catch((e) => console.warn("[escriba] no se pudo guardar el avance:", e));
          },
          onProgress: (p) => {
            if (firstChunkDoneAt === null && p.completedChunks >= 1) firstChunkDoneAt = Date.now();
            setJobProgress(p);
          },
          signal: controller.signal,
        });
        const end = Date.now();
        const localChunks = result.chunks.filter((c) => c.provider === "local").length;
        // Solo se mide la velocidad si TODOS los trozos los hizo el equipo.
        const allLocal = result.chunks.length > 0 && localChunks === result.chunks.length;
        if (localChunks > 0) warmModels.add(activeModel);
        // Al reanudar no se mide: el tiempo transcurrido no incluye los trozos de antes.
        if (allLocal && !resume && source.durationSec > 0) {
          // RTF = segundos de transcripción / segundos de audio (sin la preparación del audio).
          let rtf: number | undefined;
          if (warm) {
            rtf = (end - startedAt) / 1000 / source.durationSec;
          } else if (firstChunkDoneAt !== null && result.chunks.length >= 2) {
            // Audio restante tras el primer trozo (que termina en chunks[0].end).
            const restSec = source.durationSec - result.chunks[0].end;
            if (restSec > 30) rtf = (end - firstChunkDoneAt) / 1000 / restSec;
          }
          if (rtf !== undefined) {
            try {
              const m = await import("@/platform/tauri/localEngine");
              const b: Backend =
                (await m.getLocalEngineInfo()).backend === "vulkan" ? "gpu" : "cpu";
              if (saveRtf(b, activeModel, rtf) !== undefined) notifyRtfSaved();
            } catch {
              // La medición es de mejor esfuerzo.
            }
          }
        }
        const data: OutputData = {
          segments: result.segments,
          language: result.language ?? null,
          durationSec: source.durationSec,
          elapsedSec: (end - startedAt) / 1000,
          fileName: file.name,
          createdAt: end,
          chunks: result.chunks.map((c) => ({ provider: c.provider })),
          withoutTimestamps: result.withoutTimestamps,
        };
        setOutput(buildOutput(data));
        // Terminado: pasa al historial (si está activado) y se borra el estado "en curso".
        await saveQueue;
        if (saveHistory) {
          try {
            setHistory(
              await addHistoryEntry(platform.storage, {
                version: 1,
                id: active.id,
                fileName: data.fileName,
                createdAt: data.createdAt,
                durationSec: data.durationSec,
                language: data.language ?? null,
                segments: data.segments,
                chunks: data.chunks,
                withoutTimestamps: data.withoutTimestamps,
                elapsedSec: data.elapsedSec,
              }),
            );
          } catch (e) {
            console.warn("[escriba] no se pudo guardar en el historial:", e);
            setActionError("No pudimos guardar esta transcripción en Recientes.");
          }
        }
        await clearActiveJob(platform.storage, active.id).catch((e) =>
          console.warn("[escriba] no se pudo borrar el trabajo terminado:", e),
        );
        setPending(null);
        succeeded = true;
      } catch (e) {
        if (e instanceof JobAbortedError) setCancelled(true);
        else if (e instanceof ResumeMismatchError) {
          setFile(null);
          setResumeNeedsFile(true);
          setResumeMessage(
            "Este archivo no dura lo mismo que la transcripción a medias, así que no es el mismo. Elige el archivo correcto o descarta la transcripción.",
          );
        } else {
          console.error(e);
          setError(
            describeError(e, {
              hasLocalEngine: localEngine !== undefined,
              localReady: activeReady,
            }),
          );
        }
      } finally {
        // El avance (escrituras en cola) se asienta antes de dar el trabajo por detenido.
        await saveQueue;
        try {
          await source?.release();
        } catch {
          // Liberar es de mejor esfuerzo.
        }
        abortRef.current = null;
        const cancelNow = cancelRequestedRef.current && !succeeded;
        cancelRequestedRef.current = false;
        if (cancelNow) {
          // El id del trabajo de esta ejecución (aunque aún no haya terminado ningún trozo).
          // Si aún no hay (se canceló preparando un trabajo nuevo), no se toca lo guardado.
          const id = activeIdRef.current;
          if (id && pendingRef.current?.id === id) setPending(null);
          // Cancelar es empezar de cero: también se suelta el archivo elegido.
          setFile(null);
          // Ya lo confirmó: se muestra "cancelada" unos segundos y se vuelve solo al inicio.
          setCancelled(false);
          setJustCancelled(true);
          if (id) {
            await clearActiveJob(platform.storage, id).catch((e: unknown) =>
              console.warn("[escriba] no se pudo descartar el trabajo cancelado:", e),
            );
          }
        }
        setPhase("idle");
        setJobProgress(null);
        setNotice(null);
        setTranscribeStart(null);
        refreshEngineInfo();
      }
    },
    [
      platform,
      canStart,
      saveHistory,
      setPending,
      mode,
      localEngine,
      activeModel,
      activeReady,
      apiKey,
      cloudflareAccountId,
      cloudflareToken,
      geminiApiKey,
      geminiConsent,
      httpFetch,
      language,
      refreshEngineInfo,
      notifyRtfSaved,
    ],
  );

  /** Empieza una transcripción nueva con el archivo elegido (descarta lo que hubiera a medias). */
  const start = useCallback(() => {
    if (file) void run(file, null);
  }, [file, run]);

  /** Reintenta tras un error: continúa el mismo trabajo si ya había avance guardado. */
  const retry = useCallback(() => {
    if (!file) return;
    const p = pendingRef.current;
    void run(file, p && p.id === activeIdRef.current ? p : null);
  }, [file, run]);

  /** Continúa la transcripción a medias: comprueba el archivo y, si es el mismo, la reanuda. */
  const resumePending = useCallback(async () => {
    const job = pendingRef.current;
    if (!platform || !job || abortRef.current || !canStart) return;
    setResumeMessage(null);
    if (job.source !== null) {
      const ref: FileRef = { kind: "path", path: job.source, name: job.fileName };
      const fp = await platform.fingerprintOf(ref).catch(() => null);
      if (fp && fingerprintMatches(job.fingerprint, fp)) {
        await run(ref, job);
        return;
      }
      setResumeNeedsFile(true);
      setResumeMessage(
        fp
          ? `El archivo «${job.fileName}» ha cambiado desde que empezaste. Vuelve a elegirlo o descarta la transcripción.`
          : `No encontramos «${job.fileName}» donde estaba. Vuelve a elegir el archivo «${job.fileName}».`,
      );
      return;
    }
    // En el navegador no se guarda el archivo: hay que volver a elegirlo.
    setResumeNeedsFile(true);
    setResumeMessage(`Vuelve a elegir el archivo «${job.fileName}» para continuar.`);
  }, [platform, canStart, run]);

  /** Elegir de nuevo el archivo de la transcripción a medias y, si coincide, continuar. */
  const pickForResume = useCallback(async () => {
    const job = pendingRef.current;
    if (!platform || !job || abortRef.current) return;
    try {
      const picked = await platform.pickAudioFile();
      if (!picked) return;
      const fp = await platform.fingerprintOf(picked).catch(() => null);
      if (!fileMatchesJob(job, picked, fp)) {
        setResumeMessage(
          `Ese archivo no es «${job.fileName}» (cambia el tamaño, la fecha o el nombre). Elige el correcto o descarta la transcripción.`,
        );
        return;
      }
      await run(picked, job);
    } catch {
      setResumeMessage("No pudimos abrir el selector de archivos.");
    }
  }, [platform, run]);

  /** Descarta la transcripción a medias. */
  const discardPending = useCallback(async () => {
    const job = pendingRef.current;
    if (!platform || !job || abortRef.current) return;
    try {
      await clearActiveJob(platform.storage, job.id);
    } catch (e) {
      // No se oculta la tarjeta: seguiría en disco y reaparecería al reiniciar.
      console.warn("[escriba] no se pudo descartar el trabajo:", e);
      setActionError("No pudimos descartar la transcripción guardada. Inténtalo de nuevo.");
      return;
    }
    setActionError(null);
    // Pudo cambiar mientras se borraba (p. ej. se empezó otra): solo se oculta si es la misma.
    if (pendingRef.current?.id === job.id) setPending(null);
    setResumeNeedsFile(false);
    setResumeMessage(null);
  }, [platform, setPending]);

  /** Abre una transcripción del historial en la vista de resultado. */
  const openHistory = useCallback(
    (id: string) => {
      const e = history.find((h) => h.id === id);
      if (!e || abortRef.current) return;
      setFile(null);
      setError(null);
      setCancelled(false);
      setActionError(null);
      setOutput(buildOutput(e));
    },
    [history],
  );

  const removeHistory = useCallback(
    async (id: string) => {
      if (!platform) return;
      try {
        await deleteHistoryEntry(platform.storage, id);
        setHistory((h) => h.filter((e) => e.id !== id));
      } catch (e) {
        console.warn("[escriba] no se pudo borrar del historial:", e);
        setActionError("No pudimos borrar esta transcripción.");
      }
    },
    [platform],
  );

  const clearAllHistory = useCallback(async () => {
    if (!platform) return;
    try {
      await clearHistory(platform.storage);
      setHistory([]);
    } catch (e) {
      console.warn("[escriba] no se pudo borrar el historial:", e);
      setActionError("No pudimos borrar todo el historial.");
      // Recarga lo que haya quedado.
      setHistory(await loadHistory(platform.storage));
    }
  }, [platform]);

  // Reloj para refrescar el tiempo restante mientras se transcribe.
  useEffect(() => {
    if (phase !== "transcribing") return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [phase]);

  /** Segundos restantes estimados (solo motor local); null si no se puede estimar. */
  let remainingSec: number | null = null;
  if (phase === "transcribing" && mode === "local" && transcribeStart) {
    const elapsed = Math.max(0, (now - transcribeStart.at) / 1000);
    const b: Backend = backend ?? "cpu";
    // Al reanudar solo cuenta lo que falta: se descuenta la parte ya hecha.
    const todo = 1 - transcribeStart.base;
    const total =
      estimateSeconds(
        transcribeStart.durationSec,
        activeModel,
        b,
        loadRtf(b, activeModel),
        hardware?.cpuCores,
      ) * todo;
    const fraction =
      todo > 0 ? Math.max(0, (overallFraction(jobProgress) - transcribeStart.base) / todo) : 1;
    remainingSec = remainingSeconds(elapsed, fraction, total);
  }

  /** Pausa: detiene el trabajo y conserva lo hecho (ya está guardado tras cada trozo). */
  const pause = useCallback(() => abortRef.current?.abort(), []);

  /** Cancela: detiene el trabajo como pausar y, al detenerse, descarta lo guardado. */
  const cancel = useCallback(() => {
    if (!abortRef.current) return;
    cancelRequestedRef.current = true;
    abortRef.current.abort();
  }, []);

  const exportFile = useCallback(
    async (kind: ExportKind) => {
      if (!platform || !output) return;
      setActionError(null);
      setExporting(true);
      try {
        let data: string | Uint8Array;
        if (kind === "docx" || kind === "pdf") {
          const content = {
            title: output.baseName,
            meta: [
              `Idioma: ${languageName(output.language)}`,
              `${formatAudioLength(output.durationSec)} de audio`,
              new Date(output.createdAt).toLocaleDateString("es"),
            ].join(" · "),
            paragraphs: output.paragraphs,
          };
          data =
            kind === "docx" ? await toDocx(content) : await toPdf(content, await loadPdfFonts());
        } else {
          data = kind === "txt" ? output.text : output[kind];
        }
        await platform.saveFile(`${output.baseName}.${kind}`, data, EXPORT_FILTERS[kind]);
      } catch (e) {
        console.error(e);
        setActionError(
          e instanceof PdfUnsupportedTextError ? e.message : "No pudimos guardar el archivo.",
        );
      } finally {
        setExporting(false);
      }
    },
    [platform, output],
  );

  const copy = useCallback(async () => {
    if (!output) return;
    try {
      await navigator.clipboard.writeText(output.text);
      setCopied(true);
    } catch {
      setActionError("No pudimos copiar el texto.");
    }
  }, [output]);

  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(id);
  }, [copied]);

  return {
    file,
    phase,
    busy: phase !== "idle",
    prepareProgress,
    jobProgress,
    notice,
    output,
    error,
    actionError,
    cancelled,
    justCancelled,
    copied,
    exporting,
    remainingSec,
    selectFile,
    pickFile,
    reset,
    dismissMessage,
    start,
    retry,
    pause,
    cancel,
    pending,
    resumeNeedsFile,
    resumeMessage,
    resumePending,
    pickForResume,
    discardPending,
    history,
    openHistory,
    removeHistory,
    clearAllHistory,
    exportFile,
    copy,
  };
}
