/** Idiomas ofrecidos (código ISO 639-1 → nombre en español). */
export const LANGUAGE_NAMES: Record<string, string> = {
  es: "Español",
  en: "Inglés",
  pt: "Portugués",
  fr: "Francés",
  de: "Alemán",
  it: "Italiano",
};

export const LANGUAGE_CODES = Object.keys(LANGUAGE_NAMES);

/** Nombre legible de un idioma detectado; admite códigos o nombres en inglés de Whisper. */
export function languageName(code: string | undefined): string {
  if (!code) return "no detectado";
  return LANGUAGE_NAMES[code.toLowerCase()] ?? code;
}
