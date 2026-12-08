/** Datos comunes de los documentos exportados (DOCX y PDF). */
export interface DocumentContent {
  /** Título (el nombre del archivo, sin extensión). */
  title: string;
  /** Línea de metadatos bajo el título (idioma, duración, fecha), ya formateada. */
  meta: string;
  /** Texto en párrafos (ver `toParagraphs`). */
  paragraphs: string[];
}

/** Color gris de la línea de metadatos (hex sin '#') y su equivalente RGB. */
export const META_GRAY_HEX = "666666";
export const META_GRAY_RGB: [number, number, number] = [0x66, 0x66, 0x66];
