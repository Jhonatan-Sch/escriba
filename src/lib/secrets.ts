import type { SecretStore } from "@/platform";

/** Secretos que se guardan en el almacén seguro (el ID de cuenta de Cloudflare no lo es). */
export const SECRET_NAMES = ["groqApiKey", "cloudflareToken", "geminiApiKey"] as const;
export type SecretName = (typeof SECRET_NAMES)[number];
export type SecretValues = Record<SecretName, string>;

/** Subconjunto de `Storage` que usamos (permite simularlo en los tests). */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Clave de localStorage que usa la app desde siempre para cada secreto. */
export function legacyKey(name: SecretName): string {
  return `escriba.${name}`;
}

export function emptySecrets(): SecretValues {
  return { groqApiKey: "", cloudflareToken: "", geminiApiKey: "" };
}

export interface LoadResult {
  values: SecretValues;
  /** Algún valor tuvo que quedarse en localStorage porque el almacén seguro falló. */
  fellBack: boolean;
}

function readLocal(storage: KeyValueStorage, name: SecretName): string {
  try {
    return storage.getItem(legacyKey(name)) ?? "";
  } catch {
    return "";
  }
}

function removeLocal(storage: KeyValueStorage, name: SecretName) {
  try {
    storage.removeItem(legacyKey(name));
  } catch {
    // Sin almacenamiento: nada que borrar.
  }
}

/**
 * Carga los secretos y, si el almacén es seguro, migra los que sigan en localStorage.
 * Nunca pierde una clave: solo se borra de localStorage tras comprobar que el almacén
 * seguro la devuelve idéntica. Si el almacén falla, se usa el valor de localStorage.
 */
export async function loadSecrets(
  store: SecretStore,
  storage: KeyValueStorage,
): Promise<LoadResult> {
  const values = emptySecrets();
  let fellBack = false;

  for (const name of SECRET_NAMES) {
    // En web el almacén ya es localStorage: no hay nada que migrar.
    if (!store.secure) {
      try {
        values[name] = (await store.get(name)) ?? "";
      } catch {
        values[name] = readLocal(storage, name);
      }
      continue;
    }

    const local = readLocal(storage, name);
    let stored: string | null;
    try {
      stored = await store.get(name);
    } catch (e) {
      console.warn(`No se pudo leer «${name}» del almacén seguro; se usa el valor local.`, e);
      values[name] = local;
      // Solo hay algo sin cifrar si de verdad quedaba un código en localStorage.
      if (local) fellBack = true;
      continue;
    }

    if (stored) {
      // Si el almacén ya tiene valor, gana; el de localStorage sobra.
      values[name] = stored;
      if (local) removeLocal(storage, name);
    } else if (local) {
      values[name] = local;
      try {
        await store.set(name, local);
        if ((await store.get(name)) === local) {
          removeLocal(storage, name);
        } else {
          throw new Error("El valor leído no coincide con el escrito.");
        }
      } catch (e) {
        console.warn(`No se pudo migrar «${name}» al almacén seguro; sigue en localStorage.`, e);
        fellBack = true;
      }
    }
  }
  return { values, fellBack };
}

/**
 * Guarda un secreto (o lo borra si `value` está vacío). Si el almacén seguro falla, lo deja
 * en localStorage y devuelve `fellBack: true`. Si falla al BORRAR, devuelve `deleteFailed: true`:
 * el código podría seguir en el almacén (y reaparecer al reiniciar), así que no se da por borrado.
 */
export async function saveSecret(
  store: SecretStore,
  storage: KeyValueStorage,
  name: SecretName,
  value: string,
): Promise<{ fellBack: boolean; deleteFailed?: boolean }> {
  try {
    if (value === "") await store.delete(name);
    else await store.set(name, value);
    // Ya está a salvo en el almacén: que no quede una copia sin cifrar.
    if (store.secure) removeLocal(storage, name);
    return { fellBack: false };
  } catch (e) {
    if (value === "") {
      console.warn(`No se pudo borrar «${name}» del almacén seguro.`, e);
      removeLocal(storage, name);
      return { fellBack: false, deleteFailed: true };
    }
    console.warn(`No se pudo guardar «${name}» en el almacén seguro; se usa localStorage.`, e);
    try {
      storage.setItem(legacyKey(name), value);
    } catch {
      // Sin almacenamiento: solo en memoria.
    }
    return { fellBack: true };
  }
}
