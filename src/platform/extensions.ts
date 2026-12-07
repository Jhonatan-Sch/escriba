/** Extensiones de audio/video que la app acepta importar. */
export const AUDIO_EXTENSIONS = [
  "mp3",
  "m4a",
  "wav",
  "flac",
  "ogg",
  "opus",
  "aac",
  "mp4",
  "mkv",
  "mov",
  "webm",
] as const;

/** Indica si el nombre de archivo tiene una extensión de audio/video admitida. */
export function isSupportedFile(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return (AUDIO_EXTENSIONS as readonly string[]).includes(ext);
}
