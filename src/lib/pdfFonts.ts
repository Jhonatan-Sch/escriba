import type { PdfFonts } from "@/core";
import regularUrl from "@/assets/fonts/NotoSans-Regular.ttf?url";
import boldUrl from "@/assets/fonts/NotoSans-Bold.ttf?url";

let cached: Promise<PdfFonts> | null = null;

async function fetchBytes(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error("No se pudo cargar la fuente del PDF.");
  return new Uint8Array(await res.arrayBuffer());
}

/** Descarga (una sola vez) las fuentes Noto Sans que se incrustan en los PDF. */
export function loadPdfFonts(): Promise<PdfFonts> {
  cached ??= Promise.all([fetchBytes(regularUrl), fetchBytes(boldUrl)])
    .then(([regular, bold]) => ({ regular, bold }))
    .catch((e) => {
      cached = null;
      throw e;
    });
  return cached;
}
