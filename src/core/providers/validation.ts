/** Resultado de comprobar un código de acceso sin gastar cuota de transcripción. */
export type KeyValidation =
  | { ok: true }
  | { ok: false; reason: "invalid" | "network" | "rate-limit" | "unknown"; message: string };

/**
 * Hace una petición GET de solo lectura (sin ejecutar ningún modelo) y clasifica el resultado.
 * `isInvalid` decide qué respuestas con error significan "código incorrecto".
 */
export async function checkCredential(
  fetchFn: typeof fetch,
  url: string,
  headers: Record<string, string>,
  isInvalid: (status: number, body: string) => boolean,
): Promise<KeyValidation> {
  let res: Response;
  try {
    res = await fetchFn(url, { method: "GET", headers });
  } catch (e) {
    return { ok: false, reason: "network", message: (e as Error).message };
  }
  if (res.ok) return { ok: true };
  let body = "";
  try {
    body = await res.text();
  } catch {
    // cuerpo ilegible
  }
  const message = `HTTP ${res.status}`;
  if (res.status === 429) return { ok: false, reason: "rate-limit", message };
  if (isInvalid(res.status, body)) return { ok: false, reason: "invalid", message };
  return { ok: false, reason: "unknown", message };
}
