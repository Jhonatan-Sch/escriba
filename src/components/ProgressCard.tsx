import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { formatDuration } from "@/core";

interface Props {
  fileName: string;
  stage: string;
  /** 0..1 */
  fraction: number;
  remainingSec: number | null;
  /** Aviso amable (p. ej. cambio de método), si lo hay. */
  notice?: string | null;
  onCancel: () => void;
}

/** Transcribiendo: etapa, barra de progreso, tiempo restante y cancelar. */
export function ProgressCard({ fileName, stage, fraction, remainingSec, notice, onCancel }: Props) {
  return (
    <section className="bg-card space-y-5 rounded-2xl border p-8 text-center shadow-sm">
      <p className="font-medium break-all">{fileName}</p>
      <div className="space-y-3">
        <p className="text-lg">{stage}</p>
        <Progress value={Math.round(fraction * 100)} />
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
      <Button variant="outline" onClick={onCancel}>
        Cancelar
      </Button>
    </section>
  );
}
