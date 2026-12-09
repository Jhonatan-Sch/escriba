import { Channel, invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { readText } from "@tauri-apps/plugin-clipboard-manager";
import { open, save } from "@tauri-apps/plugin-dialog";
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { AudioSource } from "@/core";
import { decodeToSource } from "../web/decode";
import { AUDIO_EXTENSIONS, isSupportedFile } from "../extensions";
import type { FileRef, Fingerprint, JobStorage, Platform, SecretStore } from "../index";
import { tauriLocalEngine } from "./localEngine";

interface PreparedAudio {
  id: string;
  durationSec: number;
}

/** Ventana del perfil de energía que calcula Rust (1600 muestras a 16 kHz). */
const ENERGY_STEP_SEC = 0.1;

/** Nombre del archivo a partir de una ruta (Windows o POSIX). */
function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/** Extensiones que symphonia no decodifica (Opus): se decodifican con WebView2. */
const WEBVIEW_DECODE_EXTENSIONS = new Set(["opus", "webm"]);

/** Decodifica en el WebView leyendo el archivo como bytes desde Rust. */
async function openViaWebView(
  path: string,
  onProgress?: (fraction: number) => void,
): Promise<AudioSource> {
  const bytes = await invoke<ArrayBuffer>("read_file_bytes", { path });
  return decodeToSource(bytes, onProgress);
}

/** Llavero del sistema (Administrador de credenciales en Windows) vía comandos de Rust. */
const tauriSecrets: SecretStore = {
  secure: true,
  get: (name) => invoke<string | null>("secret_get", { name }),
  set: (name, value) => invoke("secret_set", { name, value }),
  delete: (name) => invoke("secret_delete", { name }),
};

/** Archivos JSON en la carpeta de datos de la app (escritura atómica en Rust). */
const tauriStorage: JobStorage = {
  list: (kind) => invoke<string[]>("storage_list", { kind }),
  async read(kind, id) {
    const text = await invoke<string | null>("storage_read", { kind, id });
    return text === null ? null : JSON.parse(text);
  },
  write: (kind, id, data) => invoke("storage_write", { kind, id, data: JSON.stringify(data) }),
  delete: (kind, id) => invoke("storage_delete", { kind, id }),
};

/** Implementación de Platform para escritorio: decodificación y lectura de trozos en Rust. */
export const tauriPlatform: Platform = {
  localEngine: tauriLocalEngine,
  secrets: tauriSecrets,
  storage: tauriStorage,
  // Solo tiene permiso de lectura de texto (ver capabilities/default.json).
  readClipboardText: () => readText(),
  openExternal: (url) => openUrl(url),

  async fingerprintOf(file): Promise<Fingerprint | null> {
    if (file.kind === "file") return { size: file.file.size, lastModified: file.file.lastModified };
    return invoke<Fingerprint | null>("file_fingerprint", { path: file.path });
  },
  // Sin restricciones CORS; el permiso de la app lo limita a api.cloudflare.com.
  httpFetch: tauriFetch as typeof fetch,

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
    const ext = file.path.split(".").pop()?.toLowerCase() ?? "";
    if (WEBVIEW_DECODE_EXTENSIONS.has(ext)) return openViaWebView(file.path, onProgress);
    const channel = new Channel<number>();
    if (onProgress) channel.onmessage = onProgress;
    let prepared: PreparedAudio;
    try {
      prepared = await invoke<PreparedAudio>("prepare_audio", {
        path: file.path,
        onProgress: channel,
      });
    } catch (e) {
      // Códec no soportado por symphonia (p. ej. Opus dentro de .ogg): probar con el WebView.
      if (typeof e === "string" && /códec|codec|no soportado/i.test(e)) {
        return openViaWebView(file.path, onProgress);
      }
      throw e;
    }
    const { id } = prepared;
    return {
      durationSec: prepared.durationSec,
      async readChunk(startSec, endSec) {
        const buf = await invoke<ArrayBuffer>("read_chunk", { id, startSec, endSec });
        return new Blob([buf], { type: "audio/wav" });
      },
      async energyProfile() {
        const buf = await invoke<ArrayBuffer>("audio_energy", { id });
        return { stepSec: ENERGY_STEP_SEC, rms: new Float32Array(buf) };
      },
      async release() {
        await invoke("release_audio", { id });
      },
    };
  },

  async saveFile(suggestedName, data, filter): Promise<void> {
    const path = await save({ defaultPath: suggestedName, filters: [filter] });
    if (!path) return;
    const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
    // Cuerpo crudo (sin pasar por JSON); la ruta viaja en una cabecera codificada.
    await invoke("write_file_bytes", bytes, { headers: { path: encodeURIComponent(path) } });
  },

  subscribeFileDrop({ onDrop, onHover }) {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    getCurrentWebview()
      .onDragDropEvent((event) => {
        const p = event.payload;
        if (p.type === "enter" || p.type === "over") {
          onHover?.(true);
        } else if (p.type === "leave") {
          onHover?.(false);
        } else if (p.type === "drop") {
          onHover?.(false);
          const path = p.paths.find((x) => isSupportedFile(baseName(x)));
          if (path) onDrop({ kind: "path", path, name: baseName(path) });
        }
      })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  },
};
