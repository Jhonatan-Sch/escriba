import type { AudioSource } from "@/core";
import { AUDIO_EXTENSIONS, isSupportedFile } from "../extensions";
import type { FileRef, Fingerprint, Platform, SecretStore } from "../index";
import { decodeToSource } from "./decode";
import { idbStorage } from "./storage";

/** Por encima de este tamaño la decodificación en memoria del navegador es poco fiable. */
const MAX_BYTES = 500 * 1024 * 1024;

/** Tipo MIME de cada formato que se puede guardar. */
const MIME_TYPES: Record<string, string> = {
  txt: "text/plain;charset=utf-8",
  srt: "application/x-subrip;charset=utf-8",
  vtt: "text/vtt;charset=utf-8",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pdf: "application/pdf",
};

/** Abre un <input type="file"> temporal y devuelve el archivo elegido (o null si se cancela). */
function pickFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = AUDIO_EXTENSIONS.map((e) => `.${e}`).join(",");
    input.style.display = "none";
    input.addEventListener("change", () => {
      resolve(input.files?.[0] ?? null);
      input.remove();
    });
    input.addEventListener("cancel", () => {
      resolve(null);
      input.remove();
    });
    document.body.appendChild(input);
    input.click();
  });
}

/** Sin llavero en el navegador: localStorage con las mismas claves de siempre (sin cifrar). */
const webSecrets: SecretStore = {
  secure: false,
  async get(name) {
    try {
      return localStorage.getItem(`escriba.${name}`);
    } catch {
      return null;
    }
  },
  async set(name, value) {
    try {
      localStorage.setItem(`escriba.${name}`, value);
    } catch {
      // Sin almacenamiento: solo en memoria.
    }
  },
  async delete(name) {
    try {
      localStorage.removeItem(`escriba.${name}`);
    } catch {
      // Sin almacenamiento: nada que borrar.
    }
  },
};

/** Implementación de Platform para navegador: todo en memoria con Web Audio. */
export const webPlatform: Platform = {
  secrets: webSecrets,
  storage: idbStorage,
  // El navegador puede pedir permiso al usuario; si falla, quien llama lo ignora.
  readClipboardText: () => navigator.clipboard.readText(),
  async openExternal(url) {
    window.open(url, "_blank", "noopener,noreferrer");
  },

  async fingerprintOf(file): Promise<Fingerprint | null> {
    // En el navegador siempre hay un File; una ruta no tiene sentido aquí.
    if (file.kind !== "file") return null;
    return { size: file.file.size, lastModified: file.file.lastModified };
  },

  async pickAudioFile(): Promise<FileRef | null> {
    const file = await pickFile();
    return file ? { kind: "file", file, name: file.name } : null;
  },

  async openAudio(file, onProgress): Promise<AudioSource> {
    if (file.kind !== "file") {
      throw new Error("La versión web necesita un archivo (File), no una ruta.");
    }
    if (file.file.size > MAX_BYTES) {
      throw new Error(
        "El archivo supera los 500 MB: es demasiado grande para el navegador. Usa la app de escritorio.",
      );
    }
    return decodeToSource(await file.file.arrayBuffer(), onProgress);
  },

  async saveFile(suggestedName, data): Promise<void> {
    const ext = suggestedName.split(".").pop()?.toLowerCase() ?? "";
    const type = MIME_TYPES[ext] ?? "application/octet-stream";
    const url = URL.createObjectURL(new Blob([data as BlobPart], { type }));
    const a = document.createElement("a");
    a.href = url;
    a.download = suggestedName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  },

  subscribeFileDrop({ onDrop, onHover }) {
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;
    const onEnterOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      onHover?.(true);
    };
    const onLeave = (e: DragEvent) => {
      // relatedTarget nulo = el cursor salió de la ventana.
      if (e.relatedTarget === null) onHover?.(false);
    };
    const onDropEvent = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      onHover?.(false);
      const file = Array.from(e.dataTransfer?.files ?? []).find((f) => isSupportedFile(f.name));
      if (file) onDrop({ kind: "file", file, name: file.name });
    };
    window.addEventListener("dragenter", onEnterOver);
    window.addEventListener("dragover", onEnterOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDropEvent);
    return () => {
      window.removeEventListener("dragenter", onEnterOver);
      window.removeEventListener("dragover", onEnterOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDropEvent);
    };
  },
};
