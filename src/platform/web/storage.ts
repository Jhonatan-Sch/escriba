import type { JobStorage, StorageKind } from "../index";

const DB_NAME = "escriba";
const DB_VERSION = 1;
const STORES: StorageKind[] = ["job", "history"];

let dbPromise: Promise<IDBDatabase> | null = null;

/** Abre (una sola vez) la base de datos con un almacén por tipo. */
function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("Este navegador no permite guardar datos."));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      for (const name of STORES) {
        if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("No se pudo abrir el almacenamiento."));
  });
  // Si falló, la siguiente llamada lo reintenta.
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
}

/** Ejecuta una operación sobre un almacén y espera a que la transacción termine. */
async function run<T>(
  kind: StorageKind,
  mode: IDBTransactionMode,
  op: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(kind, mode);
    const req = op(tx.objectStore(kind));
    // En escritura se espera a `complete` (datos confirmados); en lectura basta el resultado.
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error ?? new Error("Error de almacenamiento."));
    tx.onabort = () => reject(tx.error ?? new Error("Operación de almacenamiento cancelada."));
  });
}

/** Almacén web: IndexedDB, con los documentos tal cual (clonado estructurado, sin JSON). */
export const idbStorage: JobStorage = {
  async list(kind) {
    const keys = await run(kind, "readonly", (s) => s.getAllKeys());
    return keys.filter((k): k is string => typeof k === "string");
  },
  async read(kind, id) {
    const value = await run<unknown>(kind, "readonly", (s) => s.get(id));
    return value ?? null;
  },
  async write(kind, id, data) {
    await run(kind, "readwrite", (s) => s.put(data, id));
  },
  async delete(kind, id) {
    await run(kind, "readwrite", (s) => s.delete(id));
  },
};
