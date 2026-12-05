import { Channel, invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import type { AudioSource } from "@/core";
import { AUDIO_EXTENSIONS } from "../extensions";
import type { FileRef, Platform } from "../index";

interface PreparedAudio {
  id: string;
  durationSec: number;
}

/** Nombre del archivo a partir de una ruta (Windows o POSIX). */
function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/** Implementación de Platform para escritorio: decodificación y lectura de trozos en Rust. */
export const tauriPlatform: Platform = {
  async pickAudioFile(): Promise<FileRef | null> {
    const selected = await open({
      multiple: false,
      directory: false,
      filters: [{ name: "Audio y video", extensions: [...AUDIO_EXTENSIONS] }],
    });
    if (!selected) return null;
    return { kind: "path", path: selected, name: baseName(selected) };
  },

  async openAudio(file, onProgress): Promise<AudioSource> {
    if (file.kind !== "path") {
      throw new Error("La versión de escritorio necesita una ruta de archivo.");
    }
    const channel = new Channel<number>();
    if (onProgress) channel.onmessage = onProgress;
    const prepared = await invoke<PreparedAudio>("prepare_audio", {
      path: file.path,
      onProgress: channel,
    });
    const { id } = prepared;
    return {
      durationSec: prepared.durationSec,
      async readChunk(startSec, endSec) {
        const buf = await invoke<ArrayBuffer>("read_chunk", { id, startSec, endSec });
        return new Blob([buf], { type: "audio/wav" });
      },
      async release() {
        await invoke("release_audio", { id });
      },
    };
  },

  async saveTextFile(suggestedName, contents): Promise<void> {
    const path = await save({ defaultPath: suggestedName });
    if (!path) return;
    await invoke("write_text_file", { path, contents });
  },
};
