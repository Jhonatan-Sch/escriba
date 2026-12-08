/** Formatea segundos como "HH:MM:SS,mmm" (estilo SRT). */
export function formatTimestamp(seconds: number): string {
  const totalMs = Math.round(Math.max(0, seconds) * 1000);
  const ms = totalMs % 1000;
  const totalSeconds = Math.floor(totalMs / 1000);
  const s = totalSeconds % 60;
  const m = Math.floor(totalSeconds / 60) % 60;
  const h = Math.floor(totalSeconds / 3600);
  const pad = (n: number, len = 2) => String(n).padStart(len, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms, 3)}`;
}

/** Formatea segundos como "HH:MM:SS.mmm" (estilo WebVTT, con punto). */
export function formatVttTimestamp(seconds: number): string {
  return formatTimestamp(seconds).replace(",", ".");
}
