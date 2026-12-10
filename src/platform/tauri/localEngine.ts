import { Channel, invoke } from "@tauri-apps/api/core";
import { FatalProviderError, JobAbortedError } from "@/core";
import type { HardwareInfo, Provider, Segment, TranscriptionResult } from "@/core";
import type { LocalEngine, LocalModelInfo } from "../index";

const PROVIDER_ID = "local";

interface LocalResult {
  segments: Segment[];
  language?: string | null;
}

/** Mensaje de un error de Rust (llegan como string) o de JS. */
function messageOf(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  return "Error desconocido";
}

/**
 * Proveedor local: envía el WAV a Rust con `local_load_chunk` (cuerpo binario, id en cabecera)
 * y luego pide `transcribe_local`, que informa el progreso por un Channel.
 */
function createLocalProvider(modelId: string): Provider {
  return {
    id: PROVIDER_ID,
    capabilities: { timestamps: true, maxBytes: Number.MAX_SAFE_INTEGER },
    async transcribe(audio, { language, onProgress, signal }): Promise<TranscriptionResult> {
      if (signal?.aborted) throw new JobAbortedError();
      const requestId = crypto.randomUUID();
      const cancel = () => {
        invoke("cancel_local", { requestId }).catch(() => {});
      };
      signal?.addEventListener("abort", cancel, { once: true });
      try {
        const bytes = new Uint8Array(await audio.arrayBuffer());
        await invoke("local_load_chunk", bytes, { headers: { "x-request-id": requestId } });
        if (signal?.aborted) throw new JobAbortedError();
        const channel = new Channel<number>();
        if (onProgress) channel.onmessage = onProgress;
        const res = await invoke<LocalResult>("transcribe_local", {
          requestId,
          modelId,
          language: language ?? null,
          onProgress: channel,
        });
        return {
          segments: res.segments,
          language: res.language ?? undefined,
          provider: PROVIDER_ID,
        };
      } catch (e) {
        if (e instanceof JobAbortedError) throw e;
        if (signal?.aborted) throw new JobAbortedError();
        // Libera el audio en Rust si el trabajo no llegó a empezar (inofensivo si ya terminó).
        cancel();
        throw new FatalProviderError(messageOf(e), PROVIDER_ID);
      } finally {
        signal?.removeEventListener("abort", cancel);
      }
    },
  };
}

/** Motor local de escritorio: modelos y transcripción con whisper.cpp en Rust. */
export const tauriLocalEngine: LocalEngine = {
  listModels: () => invoke<LocalModelInfo[]>("list_models"),

  async downloadModel(id, onProgress, signal): Promise<void> {
    if (signal?.aborted) throw new DOMException("Descarga cancelada", "AbortError");
    const channel = new Channel<number>();
    if (onProgress) channel.onmessage = onProgress;
    const cancel = () => {
      invoke("cancel_download", { id }).catch(() => {});
    };
    signal?.addEventListener("abort", cancel, { once: true });
    try {
      await invoke("download_model", { id, onProgress: channel });
    } catch (e) {
      if (signal?.aborted) throw new DOMException("Descarga cancelada", "AbortError");
      throw e;
    } finally {
      signal?.removeEventListener("abort", cancel);
    }
  },

  async deleteModel(id): Promise<void> {
    await invoke("delete_model", { id });
  },

  hardwareInfo: () => invoke<HardwareInfo>("hardware_info"),

  createProvider: createLocalProvider,
};

/** Motor que usa whisper.cpp en esta máquina (solo escritorio; no forma parte de `LocalEngine`). */
export interface LocalEngineInfo {
  /** `"unsupported"`: el procesador no tiene AVX2 y el motor local no se puede usar. */
  backend: "vulkan" | "cpu" | "unsupported";
  device: string | null;
}

/** Consulta si el motor local usa GPU (Vulkan) o CPU, y con qué dispositivo. */
export function getLocalEngineInfo(): Promise<LocalEngineInfo> {
  return invoke<LocalEngineInfo>("local_engine_info");
}

/** Texto para mostrar: "Usa: tarjeta gráfica (NVIDIA GeForce RTX 3050)" o "Usa: procesador". */
export function describeLocalEngine(info: LocalEngineInfo): string {
  if (info.backend === "unsupported") return "No disponible en este procesador";
  if (info.backend !== "vulkan") return "Usa: procesador";
  return info.device ? `Usa: tarjeta gráfica (${info.device})` : "Usa: tarjeta gráfica";
}
