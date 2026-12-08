import { Check, Copy, FileText, Subtitles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { languageName } from "@/lib/languages";
import { describeTranscriber, formatAudioLength, formatElapsed } from "@/lib/messages";
import type { TranscriptionOutput } from "@/hooks/useTranscription";

interface Props {
  output: TranscriptionOutput;
  copied: boolean;
  actionError: string | null;
  onCopy: () => void;
  onExport: (kind: "txt" | "srt") => void;
  onNew: () => void;
}

/** Resultado: texto legible, información y acciones. */
export function ResultView({ output, copied, actionError, onCopy, onExport, onNew }: Props) {
  return (
    <section className="space-y-4">
      <div className="bg-card max-h-[28rem] min-h-48 overflow-y-auto rounded-2xl border p-6 shadow-sm">
        <p className="text-base leading-relaxed whitespace-pre-wrap select-text">
          {output.text || "No se detectó voz en este archivo."}
        </p>
      </div>
      <p className="text-muted-foreground text-xs">
        Idioma: {languageName(output.language)} · {formatAudioLength(output.durationSec)} de audio ·
        transcrito en {formatElapsed(output.elapsedSec)} · {describeTranscriber(output.chunks)}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={onCopy}>
          {copied ? <Check /> : <Copy />} {copied ? "¡Copiado!" : "Copiar"}
        </Button>
        <Button variant="outline" onClick={() => onExport("txt")}>
          <FileText /> Guardar como texto (.txt)
        </Button>
        <Button variant="outline" onClick={() => onExport("srt")}>
          <Subtitles /> Guardar subtítulos (.srt)
        </Button>
        <Button variant="ghost" className="ml-auto" onClick={onNew}>
          Nueva transcripción
        </Button>
      </div>
      {actionError && <p className="text-destructive text-sm">{actionError}</p>}
    </section>
  );
}
