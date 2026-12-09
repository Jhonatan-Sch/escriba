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
  /**
   * Lee el texto del portapapeles. Existe solo donde se puede (escritorio, y navegador con
   * permiso). Quien la use debe llamarla únicamente por una acción del usuario o al volver a
   * la ventana en un paso que lo pide; nunca en segundo plano.
   */
  readClipboardText?: () => Promise<string>;
  /** Abre una dirección https en el navegador del sistema. */
  openExternal(url: string): Promise<void>;
  /** Almacén de secretos (claves de los servicios en la nube). */
  secrets: SecretStore;
  /** Almacén de trabajos en curso e historial (archivos JSON en escritorio, IndexedDB en web). */
  storage: JobStorage;
  /**
   * Tamaño y fecha de modificación del archivo, para reconocerlo al reanudar. `null` si no se
   * puede obtener (en escritorio: la ruta ya no existe).
   */
  fingerprintOf(file: FileRef): Promise<Fingerprint | null>;
}

/** Huella de un archivo: basta tamaño y fecha de modificación (ms desde 1970). */
export interface Fingerprint {
  size: number;
  lastModified: number;
}

/** Tipo de dato guardado: trabajo a medias o transcripción del historial. */
export type StorageKind = "job" | "history";

/**
 * Almacén de documentos JSON por tipo e id (el id es un uuid; nunca una ruta). `read` lanza
 * si el contenido está dañado y devuelve `null` si no existe.
 */
export interface JobStorage {
  list(kind: StorageKind): Promise<string[]>;
  read(kind: StorageKind, id: string): Promise<unknown | null>;
  write(kind: StorageKind, id: string, data: unknown): Promise<void>;
  delete(kind: StorageKind, id: string): Promise<void>;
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
