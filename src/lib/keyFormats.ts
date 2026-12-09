/** Formatos reconocibles de los códigos de acceso de cada servicio. */
export type KeyKind = "groq" | "gemini" | "cloudflareToken" | "cloudflareAccount";

const PATTERNS: Record<KeyKind, RegExp> = {
  groq: /^gsk_[A-Za-z0-9]{52}$/,
  gemini: /^AIza[A-Za-z0-9_-]{35}$/,
  cloudflareToken: /^[A-Za-z0-9_-]{40}$/,
  cloudflareAccount: /^[0-9a-fA-F]{32}$/,
};

/** Quita espacios y saltos de línea de los extremos. */
export function cleanKey(raw: string): string {
  return raw.trim();
}

/** El texto (recortado) tiene el formato esperado para ese servicio. */
export function matchesKeyFormat(kind: KeyKind, raw: string): boolean {
  return PATTERNS[kind].test(cleanKey(raw));
}

/** Muestra solo los 4 primeros y los 4 últimos caracteres: "gsk_…wxyz". */
export function maskKey(raw: string): string {
  const k = cleanKey(raw);
  if (k.length <= 8) return "…";
  return `${k.slice(0, 4)}…${k.slice(-4)}`;
}
