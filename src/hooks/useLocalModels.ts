import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  estimateSeconds,
  recommendModel,
  type Backend,
  type HardwareInfo,
  type ModelRecommendation,
} from "@/core";
import { isLocalEngineSupported } from "@/lib/localSupport";
import { loadRtf } from "@/lib/rtf";
import type { LocalModelInfo, Platform } from "@/platform";

const DEFAULT_MODEL = "base";

/**
 * Modelos locales: lista, hardware, recomendación, descarga/eliminación, información del
 * motor y estimaciones de tiempo. Solo hace algo si la plataforma tiene motor local.
 */
export function useLocalModels(platform: Platform | null, chosenModel: string | null) {
  const localEngine = platform?.localEngine;
  const [models, setModels] = useState<LocalModelInfo[]>([]);
  const [hardware, setHardware] = useState<HardwareInfo | null>(null);
  // true cuando ya se intentó cargar la lista y el hardware (con éxito o no).
  const [loaded, setLoaded] = useState(false);
  const [engineLabel, setEngineLabel] = useState<string | null>(null);
  const [backend, setBackend] = useState<Backend | null>(null);
  // El motor informa "unsupported" (por si `hardware_info` falló pero el motor sí respondió).
  const [engineUnsupported, setEngineUnsupported] = useState(false);
  const [download, setDownload] = useState<{ id: string; fraction: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const downloadAbortRef = useRef<AbortController | null>(null);
  // Se incrementa al guardar un RTF nuevo para recalcular las estimaciones.
  const [rtfVersion, setRtfVersion] = useState(0);

  const refreshModels = useCallback(async () => {
    if (!localEngine) return;
    try {
      setModels(await localEngine.listModels());
    } catch {
      setError("No pudimos consultar los motores instalados.");
    }
  }, [localEngine]);

  useEffect(() => {
    if (!localEngine) return;
    let alive = true;
    Promise.all([
      localEngine.listModels().catch(() => [] as LocalModelInfo[]),
      localEngine.hardwareInfo().catch(() => null),
    ]).then(([list, hw]) => {
      if (!alive) return;
      setModels(list);
      setHardware(hw);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, [localEngine]);

  // Motor real (GPU/CPU). Solo existe en escritorio, por eso se importa de forma dinámica.
  const refreshEngineInfo = useCallback(() => {
    if (!localEngine) return;
    import("@/platform/tauri/localEngine")
      .then((m) =>
        m.getLocalEngineInfo().then((info) => {
          setEngineLabel(m.describeLocalEngine(info));
          setBackend(info.backend === "vulkan" ? "gpu" : "cpu");
          setEngineUnsupported(info.backend === "unsupported");
        }),
      )
      .catch(() => {
        setEngineLabel(null);
        setBackend(null);
      });
  }, [localEngine]);
  useEffect(refreshEngineInfo, [refreshEngineInfo]);

  const recommendation: ModelRecommendation | null = useMemo(
    () => (hardware ? recommendModel(hardware) : null),
    [hardware],
  );
  /** Modelo en uso: el elegido a mano, o el recomendado, o uno básico por defecto. */
  const activeModel = chosenModel ?? recommendation?.modelId ?? DEFAULT_MODEL;
  const activeInfo = models.find((m) => m.id === activeModel) ?? null;
  /** El procesador admite el motor local (si no, se trata como si no hubiera motor). */
  const supported = isLocalEngineSupported(hardware, engineUnsupported ? "unsupported" : null);
  const activeReady = supported && (activeInfo?.downloaded ?? false);

  const estimates = useMemo(() => {
    void rtfVersion;
    const b: Backend = backend ?? "cpu";
    const out: Record<string, number> = {};
    for (const m of models) {
      out[m.id] = estimateSeconds(3600, m.id, b, loadRtf(b, m.id), hardware?.cpuCores);
    }
    return out;
  }, [models, backend, hardware, rtfVersion]);

  const downloadModel = useCallback(
    async (id: string) => {
      if (!localEngine || !supported || downloadAbortRef.current) return;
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
      } catch {
        if (!controller.signal.aborted) {
          setError("No pudimos descargar el motor. Revisa tu conexión e inténtalo de nuevo.");
        }
      } finally {
        downloadAbortRef.current = null;
        setDownload(null);
        await refreshModels();
      }
    },
    [localEngine, supported, refreshModels],
  );

  const cancelDownload = useCallback(() => downloadAbortRef.current?.abort(), []);

  const deleteModel = useCallback(
    async (id: string) => {
      if (!localEngine) return;
      try {
        await localEngine.deleteModel(id);
      } catch {
        setError("No pudimos eliminar el motor.");
      }
      await refreshModels();
    },
    [localEngine, refreshModels],
  );

  return {
    models,
    hardware,
    loaded,
    supported,
    engineLabel,
    backend,
    recommendation,
    activeModel,
    activeInfo,
    activeReady,
    estimates,
    download,
    downloadModel,
    cancelDownload,
    deleteModel,
    refreshEngineInfo,
    notifyRtfSaved: () => setRtfVersion((v) => v + 1),
    error,
    clearError: () => setError(null),
  };
}

export type LocalModels = ReturnType<typeof useLocalModels>;
