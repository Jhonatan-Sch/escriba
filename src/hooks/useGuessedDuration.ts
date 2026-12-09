import { useEffect, useState } from "react";
import { guessAudioSeconds } from "@/lib/audioGuess";
import type { FileRef, Platform } from "@/platform";

/** Duración aproximada (s) del archivo elegido según su tamaño; `null` si no se sabe. */
export function useGuessedDuration(platform: Platform | null, file: FileRef | null): number | null {
  const [guess, setGuess] = useState<{ file: FileRef; sec: number | null } | null>(null);
  useEffect(() => {
    if (!platform || !file) return;
    let alive = true;
    platform
      .fingerprintOf(file)
      .then(
        (fp) => alive && setGuess({ file, sec: fp ? guessAudioSeconds(file.name, fp.size) : null }),
      )
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [platform, file]);
  return file !== null && guess?.file === file ? guess.sec : null;
}
