import type { AudioSource } from "@/core";
import { AUDIO_EXTENSIONS } from "../extensions";
import type { FileRef, Platform } from "../index";
import { encodeWav16 } from "./wav";

const TARGET_RATE = 16000;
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

/** Decodifica el archivo y lo deja en mono 16 kHz como Int16Array. */
async function decodeToMono16k(file: File): Promise<Int16Array> {
  const data = await file.arrayBuffer();
  const ctx = new AudioContext();
  let decoded: AudioBuffer;
  try {
    decoded = await ctx.decodeAudioData(data);
  } catch {
    throw new Error(
      "El navegador no pudo decodificar este archivo. Prueba con la app de escritorio.",
    );
  } finally {
    void ctx.close();
  }
  const length = Math.max(1, Math.ceil(decoded.duration * TARGET_RATE));
  const offline = new OfflineAudioContext(1, length, TARGET_RATE);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination); // la mezcla a mono la hace el propio contexto de 1 canal
  source.start();
  const rendered = await offline.startRendering();
  const floats = rendered.getChannelData(0);
  const out = new Int16Array(floats.length);
  for (let i = 0; i < floats.length; i++) {
    const s = Math.max(-1, Math.min(1, floats[i]));
    out[i] = Math.round(s * 32767);
  }
  return out;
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
    onProgress?.(0);
    let samples: Int16Array | null = await decodeToMono16k(file.file);
    onProgress?.(1);
    const durationSec = samples.length / TARGET_RATE;
    return {
      durationSec,
      async readChunk(startSec, endSec) {
        if (!samples) throw new Error("El audio ya fue liberado.");
        const from = Math.min(samples.length, Math.max(0, Math.round(startSec * TARGET_RATE)));
        const to = Math.min(samples.length, Math.max(from, Math.round(endSec * TARGET_RATE)));
        const wav = encodeWav16(samples.subarray(from, to), TARGET_RATE);
        return new Blob([wav.buffer as ArrayBuffer], { type: "audio/wav" });
      },
      async release() {
        samples = null;
      },
    };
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
