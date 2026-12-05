import type { AudioSource } from "@/core";
import { encodeWav16 } from "./wav";

const TARGET_RATE = 16000;

/** Decodifica el audio y lo deja en mono 16 kHz como Int16Array. */
async function decodeToMono16k(data: ArrayBuffer): Promise<Int16Array> {
  const ctx = new AudioContext();
  let decoded: AudioBuffer;
  try {
    decoded = await ctx.decodeAudioData(data);
  } catch {
    throw new Error("No se pudo decodificar este archivo de audio (formato no soportado).");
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

/**
 * Decodifica con Web Audio (WebView2 o navegador) y devuelve un AudioSource en memoria.
 * Compartida por la plataforma web y el fallback de escritorio.
 */
export async function decodeToSource(
  data: ArrayBuffer,
  onProgress?: (fraction: number) => void,
): Promise<AudioSource> {
  onProgress?.(0);
  let samples: Int16Array | null = await decodeToMono16k(data);
  onProgress?.(1);
  return {
    durationSec: samples.length / TARGET_RATE,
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
}
