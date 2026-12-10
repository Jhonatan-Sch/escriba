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

/** Índice "nombre en inglés" → código, construido una sola vez (Whisper en la nube devuelve "spanish"). */
let englishIndex: Map<string, string> | null = null;

function codeFromEnglishName(name: string): string | undefined {
  if (!englishIndex) {
    englishIndex = new Map();
    const en = new Intl.DisplayNames(["en"], { type: "language", fallback: "none" });
    const letters = "abcdefghijklmnopqrstuvwxyz";
    for (const a of letters) {
      for (const b of letters) {
        const name = en.of(a + b);
        if (name) englishIndex.set(name.toLowerCase(), a + b);
      }
    }
  }
  return englishIndex.get(name);
}

function spanishName(code: string): string | undefined {
  const known = LANGUAGE_NAMES[code];
  if (known) return known;
  try {
    const es = new Intl.DisplayNames(["es"], { type: "language", fallback: "none" });
    const name = es.of(code);
    return name ? name.charAt(0).toUpperCase() + name.slice(1) : undefined;
  } catch {
    return undefined; // código con formato no válido
  }
}

/** Nombre en español de un idioma detectado; admite códigos ("es") o nombres en inglés ("spanish"). */
export function languageName(code: string | undefined): string {
  if (!code) return "no detectado";
  const key = code.trim().toLowerCase();
  const asCode = key.length <= 3 ? key : codeFromEnglishName(key);
  return (asCode && spanishName(asCode)) ?? code;
}
