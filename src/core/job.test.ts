import { describe, expect, it, vi } from "vitest";
import { JobAbortedError, runJob } from "./job";
import type { JobProgress } from "./job";
import { FatalProviderError, RateLimitError, TransientError } from "./errors";
import type { ChunkPlan } from "./chunker";
import type { AudioSource, Provider, TranscribeOptions, TranscriptionResult } from "./types";

const source = (durationSec: number, size = 10): AudioSource => ({
  durationSec,
  readChunk: vi.fn(async () => new Blob([new Uint8Array(size)])),
  release: async () => {},
});

/** Proveedor falso: cada llamada devuelve un segmento "c<n>" en t=1..2. */
const fakeProvider = (
  behavior: (call: number) => TranscriptionResult | Error = (n) => ({
    segments: [{ start: 1, end: 2, text: `c${n}` }],
    language: "es",
    provider: "fake",
  }),
  maxBytes = 1000,
): Provider & { calls: number } => {
  const p = {
    id: "fake",
    capabilities: { timestamps: true, maxBytes },
    calls: 0,
    async transcribe() {
      const r = behavior(p.calls++);
      if (r instanceof Error) throw r;
      return r;
    },
  };
  return p;
};

const okRes = (text: string): TranscriptionResult => ({
  segments: [{ start: 1, end: 2, text }],
  provider: "fake",
});

describe("runJob con perfil de energía", () => {
  const profileSource = (durationSec: number, rms: Float32Array): AudioSource => ({
    ...source(durationSec),
    energyProfile: async () => ({ stepSec: 0.1, rms }),
  });

  it("corta en silencios, sin solape", async () => {
    // 100 s con silencio en [51, 52]; trozos de 60 s con búsqueda de 60 s -> corte en 51.5.
    const rms = new Float32Array(1000).fill(0.2);
    for (let i = 510; i < 520; i++) rms[i] = 0;
    const r = await runJob({
      source: profileSource(100, rms),
      provider: fakeProvider(),
      chunkSec: 60,
      sleep: async () => {},
    });
    expect(r.chunks).toHaveLength(2);
    expect(r.chunks[0].end).toBeCloseTo(51.5, 6);
    expect(r.chunks[1].start).toBe(r.chunks[0].end);
  });

  it("si el perfil falla, usa intervalos fijos con solape", async () => {
    const src: AudioSource = {
      ...source(1500),
      energyProfile: async () => {
        throw new Error("sin perfil");
      },
    };
    const r = await runJob({ source: src, provider: fakeProvider(), sleep: async () => {} });
    expect(r.chunks.map((c) => c.start)).toEqual([0, 597, 1194]);
  });
});

describe("runJob", () => {
  it("caso feliz con 3 trozos", async () => {
    const events: JobProgress[] = [];
    const r = await runJob({
      source: source(1500),
      provider: fakeProvider(),
      onProgress: (p) => events.push(p),
      sleep: async () => {},
    });
    expect(r.segments.map((s) => s.text)).toEqual(["c0", "c1", "c2"]);
    expect(r.segments.map((s) => s.start)).toEqual([1, 598, 1195]);
    expect(r.chunks).toHaveLength(3);
    expect(r.chunks[1]).toEqual({ index: 1, start: 597, end: 1197, provider: "fake" });
    expect(r.language).toBe("es");
    expect(events.map((e) => e.completedChunks)).toEqual([0, 1, 2]);
    expect(events[0]).toMatchObject({ totalChunks: 3, currentChunk: 0, status: "transcribing" });
  });

  it("reintenta errores transitorios con espera exponencial", async () => {
    const sleep = vi.fn(async () => {});
    const p = fakeProvider((n) => (n < 3 ? new TransientError("5xx", "fake") : okRes("ok")));
    const r = await runJob({ source: source(100), provider: p, sleep });
    expect(r.segments[0].text).toBe("ok");
    expect((sleep.mock.calls as unknown as number[][]).map((c) => c[0])).toEqual([
      1000, 2000, 4000,
    ]);
  });

  it("propaga el transitorio tras 3 reintentos", async () => {
    const p = fakeProvider(() => new TransientError("5xx", "fake"));
    await expect(
      runJob({ source: source(100), provider: p, sleep: async () => {} }),
    ).rejects.toBeInstanceOf(TransientError);
    expect(p.calls).toBe(4);
  });

  it("rate limit corto: espera retryAfterSec y reintenta", async () => {
    const sleep = vi.fn(async () => {});
    const events: JobProgress[] = [];
    const p = fakeProvider((n) => (n === 0 ? new RateLimitError("429", "fake", 12) : okRes("ok")));
    await runJob({ source: source(100), provider: p, sleep, onProgress: (e) => events.push(e) });
    expect(sleep).toHaveBeenCalledWith(12000);
    expect(events.some((e) => e.status === "waiting" && e.waitSec === 12)).toBe(true);
  });

  it("rate limit largo propaga", async () => {
    const p = fakeProvider(() => new RateLimitError("429", "fake", 120));
    const sleep = vi.fn(async () => {});
    await expect(runJob({ source: source(100), provider: p, sleep })).rejects.toBeInstanceOf(
      RateLimitError,
    );
    expect(sleep).not.toHaveBeenCalled();
  });

  it("trozo mayor que maxBytes -> FatalProviderError", async () => {
    await expect(
      runJob({ source: source(100, 5000), provider: fakeProvider(undefined, 1000) }),
    ).rejects.toBeInstanceOf(FatalProviderError);
  });

  it("abort lanza JobAbortedError", async () => {
    const ctl = new AbortController();
    const p = fakeProvider((n) => {
      if (n === 0) ctl.abort();
      return okRes("x");
    });
    await expect(
      runJob({ source: source(1500), provider: p, signal: ctl.signal, sleep: async () => {} }),
    ).rejects.toBeInstanceOf(JobAbortedError);
    expect(p.calls).toBe(1);
  });

  it("pasa signal y reenvía el progreso del trozo como chunkFraction", async () => {
    const ctl = new AbortController();
    const seen: Partial<TranscribeOptions> = {};
    const provider: Provider = {
      id: "fake",
      capabilities: { timestamps: true, maxBytes: 1000 },
      async transcribe(_blob, opts) {
        Object.assign(seen, opts);
        opts.onProgress?.(0.5);
        opts.onProgress?.(7); // se acota a 1
        return okRes("x");
      },
    };
    const events: JobProgress[] = [];
    await runJob({
      source: source(10),
      provider,
      signal: ctl.signal,
      onProgress: (e) => events.push(e),
    });
    expect(seen.signal).toBe(ctl.signal);
    expect(events.map((e) => e.chunkFraction)).toEqual([undefined, 0.5, 1]);
    expect(events.every((e) => e.completedChunks === 0)).toBe(true);
  });

  it("withoutTimestamps: true si algún trozo vino de un proveedor sin tiempos", async () => {
    const mixed = fakeProvider((n) => ({
      ...okRes(`c${n}`),
      timestamps: n === 1 ? false : undefined,
    }));
    const r = await runJob({ source: source(1500), provider: mixed });
    expect(r.chunks.length).toBeGreaterThan(1);
    expect(r.withoutTimestamps).toBe(true);
    const normal = await runJob({ source: source(1500), provider: fakeProvider() });
    expect(normal.withoutTimestamps).toBe(false);
  });
});

describe("runJob: reanudar", () => {
  // 2000 s con trozos de 600 s y solape de 3 s: 4 trozos.
  const DURATION = 2000;

  it("interrumpir tras el trozo 2 y reanudar da el mismo resultado que de una vez", async () => {
    const whole = await runJob({ source: source(DURATION), provider: fakeProvider() });
    expect(whole.chunks.length).toBeGreaterThanOrEqual(4);

    // Primera parte: se aborta justo después de terminar el trozo 2.
    const ctl = new AbortController();
    const saved: Record<number, TranscriptionResult> = {};
    let savedPlans: ChunkPlan[] = [];
    const first = fakeProvider();
    await expect(
      runJob({
        source: source(DURATION),
        provider: first,
        signal: ctl.signal,
        onChunkDone: (i, r, plans) => {
          saved[i] = r;
          savedPlans = plans;
          if (i === 2) ctl.abort();
        },
      }),
    ).rejects.toBeInstanceOf(JobAbortedError);
    expect(Object.keys(saved)).toEqual(["0", "1", "2"]);

    // Segunda parte: solo se piden los trozos que faltan. El contador continúa donde iba.
    const rest = fakeProvider((n) => ({ ...okRes(`c${n + 3}`), language: "es" }));
    const src = source(DURATION);
    const events: JobProgress[] = [];
    const resumed = await runJob({
      source: src,
      provider: rest,
      plans: savedPlans,
      completed: saved,
      onProgress: (e) => events.push(e),
    });
    expect(rest.calls).toBe(whole.chunks.length - 3);
    expect(src.readChunk).toHaveBeenCalledTimes(whole.chunks.length - 3);
    expect(events[0].completedChunks).toBe(3);
    expect(resumed).toEqual(whole);
  });

  it("con todos los trozos completados no llama al proveedor", async () => {
    const saved: Record<number, TranscriptionResult> = {};
    let plans: ChunkPlan[] = [];
    const whole = await runJob({
      source: source(DURATION),
      provider: fakeProvider(),
      onChunkDone: (i, r, p) => {
        saved[i] = r;
        plans = p;
      },
    });
    const none = fakeProvider();
    const again = await runJob({
      source: source(DURATION),
      provider: none,
      plans,
      completed: saved,
    });
    expect(none.calls).toBe(0);
    expect(again).toEqual(whole);
  });
});
