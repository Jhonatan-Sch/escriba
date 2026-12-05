import type { AudioSource } from "@/core";

/**
 * Referencia a un archivo elegido por el usuario. En escritorio es una ruta del disco;
 * en el navegador es un objeto File (no existe acceso a rutas).
 */
export type FileRef =
  { kind: "path"; path: string; name: string } | { kind: "file"; file: File; name: string };

/**
 * Lo que cada plataforma (Tauri o web) debe saber hacer. El núcleo no la importa:
 * la UI pide a la plataforma un AudioSource y se lo pasa al núcleo.
 */
export interface Platform {
  /** Abre el selector de archivos de audio/video. null si el usuario cancela. */
  pickAudioFile(): Promise<FileRef | null>;
  /**
   * Decodifica y convierte a mono 16 kHz. Puede tardar en archivos largos.
   * @param onProgress fracción 0..1 del proceso, si la plataforma puede informarla.
   */
  openAudio(file: FileRef, onProgress?: (fraction: number) => void): Promise<AudioSource>;
  /** Guarda un archivo de texto (diálogo "Guardar como" o descarga en web). */
  saveTextFile(suggestedName: string, contents: string): Promise<void>;
}
