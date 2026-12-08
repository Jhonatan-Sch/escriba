import { Button } from "@/components/ui/button";
import { jobProgressCounts, type ActiveJob } from "@/lib/jobStore";

interface Props {
  job: ActiveJob;
  /** Hay que volver a elegir el archivo antes de continuar. */
  needsFile: boolean;
  /** Explicación de por qué no se puede continuar aún (o aviso de archivo incorrecto). */
  message: string | null;
  /** Sin un servicio o modelo listo no se puede continuar. */
  canContinue: boolean;
  onContinue: () => void;
  onPickFile: () => void;
  onDiscard: () => void;
}

/** Aviso en la pantalla inicial: hay una transcripción a medias que se puede continuar. */
export function ResumeCard({
  job,
  needsFile,
  message,
  canContinue,
  onContinue,
  onPickFile,
  onDiscard,
}: Props) {
  const { done, total } = jobProgressCounts(job);
  return (
    <section className="bg-card space-y-4 rounded-2xl border p-6 text-center shadow-sm">
      <p>
        Tienes una transcripción a medias: <span className="font-medium">«{job.fileName}»</span>{" "}
        {total > 0 ? `(${done} de ${total} partes)` : ""}
      </p>
      {message && (
        <p className="text-sm" role="status">
          {message}
        </p>
      )}
      {!canContinue && (
        <p className="text-muted-foreground text-sm">
          Para continuar, configura antes cómo transcribir en Ajustes.
        </p>
      )}
      <div className="flex flex-wrap justify-center gap-2">
        {needsFile ? (
          <Button disabled={!canContinue} onClick={onPickFile}>
            Elegir el archivo
          </Button>
        ) : (
          <Button disabled={!canContinue} onClick={onContinue}>
            Continuar
          </Button>
        )}
        <Button variant="outline" onClick={onDiscard}>
          Descartar
        </Button>
      </div>
    </section>
  );
}
