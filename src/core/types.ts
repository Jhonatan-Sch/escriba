/** Tramo de texto transcrito con sus marcas de tiempo (en segundos). */
export interface Segment {
  /** Inicio del segmento, en segundos. */
  start: number;
  /** Fin del segmento, en segundos. */
  end: number;
  /** Texto transcrito. */
  text: string;
}

/** Resultado de transcribir un fragmento de audio. */
export interface TranscriptionResult {
  segments: Segment[];
  /** Idioma detectado o usado (código ISO 639-1), si el proveedor lo informa. */
  language?: string;
  /** Id del proveedor que produjo el resultado. */
  provider: string;
}

/** Capacidades declaradas por un proveedor de transcripción. */
export interface ProviderCapabilities {
  /** Si devuelve marcas de tiempo por segmento. */
  timestamps: boolean;
  /** Tamaño máximo de audio aceptado, en bytes. */
  maxBytes: number;
}

/** Proveedor de transcripción (nube o local). */
export interface Provider {
  id: string;
  capabilities: ProviderCapabilities;
  /** Transcribe un fragmento de audio. */
  transcribe(audio: Blob, opts: { language?: string }): Promise<TranscriptionResult>;
}
