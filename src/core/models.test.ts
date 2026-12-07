import { describe, expect, it } from "vitest";
import { baseRtf, estimateSeconds, formatDuration, recommendModel, updateRtf } from "./models";
import type { HardwareInfo } from "./types";

const gpu = (vramMB: number) => ({ name: "G", vramMB, dedicated: true });
const hw = (cpuCores: number, ramMB: number, g: HardwareInfo["gpu"] = null): HardwareInfo => ({
  cpuCores,
  ramMB,
  gpu: g,
});

describe("recommendModel", () => {
  it("GPU con 2 GB o más: turbo", () => {
    expect(recommendModel(hw(2, 2000, gpu(4096))).modelId).toBe("large-v3-turbo-q5_0");
    expect(recommendModel(hw(2, 2000, gpu(2048))).modelId).toBe("large-v3-turbo-q5_0");
  });
  it("GPU integrada con VRAM suficiente también cuenta", () => {
    const g = { name: "iGPU", vramMB: 3000, dedicated: false };
    expect(recommendModel(hw(2, 2000, g)).modelId).toBe("large-v3-turbo-q5_0");
  });
  it("GPU de 1024 a 2047 MB: small", () => {
    expect(recommendModel(hw(2, 2000, gpu(1024))).modelId).toBe("small");
    expect(recommendModel(hw(2, 2000, gpu(2047))).modelId).toBe("small");
  });
  it("sin GPU útil: según CPU y RAM", () => {
    expect(recommendModel(hw(8, 8000, gpu(512))).modelId).toBe("small");
    expect(recommendModel(hw(8, 7999)).modelId).toBe("base");
    expect(recommendModel(hw(4, 4000)).modelId).toBe("base");
    expect(recommendModel(hw(2, 16000)).modelId).toBe("tiny");
  });
  it("incluye un motivo en español", () => {
    expect(recommendModel(hw(2, 2000)).reason.length).toBeGreaterThan(10);
  });
});

describe("estimateSeconds", () => {
  it("usa la tabla en GPU", () => {
    expect(estimateSeconds(100, "base", "gpu")).toBeCloseTo(1.2);
  });
  it("en CPU escala por núcleos", () => {
    expect(baseRtf("base", "cpu", 6)).toBeCloseTo(0.132);
    expect(estimateSeconds(100, "base", "cpu", undefined, 12)).toBeCloseTo(6.6);
  });
  it("prefiere el RTF medido", () => {
    expect(estimateSeconds(100, "base", "gpu", 0.5)).toBe(50);
  });
  it("ignora un RTF medido inválido", () => {
    expect(estimateSeconds(100, "base", "gpu", 0)).toBeCloseTo(1.2);
    expect(estimateSeconds(100, "base", "gpu", NaN)).toBeCloseTo(1.2);
  });
});

describe("updateRtf", () => {
  it("sin previo devuelve lo medido", () => {
    expect(updateRtf(undefined, 0.2)).toBe(0.2);
  });
  it("suaviza con alfa 0.3", () => {
    expect(updateRtf(1, 0)).toBe(1); // medida absurda ignorada
    expect(updateRtf(1, 2)).toBeCloseTo(1.3);
  });
  it("ignora medidas no válidas", () => {
    expect(updateRtf(0.5, -1)).toBe(0.5);
    expect(updateRtf(0.5, Infinity)).toBe(0.5);
  });
});

describe("formatDuration", () => {
  it("formatea segundos y minutos", () => {
    expect(formatDuration(40)).toBe("~40 s");
    expect(formatDuration(180)).toBe("~3 min");
    expect(formatDuration(59.6)).toBe("~1 min");
  });
});
