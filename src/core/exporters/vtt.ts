import { formatVttTimestamp } from "../time";
import type { Segment } from "../types";

/** Subtítulos WebVTT: cabecera "WEBVTT" y bloques separados por línea en blanco. */
export function toVtt(segments: Segment[]): string {
  const cues = segments.map(
    (s) => `${formatVttTimestamp(s.start)} --> ${formatVttTimestamp(s.end)}\n${s.text.trim()}\n`,
  );
  return ["WEBVTT\n", ...cues].join("\n");
}
