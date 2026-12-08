import type { DocumentContent } from "./document";
import { META_GRAY_HEX } from "./document";

/** Documento Word (.docx): título, línea de metadatos en gris y el texto en párrafos. */
export async function toDocx(content: DocumentContent): Promise<Uint8Array> {
  // Carga diferida: la librería solo se descarga al exportar.
  const { Document, HeadingLevel, Packer, Paragraph, TextRun } = await import("docx");
  const doc = new Document({
    title: content.title,
    creator: "Escriba",
    sections: [
      {
        children: [
          new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(content.title)] }),
          new Paragraph({
            spacing: { after: 300 },
            children: [new TextRun({ text: content.meta, color: META_GRAY_HEX, size: 20 })],
          }),
          ...content.paragraphs.map(
            (text) => new Paragraph({ spacing: { after: 160 }, children: [new TextRun(text)] }),
          ),
        ],
      },
    ],
  });
  // toArrayBuffer funciona igual en navegador y en Node.
  return new Uint8Array(await Packer.toArrayBuffer(doc));
}
