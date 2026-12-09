import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { formatDuration } from "@/core";

interface Props {
  fileName: string;
  stage: string;
  /** La misma etapa sin el porcentaje, para anunciarla a lectores de pantalla. */
  stageAnnouncement: string;
  /** Pausar solo se ofrece cuando guardaría algo útil (ya hay una parte terminada). */
  canPause: boolean;
  /** 0..1 */
  fraction: number;
  remainingSec: number | null;
  /** Aviso amable (p. ej. cambio de método), si lo hay. */
  notice?: string | null;
  onPause: () => void;
  /** Detiene y descarta lo hecho (pide confirmación). */
  onCancel: () => void;
}

/** Transcribiendo: etapa, barra de progreso, tiempo restante, pausar y cancelar. */
export function ProgressCard({
  fileName,
  stage,
  stageAnnouncement,
  canPause,
  fraction,
  remainingSec,
  notice,
  onPause,
  onCancel,
}: Props) {
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef(false);
  // Al volver de la confirmación ("No, seguir") el foco regresa al botón Cancelar.
  useEffect(() => {
    if (wasConfirming.current && !confirmingCancel) cancelButton.current?.focus();
    wasConfirming.current = confirmingCancel;
  }, [confirmingCancel]);
  return (
    <section className="bg-card space-y-5 rounded-2xl border p-8 text-center shadow-sm">
      <p className="font-medium break-all">{fileName}</p>
      <div className="space-y-3">
        <p className="text-lg" aria-hidden>
          {stage}
        </p>
        <p className="sr-only" aria-live="polite">
          {stageAnnouncement}
        </p>
        <Progress value={Math.round(fraction * 100)} aria-label="Progreso de la transcripción" />
        {remainingSec !== null && (
          <p className="text-muted-foreground text-sm">
            Tiempo restante: {formatDuration(remainingSec)}
          </p>
        )}
        {notice && (
          <p className="text-muted-foreground bg-muted rounded-lg px-3 py-2 text-sm" role="status">
            {notice}
          </p>
        )}
      </div>
      {confirmingCancel ? (
        <div className="space-y-3" role="group" aria-label="Confirmar cancelación">
          <p className="text-sm">
            ¿Cancelar la transcripción? Se perderá lo transcrito hasta ahora.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="destructive" onClick={onCancel}>
              Sí, cancelar
            </Button>
            <Button variant="outline" autoFocus onClick={() => setConfirmingCancel(false)}>
              No, seguir
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap justify-center gap-2">
            {canPause && (
              <Button variant="outline" onClick={onPause}>
                Pausar
              </Button>
            )}
            <Button ref={cancelButton} variant="ghost" onClick={() => setConfirmingCancel(true)}>
              Cancelar
            </Button>
          </div>
          {canPause && (
            <p className="text-muted-foreground text-xs">
              Al pausar se guarda tu avance y podrás continuar más tarde.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
