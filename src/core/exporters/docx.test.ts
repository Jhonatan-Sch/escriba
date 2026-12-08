import { inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { toDocx } from "./docx";

/** Lee una entrada de un zip (primer encabezado local con ese nombre). */
function readZipEntry(zip: Buffer, entry: string): string {
  const name = Buffer.from(entry);
  const at = zip.indexOf(name);
  expect(at).toBeGreaterThan(0);
  const header = at - 30;
  const method = zip.readUInt16LE(header + 8);
  const compSize = zip.readUInt32LE(header + 18);
  const start = at + name.length + zip.readUInt16LE(header + 28);
  const raw = zip.subarray(start, start + compSize);
  return (method === 0 ? raw : inflateRawSync(raw)).toString("utf8");
}

describe("toDocx", () => {
  it("genera un zip con el texto en word/document.xml", async () => {
    const bytes = await toDocx({
      title: "Reunión",
      meta: "Idioma: Español",
      paragraphs: ["Primer párrafo con ñ.", "Segundo."],
    });
    expect(String.fromCharCode(bytes[0], bytes[1])).toBe("PK");
    const xml = readZipEntry(Buffer.from(bytes), "word/document.xml");
    expect(xml).toContain("Primer párrafo con ñ.");
    expect(xml).toContain("Reunión");
  });
});
