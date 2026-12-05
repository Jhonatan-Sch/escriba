import { describe, expect, it } from "vitest";
import { formatTimestamp } from "./time";

describe("formatTimestamp", () => {
  it("formatea cero", () => {
    expect(formatTimestamp(0)).toBe("00:00:00,000");
  });
  it("formatea milisegundos", () => {
    expect(formatTimestamp(1.5)).toBe("00:00:01,500");
  });
  it("formatea minutos y horas", () => {
    expect(formatTimestamp(3723.042)).toBe("01:02:03,042");
  });
  it("trata negativos como cero", () => {
    expect(formatTimestamp(-4)).toBe("00:00:00,000");
  });
});
