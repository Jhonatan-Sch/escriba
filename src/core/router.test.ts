import { describe, expect, it, vi } from "vitest";
import {
  AllProvidersFailedError,
  AuthError,
  FatalProviderError,
  RateLimitError,
  TransientError,
} from "./errors";
import { JobAbortedError } from "./job";
import { createMemoryCooldownStore, createRouter } from "./router";
import type { RouterEvent, RouterOptions } from "./router";
import type { Provider } from "./types";

type Behavior = (call: number) => Error | void;

const fake = (
  id: string,
  behavior: Behavior = () => {},
  caps: Partial<Provider["capabilities"]> = {},
): Provider & { calls: number } => {
  const p = {
    id,
    calls: 0,
    capabilities: { timestamps: true, maxBytes: 1000, ...caps },
    async transcribe() {
      const r = behavior(p.calls++);
      if (r instanceof Error) throw r;
      return { segments: [{ start: 0, end: 1, text: id }], provider: id };
    },
  };
  return p;
};

const blob = (size = 10) => new Blob([new Uint8Array(size)]);

function setup(providers: Provider[], extra: Partial<RouterOptions> = {}) {
  const events: RouterEvent[] = [];
  let t = 1_000_000;
  const sleep = vi.fn(async () => {});
  const router = createRouter({
    providers,
    now: () => t,
    sleep,
    onEvent: (e) => events.push(e),
    ...extra,
  });
  return {
    router,
    events,
    sleep,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

describe("createRouter", () => {
  it("usa el primero y devuelve el id del proveedor real", async () => {
    const a = fake("a");
    const b = fake("b");
    const { router, events } = setup([a, b]);
    expect(router.id).toBe("router");
    const r = await router.transcribe(blob(), {});
    expect(r.provider).toBe("a");
    expect(b.calls).toBe(0);
    expect(events).toEqual([{ type: "attempt", providerId: "a" }]);
  });

  it("429: hace fallback, enfría y respeta el enfriamiento hasta que expira", async () => {
    const a = fake("a", (n) => (n === 0 ? new RateLimitError("x", "a", 30) : undefined));
    const b = fake("b");
    const { router, events, advance } = setup([a, b]);
    expect((await router.transcribe(blob(), {})).provider).toBe("b");
    expect(events).toContainEqual({ type: "fallback", from: "a", to: "b", reason: "rate-limit" });
    expect((await router.transcribe(blob(), {})).provider).toBe("b");
    expect(a.calls).toBe(1);
    expect(events).toContainEqual({ type: "skipped", providerId: "a", reason: "cooldown" });
    advance(30_001);
    expect((await router.transcribe(blob(), {})).provider).toBe("a");
  });

  it("429 sin retry-after usa defaultCooldownSec", async () => {
    const a = fake("a", () => new RateLimitError("x", "a"));
    const b = fake("b");
    const store = createMemoryCooldownStore();
    const { router } = setup([a, b], { cooldowns: store, defaultCooldownSec: 10 });
    await router.transcribe(blob(), {});
    expect(store.get("a")).toBe(1_000_000 + 10_000);
  });

  it("transitorio con reintento exitoso (espera 1 s)", async () => {
    const a = fake("a", (n) => (n === 0 ? new TransientError("x", "a") : undefined));
    const b = fake("b");
    const { router, sleep } = setup([a, b]);
    expect((await router.transcribe(blob(), {})).provider).toBe("a");
    expect(a.calls).toBe(2);
    expect(sleep).toHaveBeenCalledWith(1000);
    expect(b.calls).toBe(0);
  });

  it("transitorio doble: fallback sin enfriar", async () => {
    const a = fake("a", () => new TransientError("x", "a"));
    const b = fake("b");
    const store = createMemoryCooldownStore();
    const { router, events } = setup([a, b], { cooldowns: store });
    expect((await router.transcribe(blob(), {})).provider).toBe("b");
    expect(a.calls).toBe(2);
    expect(store.get("a")).toBeUndefined();
    expect(events).toContainEqual({ type: "fallback", from: "a", to: "b", reason: "transient" });
  });

  it("auth deshabilita el proveedor para el resto de la vida del router", async () => {
    const a = fake("a", () => new AuthError("x", "a"));
    const b = fake("b");
    const { router, events } = setup([a, b]);
    await router.transcribe(blob(), {});
    await router.transcribe(blob(), {});
    expect(a.calls).toBe(1);
    expect(events).toContainEqual({ type: "fallback", from: "a", to: "b", reason: "auth" });
    expect(events).toContainEqual({ type: "skipped", providerId: "a", reason: "disabled" });
  });

  it("auth en el único proveedor: AllProvidersFailedError con la causa", async () => {
    const a = fake("a", () => new AuthError("x", "a"));
    const { router } = setup([a]);
    await router.transcribe(blob(), {}).catch(() => {});
    const err = await router.transcribe(blob(), {}).catch((e) => e);
    expect(err).toBeInstanceOf(AllProvidersFailedError);
    expect(err.causes[0].error).toBeInstanceOf(AuthError);
  });

  it("error fatal pasa al siguiente", async () => {
    const a = fake("a", () => new FatalProviderError("x", "a"));
    const b = fake("b");
    const { router, events } = setup([a, b]);
    expect((await router.transcribe(blob(), {})).provider).toBe("b");
    expect(events).toContainEqual({ type: "fallback", from: "a", to: "b", reason: "fatal" });
  });

  it("salta proveedores cuyo máximo es menor que el trozo", async () => {
    const a = fake("a", () => {}, { maxBytes: 5 });
    const b = fake("b");
    const { router, events } = setup([a, b]);
    expect((await router.transcribe(blob(10), {})).provider).toBe("b");
    expect(a.calls).toBe(0);
    expect(events).toContainEqual({ type: "skipped", providerId: "a", reason: "too-large" });
  });

  it("capacidades: maxBytes es el máximo y timestamps depende de los elegibles", () => {
    const a = fake("a", () => {}, { maxBytes: 5, timestamps: false });
    const b = fake("b", () => {}, { maxBytes: 50 });
    const c = fake("c", () => {}, { maxBytes: 20 });
    expect(setup([a, b, c]).router.capabilities).toEqual({ timestamps: true, maxBytes: 50 });
    expect(setup([a], { requireTimestamps: false }).router.capabilities.timestamps).toBe(false);
  });

  it("salta proveedores sin marcas de tiempo, salvo que no se requieran", async () => {
    const a = fake("a", () => {}, { timestamps: false });
    const b = fake("b");
    const s1 = setup([a, b]);
    expect((await s1.router.transcribe(blob(), {})).provider).toBe("b");
    expect(s1.events).toContainEqual({ type: "skipped", providerId: "a", reason: "no-timestamps" });
    const s2 = setup([a, b], { requireTimestamps: false });
    expect((await s2.router.transcribe(blob(), {})).provider).toBe("a");
  });

  it("todos enfriados: RateLimitError con el menor tiempo restante", async () => {
    const a = fake("a", () => new RateLimitError("x", "a", 40));
    const b = fake("b", () => new RateLimitError("x", "b", 20));
    const { router, advance } = setup([a, b]);
    const e1 = await router.transcribe(blob(), {}).catch((e) => e);
    expect(e1).toBeInstanceOf(RateLimitError);
    expect(e1.providerId).toBe("router");
    expect(e1.retryAfterSec).toBe(20);
    advance(5000);
    const e2 = await router.transcribe(blob(), {}).catch((e) => e);
    expect(e2).toBeInstanceOf(RateLimitError);
    expect(e2.retryAfterSec).toBe(15);
    expect(a.calls + b.calls).toBe(2);
  });

  it("todos fallan: AllProvidersFailedError con las causas", async () => {
    const ea = new FatalProviderError("x", "a");
    const eb = new RateLimitError("x", "b", 5);
    const { router } = setup([fake("a", () => ea), fake("b", () => eb)]);
    const err = await router.transcribe(blob(), {}).catch((e) => e);
    expect(err).toBeInstanceOf(AllProvidersFailedError);
    expect(err.causes).toEqual([
      { providerId: "a", error: ea },
      { providerId: "b", error: eb },
    ]);
    expect(err.message).toContain("a, b");
  });

  it("sin proveedores elegibles: AllProvidersFailedError claro", async () => {
    const { router } = setup([]);
    const err = await router.transcribe(blob(), {}).catch((e) => e);
    expect(err).toBeInstanceOf(AllProvidersFailedError);
    expect(err.message).toMatch(/ningún proveedor/i);
    expect(err.causes).toEqual([]);
  });

  it("abort se propaga sin fallback", async () => {
    const a = fake("a", () => new JobAbortedError());
    const b = fake("b");
    const { router } = setup([a, b]);
    await expect(router.transcribe(blob(), {})).rejects.toBeInstanceOf(JobAbortedError);
    expect(b.calls).toBe(0);
  });

  it("signal abortada: no llama a nadie; abortar durante el fallo no hace fallback", async () => {
    const ctrl = new AbortController();
    const a = fake("a", () => {
      ctrl.abort();
      return new FatalProviderError("x", "a");
    });
    const b = fake("b");
    const { router } = setup([a, b]);
    await expect(router.transcribe(blob(), { signal: ctrl.signal })).rejects.toBeInstanceOf(
      JobAbortedError,
    );
    expect(b.calls).toBe(0);
    await expect(router.transcribe(blob(), { signal: ctrl.signal })).rejects.toBeInstanceOf(
      JobAbortedError,
    );
    expect(a.calls).toBe(1);
  });

  it("emite attempt también en el reintento transitorio", async () => {
    const a = fake("a", (n) => (n === 0 ? new TransientError("x", "a") : undefined));
    const { router, events } = setup([a]);
    await router.transcribe(blob(), {});
    expect(events.filter((e) => e.type === "attempt")).toHaveLength(2);
  });
});
