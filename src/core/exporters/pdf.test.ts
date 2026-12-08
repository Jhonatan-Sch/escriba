import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PdfUnsupportedTextError, toPdf, type PdfFonts } from "./pdf";

const font = (n: string) =>
  new Uint8Array(readFileSync(new URL(`../../assets/fonts/${n}`, import.meta.url)));
const fonts: PdfFonts = { regular: font("NotoSans-Regular.ttf"), bold: font("NotoSans-Bold.ttf") };

describe("toPdf", () => {
  it("genera un PDF con la fuente incrustada (español y ruso)", async () => {
    const bytes = await toPdf(
      {
        title: "Reunión",
        meta: "Idioma: Español",
        paragraphs: ["Canción de la niña ñandú.", "Привет, мир!"],
      },
      fonts,
    );
    expect(Buffer.from(bytes.subarray(0, 4)).toString("latin1")).toBe("%PDF");
    expect(Buffer.from(bytes).toString("latin1")).toContain("/FontFile2");
  });

  it("pagina textos largos", async () => {
    const long = Array.from({ length: 80 }, () => "palabra ".repeat(60));
    const bytes = await toPdf({ title: "T", meta: "m", paragraphs: long }, fonts);
    const pages =
      Buffer.from(bytes)
        .toString("latin1")
        .match(/\/Type \/Page\b/g) ?? [];
    expect(pages.length).toBeGreaterThan(1);
  });

  it("rechaza caracteres que la fuente no cubre", async () => {
    await expect(
      toPdf({ title: "T", meta: "m", paragraphs: ["你好，世界"] }, fonts),
    ).rejects.toBeInstanceOf(PdfUnsupportedTextError);
  });
});
