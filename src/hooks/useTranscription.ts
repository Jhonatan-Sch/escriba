import { useCallback, useEffect, useRef, useState } from "react";
import {
  AuthError,
  FatalProviderError,
  JobAbortedError,
  RateLimitError,
  TransientError,
  createGroqProvider,
  runJob,
  toSrt,
  toTxt,
  type JobProgress,
  type JobResult,
} from "@/core";
import { getPlatform } from "@/platform/detect";
import type { FileRef, LocalModelInfo, Platform } from "@/platform";

const KEY_STORAGE = "escriba.groqApiKey";
const MODEL_STORAGE = "escriba.localModel";
const DEFAULT_MODEL = "base";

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

function loadModel(): string {
  try {
    return localStorage.getItem(MODEL_STORAGE) ?? DEFAULT_MODEL;
  } catch {
    return DEFAULT_MODEL;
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
  const [localModel, setLocalModelState] = useState(loadModel);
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
  const refreshEngineInfo = useCallback(() => {
    if (!localEngine) return;
    import("@/platform/tauri/localEngine")
      .then((m) =>
        m.getLocalEngineInfo().then((info) => setEngineLabel(m.describeLocalEngine(info))),
      )
      .catch(() => setEngineLabel(null));
  }, [localEngine]);

  useEffect(refreshEngineInfo, [refreshEngineInfo]);

  const setLocalModel = useCallback((id: string) => {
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
      const result: JobResult = await runJob({
        source,
        provider:
          effectiveEngine === "local" && localEngine
            ? localEngine.createProvider(localModel)
            : createGroqProvider({ apiKey: apiKey.trim() }),
        language: language === "auto" ? undefined : language,
        onProgress: setJobProgress,
        signal: controller.signal,
      });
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
