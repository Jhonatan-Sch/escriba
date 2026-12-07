import { describe, expect, it } from "vitest";
import { AuthError, FatalProviderError, RateLimitError, type JobProgress } from "@/core";
import {
  AudioReadError,
  describeError,
  formatAudioLength,
  formatElapsed,
  formatSize,
  overallFraction,
  remainingSeconds,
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
  it("traduce errores sin tecnicismos", () => {
    expect(describeError(new AuthError("x", "groq"))).toContain("Revísalo en Ajustes");
    expect(describeError(new RateLimitError("x", "groq"))).toContain("límite gratuito");
    expect(describeError(new AudioReadError("boom"))).toContain("No pudimos leer este archivo");
    expect(describeError(new FatalProviderError("x", "local"))).toContain("en tu equipo");
    expect(describeError("cualquier cosa")).toBe("Algo salió mal. Inténtalo de nuevo.");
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
    expect(stageLabel("transcribing", jp({ completedChunks: 0, chunkFraction: 0.45 }))).toBe(
      "Transcribiendo… 11 %",
    );
    expect(stageLabel("transcribing", jp({ status: "waiting", waitSec: 12 }))).toContain("(12 s)");
    expect(stageLabel("transcribing", jp({ status: "retrying" }))).toBe("Reintentando…");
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
