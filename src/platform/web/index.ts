import type { AudioSource } from "@/core";
import { AUDIO_EXTENSIONS } from "../extensions";
import type { FileRef, Platform } from "../index";
import { decodeToSource } from "./decode";

/** Por encima de este tamaño la decodificación en memoria del navegador es poco fiable. */
const MAX_BYTES = 500 * 1024 * 1024;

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

/** Implementación de Platform para navegador: todo en memoria con Web Audio. */
export const webPlatform: Platform = {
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

  async saveTextFile(suggestedName, contents): Promise<void> {
    const url = URL.createObjectURL(new Blob([contents], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = suggestedName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  },
};
