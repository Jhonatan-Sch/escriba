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
import { useTranscription } from "@/hooks/useTranscription";

const LANGUAGES = [
  ["auto", "Detectar automáticamente"],
  ["es", "Español (es)"],
  ["en", "Inglés (en)"],
  ["pt", "Portugués (pt)"],
  ["fr", "Francés (fr)"],
  ["de", "Alemán (de)"],
  ["it", "Italiano (it)"],
] as const;

function App() {
  const t = useTranscription();
  const { jobProgress: jp } = t;

  let jobLabel = "Transcribiendo…";
  if (jp) {
    jobLabel = `Transcribiendo trozo ${jp.currentChunk + 1} de ${jp.totalChunks}`;
    if (jp.status === "waiting") jobLabel = `Cuota alcanzada, esperando ${jp.waitSec ?? 0} s`;
    if (jp.status === "retrying") jobLabel = `Error temporal, reintentando en ${jp.waitSec ?? 0} s`;
  }
  const jobPercent = jp ? Math.round((jp.completedChunks / jp.totalChunks) * 100) : 0;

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
          <ApiKeyField value={t.apiKey} onChange={t.setApiKey} disabled={t.busy} />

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
            <Button onClick={t.start} disabled={!t.ready || t.busy || !t.file || !t.apiKey.trim()}>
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
