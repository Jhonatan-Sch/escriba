import { Download, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { LOCAL_UNSUPPORTED_NOTE } from "@/lib/localSupport";
import { formatSize } from "@/lib/messages";

interface Props {
  sizeBytes: number | null;
  reason: string | null;
  download: { fraction: number } | null;
  error: string | null;
  onDownload: () => void;
  onCancel: () => void;
  onUseCloud: () => void;
  /** El procesador no admite el motor local: se ofrece solo el modo rápido. */
  unsupported?: boolean;
  onSetupQuickMode?: () => void;
}

/** Primera vez: explica qué es Escriba y ofrece descargar el motor de transcripción. */
export function WelcomeCard({
  sizeBytes,
  reason,
  download,
  error,
  onDownload,
  onCancel,
  onUseCloud,
  unsupported = false,
  onSetupQuickMode,
}: Props) {
  const downloading = download !== null;
  const percent = Math.round((download?.fraction ?? 0) * 100);
  if (unsupported) {
    return (
      <section className="bg-card space-y-5 rounded-2xl border p-8 text-center shadow-sm">
        <h2 className="text-2xl font-semibold tracking-tight">Te damos la bienvenida</h2>
        <p className="text-lg">Transcribe audio y video gratis con el modo rápido en la nube.</p>
        <p className="text-muted-foreground">{LOCAL_UNSUPPORTED_NOTE}</p>
        <Button size="lg" className="h-12 px-8 text-base" onClick={onSetupQuickMode}>
          <Zap /> Activar el modo rápido
        </Button>
        <p className="text-muted-foreground text-xs">
          Es gratis y se configura en unos minutos. El audio se envía al servicio que elijas.
        </p>
      </section>
    );
  }
  return (
    <section className="bg-card space-y-5 rounded-2xl border p-8 text-center shadow-sm">
      <h2 className="text-2xl font-semibold tracking-tight">Te damos la bienvenida</h2>
      <p className="text-lg">Transcribe audio y video en tu propio equipo, gratis.</p>
      <p className="text-muted-foreground">
        Para empezar, Escriba necesita descargar su motor de transcripción
        {sizeBytes !== null ? ` (${formatSize(sizeBytes)}, solo una vez)` : " (solo una vez)"}. Una
        vez descargado, funciona sin internet.
      </p>

      {downloading ? (
        <div className="mx-auto max-w-sm space-y-3">
          <Progress value={percent} />
          <p className="text-muted-foreground text-sm">Descargando… {percent} %</p>
          <Button variant="outline" onClick={onCancel}>
            Cancelar
          </Button>
        </div>
      ) : (
        <Button size="lg" className="h-12 px-8 text-base" onClick={onDownload}>
          <Download /> Descargar y empezar
        </Button>
      )}

      {error && <p className="text-destructive text-sm">{error}</p>}
      {reason && <p className="text-muted-foreground text-xs">Elegido para tu equipo: {reason}</p>}
      {!downloading && (
        <button
          type="button"
          onClick={onUseCloud}
          className="text-muted-foreground hover:text-foreground text-xs underline underline-offset-4"
        >
          Prefiero usar el modo rápido en la nube
        </button>
      )}
    </section>
  );
}
