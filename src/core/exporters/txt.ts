import type { Segment } from "../types";

/** Pausa (s) a partir de la cual se abre un párrafo nuevo. */
const PARAGRAPH_GAP_SEC = 2;

/**
 * Agrupa los segmentos en párrafos: una pausa mayor de 2 s abre uno nuevo, y también un
 * segmento marcado con `paragraphStart` (el proveedor ya decidió el salto de párrafo).
 */
export function toParagraphs(segments: Segment[]): string[] {
  const paragraphs: string[] = [];
  let current: string[] = [];
  let prevEnd: number | undefined;

  for (const seg of segments) {
    const text = seg.text.trim();
    if (!text) continue;
    const gap = prevEnd !== undefined && seg.start - prevEnd > PARAGRAPH_GAP_SEC;
    if ((gap || seg.paragraphStart) && current.length) {
      paragraphs.push(current.join(" "));
      current = [];
    }
    current.push(text);
    prevEnd = seg.end;
  }
  if (current.length) paragraphs.push(current.join(" "));
  return paragraphs;
}

/** Texto plano: segmentos unidos en párrafos separados por línea en blanco. */
export function toTxt(segments: Segment[]): string {
  return toParagraphs(segments).join("\n\n");
}
