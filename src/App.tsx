import { AlertCircle, FileAudio, Info } from "lucide-react";
import { ApiKeyField } from "@/components/ApiKeyField";
import { ResultPanel } from "@/components/ResultPanel";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatDuration } from "@/core";
import { useTranscription, type Engine } from "@/hooks/useTranscription";

const LANGUAGES = [
  ["auto", "Detectar automáticamente"],
  ["es", "Español (es)"],
  ["en", "Inglés (en)"],
  ["pt", "Portugués (pt)"],
  ["fr", "Francés (fr)"],
  ["de", "Alemán (de)"],
  ["it", "Italiano (it)"],
] as const;

function formatSize(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`;
}

function describeHardware(hw: NonNullable<ReturnType<typeof useTranscription>["hardware"]>) {
  const gb = (mb: number) => (mb / 1024).toFixed(1).replace(/\.0$/, "");
  const gpu = hw.gpu ? `GPU ${hw.gpu.name} (${gb(hw.gpu.vramMB)} GB)` : "sin GPU compatible";
  return `Tu equipo: CPU ${hw.cpuCores} núcleos · ${gb(hw.ramMB)} GB RAM · ${gpu}`;
}

function App() {
  const t = useTranscription();
  const { jobProgress: jp } = t;

  let jobLabel = "Transcribiendo…";
  if (jp) {
    jobLabel = `Transcribiendo trozo ${jp.currentChunk + 1} de ${jp.totalChunks}`;
    if (jp.status === "waiting") jobLabel = `Cuota alcanzada, esperando ${jp.waitSec ?? 0} s`;
    if (jp.status === "retrying") jobLabel = `Error temporal, reintentando en ${jp.waitSec ?? 0} s`;
  }
  const jobPercent = jp
    ? Math.round(((jp.completedChunks + (jp.chunkFraction ?? 0)) / jp.totalChunks) * 100)
    : 0;

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col gap-6 p-6">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">Escriba</h1>
        <p className="text-muted-foreground text-sm">Transcribe audio y video a texto.</p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>Configuración</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          {t.hasLocalEngine && (
            <div className="space-y-2">
              <Label htmlFor="engine">Motor</Label>
              <Select
                value={t.engine}
                onValueChange={(v) => t.setEngine(v as Engine)}
                disabled={t.busy}
              >
                <SelectTrigger id="engine" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="local">Local (en este equipo)</SelectItem>
                  <SelectItem value="groq">Groq (nube)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}

          {t.engine === "local" ? (
            <div className="space-y-2">
              <Label>Modelo local</Label>
              {t.engineLabel && (
                <p className="text-muted-foreground text-xs">Motor local: {t.engineLabel}</p>
              )}
              {t.hardware && (
                <p className="text-muted-foreground text-xs">{describeHardware(t.hardware)}</p>
              )}
              {t.recommendation && (
                <p className="text-xs">
                  Recomendado:{" "}
                  {t.models.find((m) => m.id === t.recommendation?.modelId)?.label ??
                    t.recommendation.modelId}{" "}
                  — {t.recommendation.reason}
                </p>
              )}
              <ul className="space-y-2">
                {t.models.map((m) => {
                  const downloading = t.download?.id === m.id;
                  return (
                    <li key={m.id} className="space-y-1 rounded-md border p-2">
                      <div className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="local-model"
                          checked={t.localModel === m.id}
                          onChange={() => t.setLocalModel(m.id)}
                          disabled={t.busy}
                        />
                        <span className="flex-1 text-sm">
                          {m.label}{" "}
                          <span className="text-muted-foreground">({formatSize(m.sizeBytes)})</span>
                          {t.recommendation?.modelId === m.id && (
                            <span className="bg-primary text-primary-foreground ml-2 rounded px-1.5 py-0.5 text-xs">
                              Recomendado
                            </span>
                          )}
                          {t.estimates[m.id] !== undefined && (
                            <span className="text-muted-foreground block text-xs">
                              ≈ {Math.max(1, Math.round(t.estimates[m.id] / 60))} min por hora de
                              audio
                            </span>
                          )}
                        </span>
                        {m.downloaded ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => t.deleteModel(m.id)}
                            disabled={t.busy}
                          >
                            Eliminar
                          </Button>
                        ) : downloading ? (
                          <Button size="sm" variant="secondary" onClick={t.cancelDownload}>
                            Cancelar
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => t.downloadModel(m.id)}
                            disabled={t.busy || t.download !== null}
                          >
                            Descargar
                          </Button>
                        )}
                      </div>
                      {downloading && t.download && (
                        <Progress value={Math.round(t.download.fraction * 100)} />
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : (
            <ApiKeyField value={t.apiKey} onChange={t.setApiKey} disabled={t.busy} />
          )}

          <div className="space-y-2">
            <Label htmlFor="language">Idioma</Label>
            <Select value={t.language} onValueChange={t.setLanguage} disabled={t.busy}>
              <SelectTrigger id="language" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LANGUAGES.map(([code, label]) => (
                  <SelectItem key={code} value={code}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>Archivo</Label>
            <div className="flex items-center gap-3">
              <Button variant="outline" onClick={t.pickFile} disabled={!t.ready || t.busy}>
                <FileAudio /> Importar archivo
              </Button>
              <span className="text-muted-foreground truncate text-sm">
                {t.file?.name ?? "Ningún archivo seleccionado"}
              </span>
            </div>
          </div>

          <div className="flex gap-2">
            <Button onClick={t.start} disabled={!t.ready || t.busy || !t.file || !t.canStart}>
              Transcribir
            </Button>
            {t.busy && (
              <Button variant="secondary" onClick={t.cancel}>
                Cancelar
              </Button>
            )}
          </div>

          {t.phase === "preparing" && (
            <div className="space-y-1">
              <p className="text-sm">Preparando audio… {t.prepareProgress} %</p>
              <Progress value={t.prepareProgress} />
            </div>
          )}
          {t.phase === "transcribing" && (
            <div className="space-y-1">
              <p className="text-sm">{jobLabel}</p>
              <Progress value={jobPercent} />
              {t.remainingSec !== null && (
                <p className="text-muted-foreground text-xs">
                  Tiempo restante estimado: {formatDuration(t.remainingSec)}
                </p>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {t.error && (
        <Alert variant="destructive">
          <AlertCircle />
          <AlertTitle>No se pudo completar</AlertTitle>
          <AlertDescription>{t.error}</AlertDescription>
        </Alert>
      )}
      {t.notice && (
        <Alert>
          <Info />
          <AlertDescription>{t.notice}</AlertDescription>
        </Alert>
      )}

      {t.output && (
        <Card>
          <CardHeader>
            <CardTitle>Transcripción</CardTitle>
          </CardHeader>
          <CardContent>
            <ResultPanel output={t.output} onExport={t.exportFile} onCopy={t.copy} />
          </CardContent>
        </Card>
      )}
    </main>
  );
}

export default App;
