import type { AudioSource, HardwareInfo, Provider } from "@/core";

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
  /**
   * Guarda un archivo (diálogo "Guardar como" o descarga en web). No hace nada si el usuario
   * cancela el diálogo. `filter` limita las extensiones ofrecidas en el diálogo.
   */
  saveFile(
    suggestedName: string,
    data: string | Uint8Array,
    filter: { name: string; extensions: string[] },
  ): Promise<void>;
  /**
   * Suscribe a archivos arrastrados y soltados sobre la ventana. `onHover` indica si hay
   * archivos encima (para resaltar la zona). Devuelve la función para cancelar la suscripción.
   */
  subscribeFileDrop(handlers: {
    onDrop: (file: FileRef) => void;
    onHover?: (hovering: boolean) => void;
  }): () => void;
  /** Motor de transcripción local, si la plataforma lo tiene. */
  localEngine?: LocalEngine;
  /**
   * `fetch` sin restricciones CORS (solo escritorio). Los servicios que no admiten peticiones
   * desde el navegador (Cloudflare) dependen de él.
   */
  httpFetch?: typeof fetch;
  /** Almacén de secretos (claves de los servicios en la nube). */
  secrets: SecretStore;
}

/**
 * Almacén de secretos. En escritorio es el llavero del sistema (`secure: true`); en el
 * navegador es localStorage, sin cifrar (`secure: false`).
 */
export interface SecretStore {
  /** `null` si no existe. */
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
  delete(name: string): Promise<void>;
  /** El valor se guarda cifrado por el sistema operativo. */
  secure: boolean;
}

/** Modelo Whisper local disponible para descargar o ya descargado. */
export interface LocalModelInfo {
  /** Id estable, p. ej. "base", "small", "large-v3-turbo-q5_0". */
  id: string;
  /** Nombre para mostrar. */
  label: string;
  /** Tamaño de descarga en bytes. */
  sizeBytes: number;
  downloaded: boolean;
}

/** Gestión de modelos locales y creación del proveedor local. */
export interface LocalEngine {
  listModels(): Promise<LocalModelInfo[]>;
  /** Descarga y verifica (SHA-256) un modelo. Cancelable con `signal`. */
  downloadModel(
    id: string,
    onProgress?: (fraction: number) => void,
    signal?: AbortSignal,
  ): Promise<void>;
  deleteModel(id: string): Promise<void>;
  /** Hardware relevante para elegir modelo (CPU, RAM, GPU usable). */
  hardwareInfo(): Promise<HardwareInfo>;
  /** Proveedor que transcribe con el modelo indicado (debe estar descargado). */
  createProvider(modelId: string): Provider;
}
