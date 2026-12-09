import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { formatSize } from "@/lib/messages";
import type { LocalModels } from "@/hooks/useLocalModels";

interface Props {
  local: LocalModels;
  chosenModel: string | null;
  onChoose: (id: string) => void;
  disabled: boolean;
}

/** Lista de motores (modelos) locales: elegir, descargar y eliminar. Solo en Avanzado. */
export function ModelList({ local, onChoose, disabled }: Props) {
  const { hardware, engineLabel, models, recommendation, estimates, download, activeModel } = local;
  const gb = (mb: number) => (mb / 1024).toFixed(1).replace(/\.0$/, "");
  return (
    <div className="space-y-3">
      {hardware && (
        <p className="text-muted-foreground text-xs">
          Tu equipo: procesador de {hardware.cpuCores} núcleos · {gb(hardware.ramMB)} GB de memoria
          {hardware.gpu ? ` · ${hardware.gpu.name} (${gb(hardware.gpu.vramMB)} GB)` : ""}
        </p>
      )}
      {engineLabel && <p className="text-muted-foreground text-xs">{engineLabel}</p>}
      <div role="radiogroup" aria-label="Motor de transcripción de tu equipo">
        <ul className="space-y-2">
          {models.map((m) => {
            const downloading = download?.id === m.id;
            const inUse = activeModel === m.id;
            return (
              <li key={m.id} className="space-y-2 rounded-lg border p-3">
                <div className="flex items-center gap-3">
                  <input
                    type="radio"
                    name="local-model"
                    aria-label={`Usar ${m.label}`}
                    checked={inUse}
                    onChange={() => onChoose(m.id)}
                    disabled={disabled}
                  />
                  <div className="min-w-0 flex-1 text-sm">
                    <div>
                      {m.label}{" "}
                      <span className="text-muted-foreground">({formatSize(m.sizeBytes)})</span>
                      {recommendation?.modelId === m.id && (
                        <span className="bg-primary text-primary-foreground ml-2 rounded px-1.5 py-0.5 text-xs">
                          Recomendado
                        </span>
                      )}
                      {inUse && <span className="text-muted-foreground ml-2 text-xs">En uso</span>}
                    </div>
                    {estimates[m.id] !== undefined && (
                      <div className="text-muted-foreground text-xs">
                        ≈ {Math.max(1, Math.round(estimates[m.id] / 60))} min por hora de audio
                      </div>
                    )}
                  </div>
                  {m.downloaded ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => local.deleteModel(m.id)}
                      disabled={disabled}
                    >
                      Eliminar
                    </Button>
                  ) : downloading ? (
                    <Button size="sm" variant="secondary" onClick={local.cancelDownload}>
                      Cancelar
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => local.downloadModel(m.id)}
                      disabled={disabled || download !== null}
                    >
                      Descargar
                    </Button>
                  )}
                </div>
                {downloading && download && (
                  <Progress value={Math.round(download.fraction * 100)} />
                )}
              </li>
            );
          })}
        </ul>
      </div>
      {local.error && <p className="text-destructive text-xs">{local.error}</p>}
    </div>
  );
}
