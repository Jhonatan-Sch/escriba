import { Check, TriangleAlert, Zap } from "lucide-react";
import { useState } from "react";
import { AccessCodeField } from "@/components/AccessCodeField";
import { ModelList } from "@/components/ModelList";
import { MoreCloudServices } from "@/components/MoreCloudServices";
import { SecretsNote } from "@/components/SecretsNote";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { LocalModels } from "@/hooks/useLocalModels";
import type { Mode, Settings } from "@/hooks/useSettings";
import { LOCAL_UNSUPPORTED_NOTE } from "@/lib/localSupport";
import { cn } from "@/lib/utils";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings: Settings;
  local: LocalModels;
  hasLocalEngine: boolean;
  /** Hay motor local en la plataforma, pero el procesador no lo admite (sin AVX2). */
  localUnsupported?: boolean;
  /** La plataforma tiene un `fetch` sin CORS (escritorio): habilita Cloudflare. */
  hasHttpFetch: boolean;
  /** Bloquea cambios que afectarían a un trabajo en curso. */
  busy: boolean;
  /** Enfocar el código de acceso al abrir (llegada desde "modo rápido"). */
  focusCloud: boolean;
  /** Transcripciones guardadas en el historial. */
  historyCount: number;
  onClearHistory: () => void;
  /** `fetch` sin CORS de la plataforma (escritorio), para comprobar códigos. */
  httpFetch?: typeof fetch;
  /** Abre el asistente guiado del modo rápido. */
  onOpenWizard: () => void;
  /** Llegada desde el asistente: mostrar desplegados los servicios adicionales. */
  openMoreServices: boolean;
}

function ModeOption({
  value,
  current,
  title,
  disabled,
  onSelect,
}: {
  value: Mode;
  current: Mode;
  title: string;
  disabled?: boolean;
  onSelect: (m: Mode) => void;
}) {
  return (
    <label
      className={cn(
        "flex cursor-pointer items-center gap-3 rounded-lg border p-3 text-sm",
        current === value && "border-primary bg-primary/5",
        disabled && "cursor-not-allowed opacity-50",
      )}
    >
      <input
        type="radio"
        name="mode"
        checked={current === value}
        disabled={disabled}
        onChange={() => onSelect(value)}
      />
      {title}
    </label>
  );
}

/** Panel lateral de ajustes: dónde transcribir, modo nube y opciones avanzadas. */
export function SettingsSheet({
  open,
  onOpenChange,
  settings,
  local,
  hasLocalEngine,
  localUnsupported = false,
  hasHttpFetch,
  busy,
  focusCloud,
  historyCount,
  onClearHistory,
  httpFetch,
  onOpenWizard,
  openMoreServices,
}: Props) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [confirmingClear, setConfirmingClear] = useState(false);
  // Modo nube sin modelo local descargado: no hay último recurso si se agotan los servicios.
  const showBackupHint =
    hasLocalEngine && settings.mode === "cloud" && local.loaded && !local.activeReady;
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        // Al cerrar se guarda lo último escrito sin esperar al retraso.
        if (!o) settings.flushSecrets();
        onOpenChange(o);
      }}
    >
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Ajustes</SheetTitle>
          <SheetDescription>Elige cómo quieres transcribir.</SheetDescription>
        </SheetHeader>

        <div className="space-y-8 px-4 pb-8">
          <section className="space-y-3">
            <h3 id="where-title" className="font-medium">
              Dónde transcribir
            </h3>
            {localUnsupported && (
              <p role="note" className="text-muted-foreground text-sm">
                {LOCAL_UNSUPPORTED_NOTE}
              </p>
            )}
            {!hasLocalEngine && !localUnsupported && (
              <p className="text-muted-foreground text-sm">
                La transcripción en tu equipo estará disponible pronto en la versión web; usa la app
                de escritorio.
              </p>
            )}
            <div role="radiogroup" aria-labelledby="where-title" className="space-y-2">
              <ModeOption
                value="local"
                current={settings.mode}
                title="En este equipo (privado, sin internet)"
                disabled={!hasLocalEngine || busy}
                onSelect={settings.setMode}
              />
              <ModeOption
                value="cloud"
                current={settings.mode}
                title="Modo rápido en la nube (requiere conexión)"
                disabled={busy}
                onSelect={settings.setMode}
              />
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="font-medium">Modo rápido en la nube</h3>
            <p className="text-muted-foreground text-sm">
              Usa un servicio gratuito en la nube. Tus audios se envían a ese servicio.
            </p>
            {settings.apiKey.trim() === "" ? (
              <Button className="w-full" onClick={onOpenWizard} disabled={busy}>
                <Zap /> Activar el modo rápido (guiado)
              </Button>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                <span className="flex items-center gap-2 font-medium">
                  <Check className="size-4 text-green-700 dark:text-green-400" aria-hidden /> Modo
                  rápido activo
                </span>
                <Button variant="outline" size="sm" onClick={onOpenWizard} disabled={busy}>
                  Cambiar código
                </Button>
              </div>
            )}
            <details className="space-y-3" open={focusCloud || openMoreServices || undefined}>
              <summary className="cursor-pointer text-sm font-medium">
                Introducir códigos manualmente
              </summary>
              <div className="space-y-4 pt-3">
                <AccessCodeField
                  value={settings.apiKey}
                  onChange={settings.setApiKey}
                  onBlur={settings.flushSecrets}
                  autoFocus={focusCloud}
                />
                <MoreCloudServices
                  settings={settings}
                  hasHttpFetch={hasHttpFetch}
                  httpFetch={httpFetch}
                  defaultOpen={openMoreServices}
                />
              </div>
            </details>
            <SecretsNote
              secure={settings.secretsSecure}
              fellBack={settings.secretsFellBack}
              deleteFailed={settings.secretsDeleteFailed}
            />
            {showBackupHint && (
              <div
                role="note"
                className="flex gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
              >
                <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                <p>
                  Si se agotan los servicios en la nube, no habrá respaldo en tu equipo. Descarga un
                  motor para que la transcripción nunca se quede a medias.{" "}
                  <button
                    type="button"
                    className="font-medium underline underline-offset-2"
                    onClick={() => setAdvancedOpen(true)}
                  >
                    Ver motores
                  </button>
                </p>
              </div>
            )}
          </section>

          <section className="space-y-3">
            <h3 className="font-medium">Historial</h3>
            <label className="flex items-center gap-3 text-sm">
              <input
                type="checkbox"
                checked={settings.saveHistory}
                onChange={(e) => settings.setSaveHistory(e.target.checked)}
              />
              Guardar historial de transcripciones
            </label>
            <p className="text-muted-foreground text-sm">
              El historial se guarda solo en este equipo.
            </p>
            {confirmingClear ? (
              <div className="space-y-2">
                <p className="text-sm">
                  Se borrarán las {historyCount} transcripciones guardadas. ¿Seguro?
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => {
                      setConfirmingClear(false);
                      onClearHistory();
                    }}
                  >
                    Sí, borrar todo
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setConfirmingClear(false)}>
                    Cancelar
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                variant="outline"
                size="sm"
                disabled={historyCount === 0 || busy}
                onClick={() => setConfirmingClear(true)}
              >
                Borrar historial
              </Button>
            )}
          </section>

          {hasLocalEngine && (
            <details
              className="group space-y-3"
              open={advancedOpen}
              onToggle={(e) => setAdvancedOpen(e.currentTarget.open)}
            >
              <summary className="cursor-pointer font-medium">Avanzado</summary>
              <div className="pt-3">
                <ModelList
                  local={local}
                  chosenModel={settings.chosenModel}
                  onChoose={settings.setChosenModel}
                  disabled={busy}
                />
              </div>
            </details>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
