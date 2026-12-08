import { AccessCodeField } from "@/components/AccessCodeField";
import { ModelList } from "@/components/ModelList";
import { MoreCloudServices } from "@/components/MoreCloudServices";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { LocalModels } from "@/hooks/useLocalModels";
import type { Mode, Settings } from "@/hooks/useSettings";
import { cn } from "@/lib/utils";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings: Settings;
  local: LocalModels;
  hasLocalEngine: boolean;
  /** La plataforma tiene un `fetch` sin CORS (escritorio): habilita Cloudflare. */
  hasHttpFetch: boolean;
  /** Bloquea cambios que afectarían a un trabajo en curso. */
  busy: boolean;
  /** Enfocar el código de acceso al abrir (llegada desde "modo rápido"). */
  focusCloud: boolean;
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
  hasHttpFetch,
  busy,
  focusCloud,
}: Props) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Ajustes</SheetTitle>
          <SheetDescription>Elige cómo quieres transcribir.</SheetDescription>
        </SheetHeader>

        <div className="space-y-8 px-4 pb-8">
          <section className="space-y-3">
            <h3 className="font-medium">Dónde transcribir</h3>
            {!hasLocalEngine && (
              <p className="text-muted-foreground text-sm">
                La transcripción en tu equipo estará disponible pronto en la versión web; usa la app
                de escritorio.
              </p>
            )}
            <div className="space-y-2">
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
            <AccessCodeField
              value={settings.apiKey}
              onChange={settings.setApiKey}
              autoFocus={focusCloud}
            />
            <MoreCloudServices settings={settings} hasHttpFetch={hasHttpFetch} />
          </section>

          {hasLocalEngine && (
            <details className="group space-y-3">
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
