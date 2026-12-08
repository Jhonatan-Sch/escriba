import type { ChunkPlan } from "./chunker";
import type { Segment, TranscriptionResult } from "./types";

/**
 * Une los resultados de cada trozo en una sola lista de segmentos.
 * Desplaza los tiempos (relativos al trozo) y resuelve solapes con la regla del
 * punto medio: un segmento pertenece al trozo i si su punto medio cae en
 * [fronteraIzq_i, fronteraDer_i), con frontera = (start_{i+1} + end_i) / 2.
 */
export function mergeChunks(items: { plan: ChunkPlan; result: TranscriptionResult }[]): Segment[] {
  const sorted = [...items].sort((a, b) => a.plan.index - b.plan.index);
  const out: Segment[] = [];

  sorted.forEach(({ plan, result }, i) => {
    const prev = sorted[i - 1]?.plan;
    const next = sorted[i + 1]?.plan;
    const left = prev ? (plan.start + prev.end) / 2 : -Infinity;
    const right = next ? (next.start + plan.end) / 2 : Infinity;

    for (const seg of result.segments) {
      const text = seg.text.trim();
      if (!text) continue;
      const start = seg.start + plan.start;
      const end = seg.end + plan.start;
      const mid = (start + end) / 2;
      if (mid >= left && mid < right) {
        out.push(
          seg.paragraphStart ? { start, end, text, paragraphStart: true } : { start, end, text },
        );
      }
    }
  });

  return out.sort((a, b) => a.start - b.start);
}
