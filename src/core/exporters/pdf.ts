import type { DocumentContent } from "./document";
import { META_GRAY_RGB } from "./document";

/** Bytes de las fuentes TTF que se incrustan (el núcleo no las descarga: las aporta la UI). */
export interface PdfFonts {
  regular: Uint8Array;
  bold: Uint8Array;
}

/** El texto tiene caracteres que la fuente incrustada no cubre (p. ej. chino o japonés). */
export class PdfUnsupportedTextError extends Error {
  constructor() {
    super("Este idioma no se puede guardar en PDF todavía. Usa Word (.docx) o texto (.txt).");
    this.name = "PdfUnsupportedTextError";
  }
}

const MARGIN_MM = 20;
const PAGE_WIDTH_MM = 210;
const PAGE_HEIGHT_MM = 297;
const BODY_PT = 11;
const TITLE_PT = 20;
const META_PT = 9;
const PT_TO_MM = 25.4 / 72;
const LINE_FACTOR = 1.4;

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

/** Documento PDF A4 con la fuente incrustada: título, metadatos en gris y párrafos. */
export async function toPdf(content: DocumentContent, fonts: PdfFonts): Promise<Uint8Array> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
  doc.addFileToVFS("NotoSans-Regular.ttf", toBase64(fonts.regular));
  doc.addFont("NotoSans-Regular.ttf", "NotoSans", "normal");
  doc.addFileToVFS("NotoSans-Bold.ttf", toBase64(fonts.bold));
  doc.addFont("NotoSans-Bold.ttf", "NotoSans", "bold");

  // Comprobar la cobertura de la fuente antes de dibujar nada.
  doc.setFont("NotoSans", "normal");
  const metadata = (
    doc.getFont() as unknown as {
      metadata?: { cmap?: { unicode?: { codeMap?: Record<number, unknown> } } };
    }
  ).metadata;
  const codeMap = metadata?.cmap?.unicode?.codeMap;
  if (codeMap) {
    const all = [content.title, content.meta, ...content.paragraphs].join("");
    for (const ch of all) {
      if (/\s/.test(ch)) continue;
      if (!codeMap[ch.codePointAt(0)!]) throw new PdfUnsupportedTextError();
    }
  }

  const width = PAGE_WIDTH_MM - 2 * MARGIN_MM;
  let y = MARGIN_MM;

  const write = (
    text: string,
    style: "normal" | "bold",
    size: number,
    color: [number, number, number],
    gapAfter: number,
  ) => {
    doc.setFont("NotoSans", style);
    doc.setFontSize(size);
    doc.setTextColor(...color);
    const lineH = size * PT_TO_MM * LINE_FACTOR;
    for (const line of doc.splitTextToSize(text, width) as string[]) {
      if (y + lineH > PAGE_HEIGHT_MM - MARGIN_MM) {
        doc.addPage();
        y = MARGIN_MM;
      }
      // La coordenada y de jsPDF es la línea base del texto.
      doc.text(line, MARGIN_MM, y + size * PT_TO_MM);
      y += lineH;
    }
    y += gapAfter;
  };

  doc.setProperties({ title: content.title, creator: "Escriba" });
  write(content.title, "bold", TITLE_PT, [0, 0, 0], 2);
  write(content.meta, "normal", META_PT, META_GRAY_RGB, 8);
  for (const p of content.paragraphs) write(p, "normal", BODY_PT, [0, 0, 0], 3.5);

  return new Uint8Array(doc.output("arraybuffer"));
}
