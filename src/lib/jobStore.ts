import type { ChunkPlan, Segment, TranscriptionResult } from "@/core";
import type { Fingerprint, JobStorage } from "@/platform";

/**
 * Estado persistido de la app: el trabajo a medias (para pausar y reanudar) y el historial.
 * Lógica pura: toda la E/S pasa por un `JobStorage` que pone la plataforma.
 * El campo `version` permite migrar el formato en el futuro.
 */

/** Versión actual del formato de ambos documentos. */
export const FORMAT_VERSION = 1;

/** Máximo de transcripciones en el historial: al pasarlo se borra la más antigua. */
export const MAX_HISTORY = 50;

/** Diferencia máxima de duración (s) entre el audio guardado y el que se vuelve a abrir. */
export const DURATION_TOLERANCE_SEC = 0.5;

/** Trabajo en curso: lo necesario para continuar donde se quedó. */
export interface ActiveJob {
  version: 1;
  id: string;
  fileName: string;
  /** Ruta del archivo (escritorio) o `null` (web: hay que volver a elegirlo). */
  source: string | null;
  /** Tamaño y fecha del archivo, si se pudieron obtener. */
  fingerprint: Fingerprint | null;
  durationSec: number;
  /** Ajuste de idioma con el que empezó: "auto" o un código ISO. */
  language: string;
  /** Plan de trozos con el que se empezó (se conserva para que los cortes no cambien). */
  plans: ChunkPlan[];
  /** Resultados de los trozos terminados, por índice (las claves JSON son texto). */
  completed: Record<number, TranscriptionResult>;
  createdAt: number;
  updatedAt: number;
}

/** Transcripción terminada. Se guardan los datos: TXT, SRT, etc. se regeneran al exportar. */
export interface HistoryEntry {
  version: 1;
  id: string;
  fileName: string;
  createdAt: number;
  durationSec: number;
  /** Idioma detectado o usado, si se conoce. */
  language: string | null;
  segments: Segment[];
  /** Proveedor que transcribió cada trozo. */
  chunks: { provider: string }[];
  withoutTimestamps: boolean;
  elapsedSec: number;
}

// ---------------------------------------------------------------- Validación

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === "string";

function isSegment(v: unknown): v is Segment {
  return isObj(v) && isNum(v.start) && isNum(v.end) && isStr(v.text);
}

function isPlan(v: unknown): v is ChunkPlan {
  return isObj(v) && isNum(v.index) && isNum(v.start) && isNum(v.end);
}

function isResult(v: unknown): v is TranscriptionResult {
  return isObj(v) && isStr(v.provider) && Array.isArray(v.segments) && v.segments.every(isSegment);
}

function isFingerprint(v: unknown): v is Fingerprint {
  return isObj(v) && isNum(v.size) && isNum(v.lastModified);
}

/** Devuelve el trabajo si el JSON tiene la forma esperada; `null` si no (o es de otra versión). */
export function parseActiveJob(raw: unknown): ActiveJob | null {
  if (!isObj(raw) || raw.version !== FORMAT_VERSION) return null;
  if (!isStr(raw.id) || !isStr(raw.fileName) || !isNum(raw.durationSec)) return null;
  if (!isStr(raw.language) || !isNum(raw.createdAt) || !isNum(raw.updatedAt)) return null;
  if (raw.source !== null && !isStr(raw.source)) return null;
  if (raw.fingerprint !== null && !isFingerprint(raw.fingerprint)) return null;
  if (!Array.isArray(raw.plans) || !raw.plans.every(isPlan)) return null;
  if (!isObj(raw.completed) || !Object.values(raw.completed).every(isResult)) return null;
  return raw as unknown as ActiveJob;
}

/** Devuelve la entrada si el JSON tiene la forma esperada; `null` si no. */
export function parseHistoryEntry(raw: unknown): HistoryEntry | null {
  if (!isObj(raw) || raw.version !== FORMAT_VERSION) return null;
  if (!isStr(raw.id) || !isStr(raw.fileName) || !isNum(raw.createdAt)) return null;
  if (!isNum(raw.durationSec) || !isNum(raw.elapsedSec)) return null;
  if (raw.language !== null && !isStr(raw.language)) return null;
  if (typeof raw.withoutTimestamps !== "boolean") return null;
  if (!Array.isArray(raw.segments) || !raw.segments.every(isSegment)) return null;
  if (!Array.isArray(raw.chunks) || !raw.chunks.every((c) => isObj(c) && isStr(c.provider))) {
    return null;
  }
  return raw as unknown as HistoryEntry;
}

// ---------------------------------------------------------------- Reglas

/** Cuántos trozos lleva terminados el trabajo, y cuántos tiene en total (0 si aún sin plan). */
export function jobProgressCounts(job: ActiveJob): { done: number; total: number } {
  const done = Object.keys(job.completed).length;
  return { done, total: Math.max(job.plans.length, done) };
}

/**
 * ¿Es el mismo archivo? Si al guardar no se pudo obtener la huella, no se puede comprobar y
 * se acepta; si ahora no se puede obtener, no coincide.
 */
export function fingerprintMatches(saved: Fingerprint | null, current: Fingerprint | null) {
  if (saved === null) return true;
  if (current === null) return false;
  return saved.size === current.size && saved.lastModified === current.lastModified;
}

/** ¿El audio vuelto a abrir dura lo mismo que el guardado (con tolerancia)? */
export function durationMatches(savedSec: number, currentSec: number): boolean {
  return Math.abs(savedSec - currentSec) <= DURATION_TOLERANCE_SEC;
}

/**
 * ¿El archivo elegido corresponde al trabajo guardado? Sin ruta guardada (web) se exige
 * además el mismo nombre; en escritorio basta la huella (el archivo puede haberse renombrado).
 */
export function fileMatchesJob(
  job: ActiveJob,
  file: { name: string },
  fp: Fingerprint | null,
): boolean {
  if (job.source === null && file.name !== job.fileName) return false;
  return fingerprintMatches(job.fingerprint, fp);
}

/** Historial de más reciente a más antiguo. */
export function sortHistory(entries: HistoryEntry[]): HistoryEntry[] {
  return [...entries].sort((a, b) => b.createdAt - a.createdAt);
}

/** Ids que sobran para no pasar de `max` entradas (los más antiguos). */
export function idsToPrune(entries: HistoryEntry[], max = MAX_HISTORY): string[] {
  return sortHistory(entries)
    .slice(max)
    .map((e) => e.id);
}

/** Id nuevo para un trabajo (uuid; válido para el almacenamiento). */
export function newJobId(): string {
  return crypto.randomUUID();
}

// ---------------------------------------------------------------- Almacenamiento

/** Lee y valida todos los documentos de un tipo; los ilegibles se ignoran con un aviso. */
async function readAll<T>(
  storage: JobStorage,
  kind: "job" | "history",
  parse: (raw: unknown) => T | null,
): Promise<T[]> {
  let ids: string[];
  try {
    ids = await storage.list(kind);
  } catch (e) {
    console.warn(`[escriba] no se pudo listar «${kind}»:`, e);
    return [];
  }
  const out: T[] = [];
  for (const id of ids) {
    try {
      const raw = await storage.read(kind, id);
      const parsed = raw === null ? null : parse(raw);
      if (parsed) out.push(parsed);
      else console.warn(`[escriba] se ignora «${kind}/${id}»: formato no válido.`);
    } catch (e) {
      console.warn(`[escriba] se ignora «${kind}/${id}»: ilegible.`, e);
    }
  }
  return out;
}

/** El trabajo a medias, si lo hay (con uno solo a la vez; si hubiera varios, el más reciente). */
export async function loadActiveJob(storage: JobStorage): Promise<ActiveJob | null> {
  const jobs = await readAll(storage, "job", parseActiveJob);
  jobs.sort((a, b) => b.updatedAt - a.updatedAt);
  return jobs[0] ?? null;
}

export function saveActiveJob(storage: JobStorage, job: ActiveJob): Promise<void> {
  return storage.write("job", job.id, job);
}

export function clearActiveJob(storage: JobStorage, id: string): Promise<void> {
  return storage.delete("job", id);
}

/** Historial completo, de más reciente a más antiguo. */
export async function loadHistory(storage: JobStorage): Promise<HistoryEntry[]> {
  return sortHistory(await readAll(storage, "history", parseHistoryEntry));
}

/** Guarda una entrada y borra las más antiguas que superen el máximo. Devuelve el historial. */
export async function addHistoryEntry(
  storage: JobStorage,
  entry: HistoryEntry,
  max = MAX_HISTORY,
): Promise<HistoryEntry[]> {
  await storage.write("history", entry.id, entry);
  const all = await loadHistory(storage);
  const extra = idsToPrune(all, max);
  await Promise.all(extra.map((id) => storage.delete("history", id)));
  return all.filter((e) => !extra.includes(e.id));
}

export function deleteHistoryEntry(storage: JobStorage, id: string): Promise<void> {
  return storage.delete("history", id);
}

/** Borra todo el historial, incluso los documentos ilegibles. */
export async function clearHistory(storage: JobStorage): Promise<void> {
  const ids = await storage.list("history");
  await Promise.all(ids.map((id) => storage.delete("history", id)));
}
