import { describe, expect, it } from "vitest";
import { includeLocalProvider, isLocalEngineSupported } from "./localSupport";

describe("isLocalEngineSupported", () => {
  it("asume que sí sin datos", () => {
    expect(isLocalEngineSupported(null)).toBe(true);
    expect(isLocalEngineSupported({})).toBe(true);
  });
  it("respeta lo que informa Rust", () => {
    expect(isLocalEngineSupported({ localEngineSupported: true })).toBe(true);
    expect(isLocalEngineSupported({ localEngineSupported: false })).toBe(false);
    expect(isLocalEngineSupported(null, "unsupported")).toBe(false);
    expect(isLocalEngineSupported(null, "cpu")).toBe(true);
  });
});

describe("includeLocalProvider", () => {
  const base = {
    hasLocalEngine: true,
    supported: true,
    mode: "local" as const,
    activeReady: false,
  };
  it("incluye el motor en modo local o como respaldo si está listo", () => {
    expect(includeLocalProvider(base)).toBe(true);
    expect(includeLocalProvider({ ...base, mode: "cloud", activeReady: true })).toBe(true);
    expect(includeLocalProvider({ ...base, mode: "cloud" })).toBe(false);
  });
  it("nunca lo incluye sin soporte de procesador o sin motor", () => {
    expect(includeLocalProvider({ ...base, supported: false, activeReady: true })).toBe(false);
    expect(includeLocalProvider({ ...base, hasLocalEngine: false })).toBe(false);
  });
});
