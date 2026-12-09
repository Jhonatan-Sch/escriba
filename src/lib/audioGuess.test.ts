import { describe, expect, it } from "vitest";
import { guessAudioSeconds } from "./audioGuess";

describe("guessAudioSeconds", () => {
  it("audio comprimido: ~16 KB/s", () => {
    expect(guessAudioSeconds("a.MP3", 16_000 * 600)).toBe(600);
  });
  it("wav: ~176 KB/s", () => {
    expect(guessAudioSeconds("a.wav", 176_400 * 60)).toBe(60);
  });
  it("video o tamaño inválido: null", () => {
    expect(guessAudioSeconds("a.mp4", 10_000_000)).toBeNull();
    expect(guessAudioSeconds("a.mp3", 0)).toBeNull();
  });
});
