import { describe, expect, it, vi } from "vitest";
import type { SecretStore } from "@/platform";
import { loadSecrets, saveSecret, type KeyValueStorage } from "./secrets";

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const storage: KeyValueStorage = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
  return { storage, data };
}

function fakeStore(
  initial: Record<string, string> = {},
  opts: { secure?: boolean; failGet?: boolean; failSet?: boolean; corrupt?: boolean } = {},
) {
  const data = new Map(Object.entries(initial));
  const store: SecretStore = {
    secure: opts.secure ?? true,
    get: async (n) => {
      if (opts.failGet) throw new Error("falla");
      const v = data.get(n) ?? null;
      return opts.corrupt && v !== null ? v + "x" : v;
    },
    set: async (n, v) => {
      if (opts.failSet) throw new Error("falla");
      data.set(n, v);
    },
    delete: async (n) => {
      if (opts.failSet) throw new Error("falla");
      data.delete(n);
    },
  };
  return { store, data };
}

vi.spyOn(console, "warn").mockImplementation(() => {});

describe("loadSecrets", () => {
  it("migra de localStorage al almacén y borra el original tras verificar", async () => {
    const { store, data } = fakeStore();
    const { storage, data: local } = fakeStorage({
      "escriba.groqApiKey": "gsk_1",
      "escriba.cloudflareAccountId": "acc",
    });
    const r = await loadSecrets(store, storage);
    expect(r.values.groqApiKey).toBe("gsk_1");
    expect(r.fellBack).toBe(false);
    expect(data.get("groqApiKey")).toBe("gsk_1");
    expect(local.has("escriba.groqApiKey")).toBe(false);
    // El ID de cuenta no es secreto: no se toca.
    expect(local.get("escriba.cloudflareAccountId")).toBe("acc");
  });

  it("si el almacén ya tiene valor, gana y se borra el de localStorage", async () => {
    const { store, data } = fakeStore({ geminiApiKey: "nuevo" });
    const { storage, data: local } = fakeStorage({ "escriba.geminiApiKey": "viejo" });
    const r = await loadSecrets(store, storage);
    expect(r.values.geminiApiKey).toBe("nuevo");
    expect(data.get("geminiApiKey")).toBe("nuevo");
    expect(local.has("escriba.geminiApiKey")).toBe(false);
  });

  it("no borra la clave si la escritura falla", async () => {
    const { store } = fakeStore({}, { failSet: true });
    const { storage, data: local } = fakeStorage({ "escriba.groqApiKey": "gsk_1" });
    const r = await loadSecrets(store, storage);
    expect(r.values.groqApiKey).toBe("gsk_1");
    expect(r.fellBack).toBe(true);
    expect(local.get("escriba.groqApiKey")).toBe("gsk_1");
  });

  it("no borra la clave si la lectura de verificación no coincide", async () => {
    const { store } = fakeStore({}, { corrupt: true });
    const { storage, data: local } = fakeStorage({ "escriba.groqApiKey": "gsk_1" });
    const r = await loadSecrets(store, storage);
    expect(r.values.groqApiKey).toBe("gsk_1");
    expect(r.fellBack).toBe(true);
    expect(local.get("escriba.groqApiKey")).toBe("gsk_1");
  });

  it("si el almacén falla al leer, usa localStorage sin romperse", async () => {
    const { store } = fakeStore({}, { failGet: true });
    const { storage, data: local } = fakeStorage({ "escriba.cloudflareToken": "tok" });
    const r = await loadSecrets(store, storage);
    expect(r.values.cloudflareToken).toBe("tok");
    expect(r.fellBack).toBe(true);
    expect(local.get("escriba.cloudflareToken")).toBe("tok");
  });

  it("si el almacén falla al leer y no hay ningún código guardado, no marca aviso", async () => {
    const { store } = fakeStore({}, { failGet: true });
    const { storage } = fakeStorage();
    const r = await loadSecrets(store, storage);
    expect(r.fellBack).toBe(false);
  });

  it("sin almacén seguro (web) solo lee, sin migrar ni marcar aviso", async () => {
    const { storage, data: local } = fakeStorage({ "escriba.groqApiKey": "gsk_1" });
    const store: SecretStore = {
      secure: false,
      get: async (n) => storage.getItem(`escriba.${n}`),
      set: async (n, v) => storage.setItem(`escriba.${n}`, v),
      delete: async (n) => storage.removeItem(`escriba.${n}`),
    };
    const r = await loadSecrets(store, storage);
    expect(r.values.groqApiKey).toBe("gsk_1");
    expect(r.fellBack).toBe(false);
    expect(local.get("escriba.groqApiKey")).toBe("gsk_1");
  });
});

describe("saveSecret", () => {
  it("escribe en el almacén y limpia cualquier copia local", async () => {
    const { store, data } = fakeStore();
    const { storage, data: local } = fakeStorage({ "escriba.groqApiKey": "viejo" });
    expect(await saveSecret(store, storage, "groqApiKey", "nuevo")).toEqual({ fellBack: false });
    expect(data.get("groqApiKey")).toBe("nuevo");
    expect(local.has("escriba.groqApiKey")).toBe(false);
  });

  it("vaciar el valor borra el secreto", async () => {
    const { store, data } = fakeStore({ groqApiKey: "x" });
    const { storage } = fakeStorage();
    await saveSecret(store, storage, "groqApiKey", "");
    expect(data.has("groqApiKey")).toBe(false);
  });

  it("si el almacén falla, guarda en localStorage y avisa", async () => {
    const { store } = fakeStore({}, { failSet: true });
    const { storage, data: local } = fakeStorage();
    expect(await saveSecret(store, storage, "geminiApiKey", "k")).toEqual({ fellBack: true });
    expect(local.get("escriba.geminiApiKey")).toBe("k");
  });

  it("si el almacén falla al vaciar, quita también la copia local", async () => {
    const { store } = fakeStore({}, { failSet: true });
    const { storage, data: local } = fakeStorage({ "escriba.geminiApiKey": "k" });
    const r = await saveSecret(store, storage, "geminiApiKey", "");
    expect(local.has("escriba.geminiApiKey")).toBe(false);
    // Y lo dice: el código puede seguir en el almacén, no se da por borrado.
    expect(r).toEqual({ fellBack: false, deleteFailed: true });
  });
});
