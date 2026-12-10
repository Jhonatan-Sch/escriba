import { describe, expect, it } from "vitest";
import {
  AllProvidersFailedError,
  AuthError,
  FatalProviderError,
  RateLimitError,
  TransientError,
  type JobProgress,
} from "@/core";
import {
  AudioReadError,
  describeError,
  formatWait,
  describeRouterEvent,
  describeTranscriber,
  formatAudioLength,
  formatElapsed,
  formatSize,
  overallFraction,
  remainingSeconds,
  stageAnnouncement,
  stageLabel,
} from "./messages";

const jp = (p: Partial<JobProgress> = {}): JobProgress => ({
  completedChunks: 1,
  totalChunks: 4,
  currentChunk: 1,
  status: "transcribing",
  ...p,
});

describe("describeError", () => {
  it("límite agotado: dice cuánto falta y sugiere el equipo según lo que haya", () => {
    const e = new RateLimitError("x", "router", 42 * 60);
    expect(describeError(e, { hasLocalEngine: true, localReady: true })).toMatch(
      /en 42 min.*"En este equipo"/,
    );
    expect(describeError(e, { hasLocalEngine: true, localReady: false })).toContain("descarga");
    expect(describeError(e)).not.toContain("equipo");
  });

  it("formatWait: segundos, minutos y horas", () => {
    expect(formatWait(30)).toBe("en 30 s");
    expect(formatWait(61)).toBe("en 2 min");
    expect(formatWait(3900)).toBe("en 1 h 5 min");
  });

  it("traduce errores sin tecnicismos", () => {
    expect(describeError(new AuthError("x", "groq"))).toContain("Revísalo en Ajustes");
    expect(describeError(new RateLimitError("x", "groq"))).toContain("límite");
    expect(describeError(new AudioReadError("boom"))).toContain("No pudimos leer este archivo");
    expect(describeError(new FatalProviderError("x", "local"))).toContain("en tu equipo");
    expect(describeError("cualquier cosa")).toBe("Algo salió mal. Inténtalo de nuevo.");
  });
  it("sin motor local no sugiere descargarlo ni usar 'En este equipo'", () => {
    const none = new AllProvidersFailedError("x", []);
    expect(describeError(none, { hasLocalEngine: false })).not.toContain("motor");
    const transient = new AllProvidersFailedError("x", [
      { providerId: "groq", error: new TransientError("x", "groq") },
    ]);
    expect(describeError(transient, { hasLocalEngine: false })).not.toContain("En este equipo");
  });
  it("conserva el aviso de archivo demasiado grande", () => {
    const msg = "El archivo supera los 500 MB: usa la app de escritorio.";
    expect(describeError(new AudioReadError(new Error(msg)))).toBe(msg);
  });
});

describe("stageLabel / overallFraction", () => {
  it("calcula la fracción global con el avance del trozo", () => {
    expect(overallFraction(jp({ chunkFraction: 0.5 }))).toBeCloseTo(0.375);
    expect(overallFraction(null)).toBe(0);
  });
  it("describe cada etapa", () => {
    expect(stageLabel("preparing", null)).toBe("Preparando el audio…");
    expect(
      stageLabel("transcribing", jp({ completedChunks: 0, currentChunk: 0, chunkFraction: 0.45 })),
    ).toBe("Transcribiendo… 11 % · parte 1 de 4");
    expect(
      stageLabel("transcribing", jp({ totalChunks: 1, completedChunks: 0, currentChunk: 0 })),
    ).toBe("Transcribiendo… 0 %");
    expect(stageLabel("transcribing", jp({ status: "waiting", waitSec: 12 }))).toBe(
      "Esperando a que el servicio en la nube esté disponible…",
    );
    expect(stageLabel("transcribing", jp({ status: "retrying" }))).toBe("Reintentando…");
  });
  it("el anuncio para lectores de pantalla no incluye el porcentaje", () => {
    expect(stageAnnouncement("preparing", null)).toBe("Preparando el audio…");
    expect(stageAnnouncement("transcribing", null)).toBe("Transcribiendo…");
    expect(stageAnnouncement("transcribing", jp({ chunkFraction: 0.5 }))).toBe(
      "Transcribiendo… parte 2 de 4",
    );
    expect(stageAnnouncement("transcribing", jp({ totalChunks: 1 }))).toBe("Transcribiendo…");
    expect(stageAnnouncement("transcribing", jp({ status: "retrying" }))).toBe("Reintentando…");
  });
});

describe("remainingSeconds", () => {
  it("extrapola con progreso suficiente", () => {
    expect(remainingSeconds(30, 0.5, 999)).toBe(30);
  });
  it("usa la estimación inicial al principio", () => {
    expect(remainingSeconds(10, 0.01, 100)).toBe(90);
    expect(remainingSeconds(200, 0.01, 100)).toBe(0);
  });
});

describe("formatos", () => {
  it("duración de audio", () => {
    expect(formatAudioLength(40)).toBe("40 s");
    expect(formatAudioLength(1140)).toBe("19 min");
    expect(formatAudioLength(3900)).toBe("1 h 5 min");
  });
  it("tiempo transcurrido", () => {
    expect(formatElapsed(45)).toBe("45 s");
    expect(formatElapsed(72)).toBe("1 min 12 s");
    expect(formatElapsed(120)).toBe("2 min");
  });
  it("tamaño", () => {
    expect(formatSize(466 * 1024 * 1024)).toBe("466 MB");
    expect(formatSize(1.5 * 1024 * 1024 * 1024)).toBe("1.5 GB");
  });
});

describe("mensajes del router", () => {
  it("describeError de AllProvidersFailedError según las causas", () => {
    const mk = (...errs: Error[]) =>
      describeError(
        new AllProvidersFailedError(
          "x",
          errs.map((error) => ({ providerId: "p", error })),
        ),
      );
    expect(mk(new AuthError("x", "groq"))).toMatch(/Ajustes/);
    expect(mk(new TransientError("x", "groq"))).toMatch(/En este equipo/);
    expect(mk()).toMatch(/ningún método|No hay/i);
    expect(mk(new FatalProviderError("x", "groq"))).toMatch(/ni en la nube ni en tu equipo/);
  });

  it("describeRouterEvent usa nombres amables", () => {
    expect(
      describeRouterEvent({ type: "fallback", from: "groq", to: "local", reason: "rate-limit" }),
    ).toBe("El servicio en la nube alcanzó su límite gratuito. Continuamos en tu equipo.");
    expect(describeRouterEvent({ type: "attempt", providerId: "groq" })).toBeNull();
    expect(
      describeRouterEvent({ type: "skipped", providerId: "groq", reason: "cooldown" }),
    ).toMatch(/límite gratuito/);
    expect(
      describeRouterEvent({ type: "skipped", providerId: "groq", reason: "disabled" }),
    ).toBeNull();
  });

  it("describeTranscriber: local, nube y mixto", () => {
    const c = (...p: string[]) => p.map((provider) => ({ provider }));
    expect(describeTranscriber(c("local", "local"))).toBe("Transcrito en tu equipo");
    expect(describeTranscriber(c("groq", "groq"))).toBe("Transcrito en la nube");
    expect(describeTranscriber(c("groq", "local", "local", "groq"))).toBe(
      "Transcrito en la nube y en tu equipo (2 de 4 partes en tu equipo)",
    );
    expect(describeTranscriber(c("groq", "gemini"))).toBe("Transcrito en la nube");
    expect(describeTranscriber(c("gemini", "gemini"))).toBe("Transcrito en Gemini");
    expect(describeTranscriber(c("cloudflare", "gemini"))).toBe(
      "Transcrito en Cloudflare y Gemini",
    );
    expect(describeTranscriber(c("cloudflare", "local"))).toBe(
      "Transcrito en Cloudflare y en tu equipo (1 de 2 partes en tu equipo)",
    );
  });
});
