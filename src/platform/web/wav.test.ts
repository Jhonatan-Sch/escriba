import { describe, expect, it } from "vitest";
import { encodeWav16 } from "./wav";

describe("encodeWav16", () => {
  it("genera cabecera RIFF/WAVE y tamaños correctos", () => {
    const wav = encodeWav16(new Int16Array([0, 1000, -1000, 32767]), 16000);
    const view = new DataView(wav.buffer);
    const text = (o: number, n: number) => String.fromCharCode(...wav.slice(o, o + n));
    expect(wav.length).toBe(44 + 8);
    expect(text(0, 4)).toBe("RIFF");
    expect(view.getUint32(4, true)).toBe(36 + 8);
    expect(text(8, 8)).toBe("WAVEfmt ");
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(16000);
    expect(view.getUint32(28, true)).toBe(32000);
    expect(view.getUint16(34, true)).toBe(16);
    expect(text(36, 4)).toBe("data");
    expect(view.getUint32(40, true)).toBe(8);
    expect(view.getInt16(46, true)).toBe(1000);
    expect(view.getInt16(48, true)).toBe(-1000);
  });

  it("acepta audio vacío", () => {
    expect(encodeWav16(new Int16Array(0), 16000).length).toBe(44);
  });
});
