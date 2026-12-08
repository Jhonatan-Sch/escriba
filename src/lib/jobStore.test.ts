import { describe, expect, it, vi } from "vitest";
import type { JobStorage, StorageKind } from "@/platform";
import {
  addHistoryEntry,
  clearHistory,
  durationMatches,
  fileMatchesJob,
  fingerprintMatches,
  idsToPrune,
  jobProgressCounts,
  loadActiveJob,
  loadHistory,
  parseActiveJob,
  parseHistoryEntry,
  saveActiveJob,
  type ActiveJob,
  type HistoryEntry,
} from "./jobStore";

/** Almacén en memoria; los valores `"__roto__"` hacen que `read` lance (JSON dañado). */
function memoryStorage() {
  const data = new Map<string, unknown>();
  const key = (k: StorageKind, id: string) => `${k}/${id}`;
  const storage: JobStorage = {
    async list(kind) {
      return [...data.keys()].filter((k) => k.startsWith(`${kind}/`)).map((k) => k.split("/")[1]);
    },
    async read(kind, id) {
      const v = data.get(key(kind, id));
      if (v === "__roto__") throw new SyntaxError("JSON dañado");
      return v ?? null;
    },
    async write(kind, id, v) {
      data.set(key(kind, id), JSON.parse(JSON.stringify(v)));
    },
    async delete(kind, id) {
      data.delete(key(kind, id));
    },
  };
  return { storage, data, key };
}

const job = (over: Partial<ActiveJob> = {}): ActiveJob => ({
  version: 1,
  id: "job-1",
  fileName: "entrevista.mp3",
  source: "C:\\audio\\entrevista.mp3",
  fingerprint: { size: 100, lastModified: 5 },
  durationSec: 1200,
  language: "auto",
  plans: [
    { index: 0, start: 0, end: 600 },
    { index: 1, start: 600, end: 1200 },
  ],
  completed: { 0: { segments: [{ start: 1, end: 2, text: "hola" }], provider: "local" } },
  createdAt: 1,
  updatedAt: 2,
  ...over,
});

const entry = (id: string, createdAt: number): HistoryEntry => ({
  version: 1,
  id,
  fileName: `${id}.mp3`,
  createdAt,
  durationSec: 10,
  language: "es",
  segments: [{ start: 0, end: 1, text: "x" }],
  chunks: [{ provider: "local" }],
  withoutTimestamps: false,
  elapsedSec: 3,
});

describe("validación de formato", () => {
  it("acepta un trabajo bien formado, también tras pasar por JSON", () => {
    const j = job();
    expect(parseActiveJob(JSON.parse(JSON.stringify(j)))).toEqual(j);
    expect(jobProgressCounts(j)).toEqual({ done: 1, total: 2 });
  });

  it("rechaza versión distinta, campos que faltan y tipos erróneos", () => {
    expect(parseActiveJob({ ...job(), version: 2 })).toBeNull();
    expect(parseActiveJob({ ...job(), id: 3 })).toBeNull();
    expect(parseActiveJob({ ...job(), plans: [{ index: "0" }] })).toBeNull();
    expect(parseActiveJob({ ...job(), completed: { 0: { provider: "x" } } })).toBeNull();
    expect(parseActiveJob(null)).toBeNull();
    expect(parseActiveJob("texto")).toBeNull();
    expect(parseHistoryEntry({ ...entry("a", 1), segments: "no" })).toBeNull();
    expect(parseHistoryEntry({ ...entry("a", 1), version: 9 })).toBeNull();
    expect(parseHistoryEntry(entry("a", 1))).toEqual(entry("a", 1));
  });
});

describe("reglas de reanudación", () => {
  it("compara la huella", () => {
    const fp = { size: 1, lastModified: 2 };
    expect(fingerprintMatches(fp, { ...fp })).toBe(true);
    expect(fingerprintMatches(fp, { size: 2, lastModified: 2 })).toBe(false);
    expect(fingerprintMatches(fp, { size: 1, lastModified: 3 })).toBe(false);
    expect(fingerprintMatches(fp, null)).toBe(false);
    expect(fingerprintMatches(null, fp)).toBe(true);
  });

  it("la duración admite hasta 0,5 s de diferencia", () => {
    expect(durationMatches(100, 100.4)).toBe(true);
    expect(durationMatches(100, 99.5)).toBe(true);
    expect(durationMatches(100, 100.6)).toBe(false);
  });

  it("en web (sin ruta) exige el mismo nombre; en escritorio basta la huella", () => {
    const fp = { size: 100, lastModified: 5 };
    const web = job({ source: null });
    expect(fileMatchesJob(web, { name: "entrevista.mp3" }, fp)).toBe(true);
    expect(fileMatchesJob(web, { name: "otro.mp3" }, fp)).toBe(false);
    expect(fileMatchesJob(job(), { name: "renombrado.mp3" }, fp)).toBe(true);
    expect(fileMatchesJob(job(), { name: "entrevista.mp3" }, { size: 1, lastModified: 5 })).toBe(
      false,
    );
  });
});

describe("trabajo en curso", () => {
  it("guarda y recupera; un JSON ilegible se ignora con aviso", async () => {
    const { storage, data } = memoryStorage();
    expect(await loadActiveJob(storage)).toBeNull();
    await saveActiveJob(storage, job());
    expect(await loadActiveJob(storage)).toEqual(job());

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    data.set("job/roto", "__roto__");
    data.set("job/raro", { version: 1 });
    expect(await loadActiveJob(storage)).toEqual(job());
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it("con varios, devuelve el más reciente", async () => {
    const { storage } = memoryStorage();
    await saveActiveJob(storage, job({ id: "a", updatedAt: 1 }));
    await saveActiveJob(storage, job({ id: "b", updatedAt: 9 }));
    expect((await loadActiveJob(storage))?.id).toBe("b");
  });
});

describe("historial", () => {
  it("ordena de más reciente a más antiguo y se queda con 50", async () => {
    const { storage } = memoryStorage();
    for (let i = 0; i < 52; i++) await addHistoryEntry(storage, entry(`e${i}`, i));
    const all = await loadHistory(storage);
    expect(all).toHaveLength(50);
    expect(all[0].id).toBe("e51");
    expect(all[49].id).toBe("e2"); // e0 y e1, las más antiguas, se borraron
  });

  it("idsToPrune devuelve las más antiguas", () => {
    const es = [entry("a", 3), entry("b", 1), entry("c", 2)];
    expect(idsToPrune(es, 2)).toEqual(["b"]);
    expect(idsToPrune(es, 5)).toEqual([]);
  });

  it("borrar todo vacía el historial, también lo ilegible", async () => {
    const { storage, data } = memoryStorage();
    await addHistoryEntry(storage, entry("a", 1));
    data.set("history/roto", "__roto__");
    await clearHistory(storage);
    expect([...data.keys()].filter((k) => k.startsWith("history/"))).toEqual([]);
  });
});
