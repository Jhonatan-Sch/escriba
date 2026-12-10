/** Tramo de texto transcrito con sus marcas de tiempo (en segundos). */
export interface Segment {
  /** Inicio del segmento, en segundos. */
  start: number;
  /** Fin del segmento, en segundos. */
  end: number;
  /** Texto transcrito. */
  text: string;
  /** El proveedor marca aquí un párrafo nuevo (p. ej. Gemini, cuyos tiempos no son fiables). */
  paragraphStart?: boolean;
}

/** Resultado de transcribir un fragmento de audio. */
export interface TranscriptionResult {
  segments: Segment[];
  /** Idioma detectado o usado (código ISO 639-1), si el proveedor lo informa. */
  language?: string;
  /** Id del proveedor que produjo el resultado. */
  provider: string;
  /** false si los tiempos de los segmentos no son reales (p. ej. un solo segmento por trozo). */
  timestamps?: boolean;
}

/** Capacidades declaradas por un proveedor de transcripción. */
export interface ProviderCapabilities {
  /** Si devuelve marcas de tiempo por segmento. */
  timestamps: boolean;
  /** Tamaño máximo de audio aceptado, en bytes. */
  maxBytes: number;
}

/**
 * Audio ya preparado por la plataforma: decodificado, en mono y a 16 kHz.
 * El núcleo solo pide trozos por tiempo; no sabe si vienen de Rust o del navegador.
 */
export interface AudioSource {
  /** Duración total en segundos. */
  durationSec: number;
  /** Devuelve el tramo [startSec, endSec) como WAV PCM 16-bit mono 16 kHz. */
  readChunk(startSec: number, endSec: number): Promise<Blob>;
  /** Libera recursos (archivos temporales, memoria). */
  release(): Promise<void>;
  /**
   * Perfil de energía (RMS) del audio, para cortar los trozos en silencios.
   * Opcional: sin él, el núcleo corta a intervalos fijos con solape.
   */
  energyProfile?(): Promise<EnergyProfile>;
}

/** Energía RMS del audio en ventanas consecutivas de `stepSec` segundos. */
export interface EnergyProfile {
  stepSec: number;
  /** rms[i] = energía de la ventana [i*stepSec, (i+1)*stepSec), en escala 0..1. */
  rms: Float32Array;
}

/** Proveedor de transcripción (nube o local). */
export interface Provider {
  id: string;
  capabilities: ProviderCapabilities;
  /** Transcribe un fragmento de audio. */
  transcribe(audio: Blob, opts: TranscribeOptions): Promise<TranscriptionResult>;
}

/** Hardware del equipo relevante para elegir el modelo local. */
export interface HardwareInfo {
  /** Núcleos físicos de la CPU. */
  cpuCores: number;
  /** Memoria RAM total, en MB. */
  ramMB: number;
  /** GPU que usaría el motor local, o null si solo hay CPU. */
  gpu: { name: string; vramMB: number; dedicated: boolean } | null;
  /**
   * `false` si el procesador no puede ejecutar el motor local (sin AVX2). Ausente = se asume
   * que sí (p. ej. datos de una versión anterior).
   */
  localEngineSupported?: boolean;
}

/** Opciones de una llamada a `Provider.transcribe`. */
export interface TranscribeOptions {
  /** Código ISO 639-1; sin él, el proveedor detecta el idioma. */
  language?: string;
  /** Progreso dentro del trozo (0..1), para proveedores que lo puedan informar (p. ej. local). */
  onProgress?: (fraction: number) => void;
  /** Permite interrumpir una transcripción en curso (el proveedor puede ignorarlo). */
  signal?: AbortSignal;
}
