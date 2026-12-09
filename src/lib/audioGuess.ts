/** Bytes por segundo típicos: audio comprimido (~128 kb/s) y sin comprimir (WAV 44,1 kHz). */
const COMPRESSED_BPS = 16_000;
const UNCOMPRESSED_BPS = 176_400;

const COMPRESSED = new Set(["mp3", "m4a", "ogg", "opus", "aac"]);
const UNCOMPRESSED = new Set(["wav", "flac"]);

/**
 * Duración aproximada (s) a partir del tamaño, para sugerir el modo rápido sin decodificar el
 * archivo. Es solo una pista: `null` en video, donde el tamaño no dice nada del audio.
 */
export function guessAudioSeconds(fileName: string, sizeBytes: number): number | null {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  if (!(sizeBytes > 0)) return null;
  if (COMPRESSED.has(ext)) return sizeBytes / COMPRESSED_BPS;
  if (UNCOMPRESSED.has(ext)) return sizeBytes / UNCOMPRESSED_BPS;
  return null;
}
