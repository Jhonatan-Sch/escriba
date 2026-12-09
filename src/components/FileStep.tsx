import { FileAudio, UploadCloud, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LANGUAGE_NAMES } from "@/lib/languages";
import { AUDIO_EXTENSIONS } from "@/platform/extensions";
import { cn } from "@/lib/utils";
import type { Mode } from "@/hooks/useSettings";

interface Props {
  fileName: string | null;
  hovering: boolean;
  mode: Mode;
  language: string;
  /** En modo nube sin código de acceso no se puede transcribir. */
  needsAccessCode: boolean;
  /** Si hay motor en el equipo, se sugiere también como alternativa. */
  hasLocalEngine: boolean;
  /** Empezar descartaría una transcripción a medias: pide confirmación. */
  confirmingDiscard: boolean;
  onConfirmStart: () => void;
  onCancelConfirm: () => void;
  onPick: () => void;
  /** Quita el archivo elegido y vuelve a la zona de arrastrar. */
  onClear: () => void;
  onStart: () => void;
  onLanguageChange: (code: string) => void;
  onOpenCloudSettings: () => void;
  /** Texto de la estimación local ("12 min") si conviene sugerir el modo rápido; si no, null. */
  quickModeHint: string | null;
  onConfigureQuickMode: () => void;
  onDismissQuickModeHint: () => void;
}

/** Listo para usar: zona de arrastrar y soltar, o archivo elegido con el botón Transcribir. */
export function FileStep({
  fileName,
  hovering,
  mode,
  language,
  needsAccessCode,
  hasLocalEngine,
  confirmingDiscard,
  onConfirmStart,
  onCancelConfirm,
  onPick,
  onClear,
  onStart,
  onLanguageChange,
  onOpenCloudSettings,
  quickModeHint,
  onConfigureQuickMode,
  onDismissQuickModeHint,
}: Props) {
  return (
    <div className="space-y-6">
      {fileName === null ? (
        <div
          className={cn(
            "flex flex-col items-center gap-4 rounded-2xl border-2 border-dashed px-6 py-16 text-center transition-colors",
            hovering ? "border-primary bg-primary/5" : "border-border bg-card",
          )}
        >
          <UploadCloud className="text-muted-foreground size-12" strokeWidth={1.5} />
          <p className="text-xl font-medium">Arrastra aquí un audio o video</p>
          <p className="text-muted-foreground">o</p>
          <Button size="lg" variant="outline" onClick={onPick}>
            Elige un archivo
          </Button>
          <p className="text-muted-foreground text-xs">
            Formatos admitidos: {AUDIO_EXTENSIONS.join(", ")}
          </p>
        </div>
      ) : (
        <div
          className={cn(
            "bg-card relative space-y-5 rounded-2xl border p-8 text-center shadow-sm",
            hovering && "border-primary",
          )}
        >
          <Button
            variant="ghost"
            size="icon"
            onClick={onClear}
            aria-label="Quitar archivo"
            title="Quitar archivo"
            className="text-muted-foreground hover:text-foreground absolute top-3 right-3"
          >
            <X className="size-5" />
          </Button>
          <FileAudio className="text-muted-foreground mx-auto size-10" strokeWidth={1.5} />
          <p className="text-lg font-medium break-all">{fileName}</p>
          {needsAccessCode ? (
            <div className="space-y-2">
              <p className="text-muted-foreground text-sm">
                {hasLocalEngine
                  ? "Para usar el modo rápido en la nube necesitas un código de acceso, o descargar el motor de tu equipo en Ajustes."
                  : "Para usar el modo rápido en la nube necesitas un código de acceso."}
              </p>
              <Button size="lg" onClick={onOpenCloudSettings}>
                Añadir código de acceso
              </Button>
            </div>
          ) : confirmingDiscard ? (
            <div className="space-y-3">
              <p className="text-sm">Se descartará la transcripción a medias. ¿Quieres seguir?</p>
              <div className="flex flex-wrap justify-center gap-2">
                <Button size="lg" onClick={onConfirmStart}>
                  Descartar y transcribir
                </Button>
                <Button size="lg" variant="outline" onClick={onCancelConfirm}>
                  Volver
                </Button>
              </div>
            </div>
          ) : (
            <Button size="lg" className="h-12 px-10 text-base" onClick={onStart}>
              Transcribir
            </Button>
          )}
          {quickModeHint !== null && !needsAccessCode && !confirmingDiscard && (
            <div role="note" className="bg-muted/50 space-y-2 rounded-lg border p-3 text-sm">
              <p>
                Este audio tardará unos {quickModeHint} en tu equipo. Con el modo rápido, unos
                minutos.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <Button size="sm" variant="outline" onClick={onConfigureQuickMode}>
                  Configurar modo rápido
                </Button>
                <Button size="sm" variant="ghost" onClick={onDismissQuickModeHint}>
                  No, gracias
                </Button>
              </div>
            </div>
          )}
          <div>
            <button
              type="button"
              onClick={onPick}
              className="text-muted-foreground hover:text-foreground text-sm underline underline-offset-4"
            >
              Cambiar archivo
            </button>
          </div>
        </div>
      )}

      <div className="text-muted-foreground flex flex-col items-center gap-2 text-sm">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <label htmlFor="language">Idioma:</label>
          <Select value={language} onValueChange={onLanguageChange}>
            <SelectTrigger id="language" size="sm" className="w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">Detectar idioma automáticamente</SelectItem>
              {Object.entries(LANGUAGE_NAMES).map(([code, name]) => (
                <SelectItem key={code} value={code}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p className="text-xs">
          {mode === "local" ? "En tu equipo · calidad máxima" : "Modo rápido en la nube"}
        </p>
      </div>
    </div>
  );
}
