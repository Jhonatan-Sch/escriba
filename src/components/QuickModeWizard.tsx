import { Check, ClipboardPaste, ExternalLink } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { formatDuration, validateGroqKey } from "@/core";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useClipboardOffer } from "@/hooks/useClipboardOffer";
import type { LocalModels } from "@/hooks/useLocalModels";
import type { Settings } from "@/hooks/useSettings";
import { matchesKeyFormat, maskKey } from "@/lib/keyFormats";
import { describeKeyFailure } from "@/lib/messages";
import type { Platform } from "@/platform";

const GROQ_KEYS_URL = "https://console.groq.com/keys";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  platform: Platform | null;
  settings: Settings;
  local: LocalModels;
  hasLocalEngine: boolean;
  /** Cierra el asistente y abre la sección "Más servicios en la nube" de Ajustes. */
  onOpenMoreServices: () => void;
}

type Step = "intro" | "create" | "done";

/** "~3 min" -> "3 min" para poder escribir "unos 3 min". */
function approx(seconds: number): string {
  return formatDuration(seconds).replace(/^~/, "");
}

function Body({
  platform,
  settings,
  local,
  hasLocalEngine,
  onClose,
  onOpenMoreServices,
}: Omit<Props, "open" | "onOpenChange"> & { onClose: () => void }) {
  const [step, setStep] = useState<Step>("intro");
  const [manual, setManual] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openError, setOpenError] = useState(false);
  // Se pone en false al cerrar el asistente: una comprobación en curso ya no aplica nada.
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);
  const clipboard = useClipboardOffer(platform?.readClipboardText, "groq", step === "create");

  const localSec = hasLocalEngine ? local.estimates[local.activeModel] : undefined;
  const noLocalModel = hasLocalEngine && local.loaded && !local.activeReady;

  const check = async (raw: string) => {
    const key = raw.trim();
    if (key === "" || checking) return;
    setChecking(true);
    setError(null);
    clipboard.clearOffer();
    const result = await validateGroqKey(key);
    if (!aliveRef.current) return;
    setChecking(false);
    if (!result.ok) {
      setError(describeKeyFailure(result));
      return;
    }
    settings.setApiKey(key);
    settings.flushSecrets();
    settings.setMode("cloud");
    setManual("");
    setStep("done");
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void check(manual);
  };

  const paste = async () => {
    setError(null);
    const code = await clipboard.pasteNow();
    if (code !== null) void check(code);
    else setError("No encontramos un código de Groq en el portapapeles. Cópialo o pégalo abajo.");
  };

  if (step === "intro") {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Activar el modo rápido</DialogTitle>
          <DialogDescription>Transcribe en la nube, gratis, en unos minutos.</DialogDescription>
        </DialogHeader>
        <p className="text-sm">
          1 h de audio: {localSec !== undefined && <>unos {approx(localSec)} en tu equipo · </>}
          normalmente menos de 10 min en modo rápido.
        </p>
        <p className="text-muted-foreground text-sm">
          El audio se envía al servicio que elijas para transcribirlo.
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Ahora no
          </Button>
          <Button onClick={() => setStep("create")}>Empezar</Button>
        </div>
      </>
    );
  }

  if (step === "done") {
    return (
      <>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Check className="size-5 text-green-700 dark:text-green-400" aria-hidden /> ¡Modo rápido
            activado!
          </DialogTitle>
          <DialogDescription>Ya puedes transcribir en la nube.</DialogDescription>
        </DialogHeader>
        {hasLocalEngine && (
          <p className="text-muted-foreground text-sm">
            {noLocalModel
              ? "Te recomendamos descargar el motor de tu equipo (en Ajustes, sección Avanzado): así la transcripción nunca se queda a medias si se acaba el límite gratuito."
              : "Si se acaba el límite gratuito, Escriba seguirá en tu equipo."}
          </p>
        )}
        <button
          type="button"
          className="text-muted-foreground hover:text-foreground w-fit text-sm underline underline-offset-4"
          onClick={onOpenMoreServices}
        >
          Añadir más servicios (Cloudflare, Gemini)
        </button>
        <div className="flex justify-end">
          <Button onClick={onClose}>Listo</Button>
        </div>
      </>
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Crea tu código gratis en Groq</DialogTitle>
        <DialogDescription>
          Groq es el servicio recomendado: el más rápido y el que da tiempos para los subtítulos.
        </DialogDescription>
      </DialogHeader>
      <ol className="list-decimal space-y-2 pl-5 text-sm">
        <li>
          Pulsa{" "}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setOpenError(false);
              void platform?.openExternal(GROQ_KEYS_URL).catch(() => {
                if (aliveRef.current) setOpenError(true);
              });
            }}
          >
            <ExternalLink /> Abrir Groq
          </Button>
          {openError && (
            <span role="alert" className="text-destructive mt-1 block">
              No pudimos abrir el navegador. Abre esta dirección:{" "}
              <span className="font-mono select-all">console.groq.com/keys</span>
            </span>
          )}
        </li>
        <li>Inicia sesión (con Google, por ejemplo).</li>
        <li>Pulsa &quot;Create API Key&quot;, ponle cualquier nombre y copia el código.</li>
        <li>Vuelve aquí.</li>
      </ol>

      {clipboard.offer !== null && (
        <div role="alert" className="bg-primary/5 space-y-2 rounded-lg border p-3 text-sm">
          <p>
            Hemos encontrado un código en el portapapeles ({maskKey(clipboard.offer)}). ¿Usarlo?
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={checking} onClick={() => void check(clipboard.offer ?? "")}>
              Usar
            </Button>
            <Button size="sm" variant="outline" onClick={clipboard.clearOffer}>
              No
            </Button>
          </div>
        </div>
      )}

      <form onSubmit={onSubmit} className="space-y-2">
        <Label htmlFor="wizard-code">Pega aquí el código de acceso</Label>
        <div className="flex gap-2">
          <Input
            id="wizard-code"
            type="password"
            value={manual}
            onChange={(e) => {
              setManual(e.target.value);
              setError(null);
            }}
            autoComplete="off"
            spellCheck={false}
            readOnly={checking}
            aria-invalid={error !== null}
            aria-describedby={error ? "wizard-error" : undefined}
          />
          {clipboard.canRead && (
            <Button
              type="button"
              variant="outline"
              disabled={checking}
              onClick={() => void paste()}
            >
              <ClipboardPaste /> Pegar
            </Button>
          )}
        </div>
        {manual.trim() !== "" && !matchesKeyFormat("groq", manual) && (
          <p className="text-muted-foreground text-xs">
            Los códigos de Groq empiezan por &quot;gsk_&quot;.
          </p>
        )}
        <p id="wizard-error" role="alert" className="text-destructive min-h-5 text-sm">
          {error}
        </p>
        <p className="text-muted-foreground text-sm" role="status">
          {checking ? "Comprobando…" : ""}
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={checking || manual.trim() === ""}>
            Comprobar
          </Button>
        </div>
      </form>
    </>
  );
}

/** Asistente guiado para activar el modo rápido: del "qué gano" al código comprobado y guardado. */
export function QuickModeWizard({ open, onOpenChange, ...rest }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {/* Solo se monta abierto: cada vez empieza de cero. */}
        <Body {...rest} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}
