import { formatTimestamp } from "../time";
import type { Segment } from "../types";

/** Subtítulos SRT estándar (índice desde 1, bloques separados por línea en blanco). */
export function toSrt(segments: Segment[]): string {
  return segments
    .map(
      (s, i) =>
        `${i + 1}\n${formatTimestamp(s.start)} --> ${formatTimestamp(s.end)}\n${s.text.trim()}\n`,
    )
    .join("\n");
}
