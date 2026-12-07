import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AuthError,
  FatalProviderError,
  JobAbortedError,
  RateLimitError,
  TransientError,
  createGroqProvider,
  estimateSeconds,
  recommendModel,
  runJob,
  toSrt,
  toTxt,
  type Backend,
  type HardwareInfo,
  type JobProgress,
  type JobResult,
} from "@/core";
import { loadRtf, saveRtf } from "@/lib/rtf";
import { getPlatform } from "@/platform/detect";
import type { FileRef, LocalModelInfo, Platform } from "@/platform";

const KEY_STORAGE = "escriba.groqApiKey";
const MODEL_STORAGE = "escriba.localModel";
const DEFAULT_MODEL = "base";

/** Modelos ya usados en esta sesión de la app (el motor los tiene cargados y "en caliente"). */
const warmModels = new Set<string>();

export type Engine = "local" | "groq";

export type Phase = "idle" | "preparing" | "transcribing";

export interface TranscriptionOutput {
  text: string;
  srt: string;
  language?: string;
  chunks: number;
  provider: string;
  durationSec: number;
  baseName: string;
}

/** Convierte cualquier error del flujo en un mensaje legible en español. */
export function describeError(e: unknown): string {
  if (e instanceof AuthError) return "Clave de Groq inválida o sin permisos";
  if (e instanceof RateLimitError) {
    return "Se alcanzó el límite gratuito de Groq; inténtalo más tarde";
  }
  if (e instanceof FatalProviderError || e instanceof TransientError) {
    return `Error del proveedor: ${e.message}`;
  }
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  return "Error desconocido";
}

/** Modelo elegido antes por el usuario, o null si nunca eligió. */
function loadStoredModel(): string | null {
  try {
    return localStorage.getItem(MODEL_STORAGE);
  } catch {
    return null;
  }
}

function loadKey(): string {
  try {
    return localStorage.getItem(KEY_STORAGE) ?? "";
  } catch {
    return "";
  }
}

/** Estado y flujo completo: elegir archivo, preparar audio, transcribir y exportar. */
export function useTranscription() {
  const [platform, setPlatform] = useState<Platform | null>(null);
  const [apiKey, setApiKeyState] = useState(loadKey);
  const [engine, setEngine] = useState<Engine | null>(null);
  const [models, setModels] = useState<LocalModelInfo[]>([]);
  const [localModel, setLocalModelState] = useState(() => loadStoredModel() ?? DEFAULT_MODEL);
  const hasChosenModelRef = useRef(loadStoredModel() !== null);
  const [download, setDownload] = useState<{ id: string; fraction: number } | null>(null);
  const downloadAbortRef = useRef<AbortController | null>(null);
  const [language, setLanguage] = useState("auto");
  const [file, setFile] = useState<FileRef | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [prepareProgress, setPrepareProgress] = useState(0);
  const [jobProgress, setJobProgress] = useState<JobProgress | null>(null);
  const [output, setOutput] = useState<TranscriptionOutput | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  // Inicio de la fase de transcripción (ms) y duración del audio, para el tiempo restante.
  const [transcribeStart, setTranscribeStart] = useState<{
    at: number;
    durationSec: number;
  } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    getPlatform()
      .then((p) => {
        if (!alive) return;
        setPlatform(p);
        // Local por defecto si la plataforma lo ofrece.
        setEngine((prev) => prev ?? (p.localEngine ? "local" : "groq"));
      })
      .catch((e) => alive && setError(describeError(e)));
    return () => {
      alive = false;
    };
  }, []);

  const localEngine = platform?.localEngine;
  const effectiveEngine: Engine = engine === "local" && localEngine ? "local" : "groq";

  const refreshModels = useCallback(async () => {
    if (!localEngine) return;
    try {
      setModels(await localEngine.listModels());
    } catch (e) {
      setError(describeError(e));
    }
  }, [localEngine]);

  useEffect(() => {
    let alive = true;
    localEngine
      ?.listModels()
      .then((list) => alive && setModels(list))
      .catch((e) => alive && setError(describeError(e)));
    return () => {
      alive = false;
    };
  }, [localEngine]);

  // Motor real (GPU/CPU). Solo existe en escritorio, por eso se importa de forma dinámica.
  const [engineLabel, setEngineLabel] = useState<string | null>(null);
  const [backend, setBackend] = useState<Backend | null>(null);
  const refreshEngineInfo = useCallback(() => {
    if (!localEngine) return;
    import("@/platform/tauri/localEngine")
      .then((m) =>
        m.getLocalEngineInfo().then((info) => {
          setEngineLabel(m.describeLocalEngine(info));
          setBackend(info.backend === "vulkan" ? "gpu" : "cpu");
        }),
      )
      .catch(() => {
        setEngineLabel(null);
        setBackend(null);
      });
  }, [localEngine]);

  useEffect(refreshEngineInfo, [refreshEngineInfo]);

  // Hardware y modelo recomendado. Si el usuario nunca eligió modelo, se preselecciona.
  const [hardware, setHardware] = useState<HardwareInfo | null>(null);
  useEffect(() => {
    let alive = true;
    localEngine
      ?.hardwareInfo()
      .then((hw) => {
        if (!alive) return;
        setHardware(hw);
        if (!hasChosenModelRef.current) setLocalModelState(recommendModel(hw).modelId);
      })
      .catch(() => alive && setHardware(null));
    return () => {
      alive = false;
    };
  }, [localEngine]);
  const recommendation = useMemo(() => (hardware ? recommendModel(hardware) : null), [hardware]);

  // Se incrementa al guardar un RTF nuevo para recalcular las estimaciones.
  const [rtfVersion, setRtfVersion] = useState(0);
  const estimates = useMemo(() => {
    void rtfVersion;
    const b: Backend = backend ?? "cpu";
    const out: Record<string, number> = {};
    for (const m of models) {
      out[m.id] = estimateSeconds(3600, m.id, b, loadRtf(b, m.id), hardware?.cpuCores);
    }
    return out;
  }, [models, backend, hardware, rtfVersion]);

  const setLocalModel = useCallback((id: string) => {
    hasChosenModelRef.current = true;
    setLocalModelState(id);
    try {
      localStorage.setItem(MODEL_STORAGE, id);
    } catch {
      // Sin almacenamiento: solo en memoria.
    }
  }, []);

  const downloadModel = useCallback(
    async (id: string) => {
      if (!localEngine || downloadAbortRef.current) return;
      const controller = new AbortController();
      downloadAbortRef.current = controller;
      setError(null);
      setDownload({ id, fraction: 0 });
      try {
        await localEngine.downloadModel(
          id,
          (fraction) => setDownload({ id, fraction }),
          controller.signal,
        );
      } catch (e) {
        if (controller.signal.aborted) setNotice("Descarga cancelada");
        else setError(describeError(e));
      } finally {
        downloadAbortRef.current = null;
        setDownload(null);
        await refreshModels();
      }
    },
    [localEngine, refreshModels],
  );

  const cancelDownload = useCallback(() => downloadAbortRef.current?.abort(), []);

  const deleteModel = useCallback(
    async (id: string) => {
      if (!localEngine) return;
      try {
        await localEngine.deleteModel(id);
      } catch (e) {
        setError(describeError(e));
      }
      await refreshModels();
    },
    [localEngine, refreshModels],
  );

  const localReady = models.some((m) => m.id === localModel && m.downloaded);
  const canStart = effectiveEngine === "local" ? localReady : apiKey.trim() !== "";

  const setApiKey = useCallback((value: string) => {
    setApiKeyState(value);
    try {
      localStorage.setItem(KEY_STORAGE, value);
    } catch {
      // Sin almacenamiento disponible: la clave solo vive en memoria.
    }
  }, []);

  const pickFile = useCallback(async () => {
    if (!platform) return;
    try {
      const picked = await platform.pickAudioFile();
      if (picked) {
        setFile(picked);
        setOutput(null);
        setError(null);
        setNotice(null);
      }
    } catch (e) {
      setError(describeError(e));
    }
  }, [platform]);

  const start = useCallback(async () => {
    if (!platform || !file || !canStart || abortRef.current) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
    setNotice(null);
    setOutput(null);
    setJobProgress(null);
    setPrepareProgress(0);
    setPhase("preparing");
    let source: Awaited<ReturnType<Platform["openAudio"]>> | null = null;
    try {
      source = await platform.openAudio(file, (f) =>
        setPrepareProgress(Math.round(Math.min(1, Math.max(0, f)) * 100)),
      );
      if (controller.signal.aborted) throw new JobAbortedError();
      setPhase("transcribing");
      const startedAt = Date.now();
      setTranscribeStart({ at: startedAt, durationSec: source.durationSec });
      setNow(startedAt);
      // El primer uso de un modelo en la sesión es "en frío": incluye cargar el modelo y,
      // en GPU, preparar los shaders (hasta ~5x más lento). Esa medida no representa la
      // velocidad real, así que en frío solo medimos desde que termina el primer trozo.
      const warm = warmModels.has(localModel);
      let firstChunkDoneAt: number | null = null;
      const result: JobResult = await runJob({
        source,
        provider:
          effectiveEngine === "local" && localEngine
            ? localEngine.createProvider(localModel)
            : createGroqProvider({ apiKey: apiKey.trim() }),
        language: language === "auto" ? undefined : language,
        onProgress: (p) => {
          if (firstChunkDoneAt === null && p.completedChunks >= 1) firstChunkDoneAt = Date.now();
          setJobProgress(p);
        },
        signal: controller.signal,
      });
      if (effectiveEngine === "local" && source.durationSec > 0) {
        warmModels.add(localModel);
        // RTF = segundos de transcripción / segundos de audio (sin la preparación del audio).
        const end = Date.now();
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
            const b: Backend = (await m.getLocalEngineInfo()).backend === "vulkan" ? "gpu" : "cpu";
            if (saveRtf(b, localModel, rtf) !== undefined) setRtfVersion((v) => v + 1);
          } catch {
            // La medición es de mejor esfuerzo.
          }
        }
      }
      setOutput({
        text: toTxt(result.segments),
        srt: toSrt(result.segments),
        language: result.language,
        chunks: result.chunks.length,
        provider: result.chunks[0]?.provider ?? effectiveEngine,
        durationSec: source.durationSec,
        baseName: file.name.replace(/\.[^.]+$/, "") || "transcripcion",
      });
    } catch (e) {
      if (e instanceof JobAbortedError) setNotice("Transcripción cancelada");
      else setError(describeError(e));
    } finally {
      try {
        await source?.release();
      } catch {
        // Liberar es de mejor esfuerzo.
      }
      abortRef.current = null;
      setPhase("idle");
      setJobProgress(null);
      setTranscribeStart(null);
      refreshEngineInfo();
    }
  }, [
    platform,
    file,
    canStart,
    effectiveEngine,
    localEngine,
    localModel,
    apiKey,
    language,
    refreshEngineInfo,
  ]);

  // Reloj para refrescar el tiempo restante mientras se transcribe.
  useEffect(() => {
    if (phase !== "transcribing") return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [phase]);

  /** Segundos restantes estimados (solo motor local); null si no se puede estimar. */
  let remainingSec: number | null = null;
  if (phase === "transcribing" && effectiveEngine === "local" && transcribeStart) {
    const elapsed = Math.max(0, (now - transcribeStart.at) / 1000);
    const p = jobProgress
      ? (jobProgress.completedChunks + (jobProgress.chunkFraction ?? 0)) / jobProgress.totalChunks
      : 0;
    if (p >= 0.05) {
      remainingSec = (elapsed * (1 - p)) / p;
    } else {
      const b: Backend = backend ?? "cpu";
      const total = estimateSeconds(
        transcribeStart.durationSec,
        localModel,
        b,
        loadRtf(b, localModel),
        hardware?.cpuCores,
      );
      remainingSec = Math.max(0, total - elapsed);
    }
  }

  const cancel = useCallback(() => abortRef.current?.abort(), []);

  const exportFile = useCallback(
    async (kind: "txt" | "srt") => {
      if (!platform || !output) return;
      try {
        await platform.saveTextFile(
          `${output.baseName}.${kind}`,
          kind === "txt" ? output.text : output.srt,
        );
      } catch (e) {
        setError(describeError(e));
      }
    },
    [platform, output],
  );

  const copy = useCallback(async () => {
    if (!output) return;
    try {
      await navigator.clipboard.writeText(output.text);
      setNotice("Copiado al portapapeles");
    } catch {
      setError("No se pudo copiar al portapapeles");
    }
  }, [output]);

  return {
    ready: platform !== null,
    engine: effectiveEngine,
    setEngine,
    hasLocalEngine: localEngine !== undefined,
    engineLabel,
    models,
    hardware,
    recommendation,
    estimates,
    remainingSec,
    localModel,
    setLocalModel,
    localReady,
    download,
    downloadModel,
    cancelDownload,
    deleteModel,
    canStart,
    apiKey,
    setApiKey,
    language,
    setLanguage,
    file,
    phase,
    busy: phase !== "idle",
    prepareProgress,
    jobProgress,
    output,
    error,
    notice,
    pickFile,
    start,
    cancel,
    exportFile,
    copy,
  };
}
