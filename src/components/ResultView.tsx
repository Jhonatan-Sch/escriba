import { Check, ChevronDown, Copy, FileText, Loader2, Save, Subtitles } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { languageName } from "@/lib/languages";
import { describeTranscriber, formatAudioLength, formatElapsed } from "@/lib/messages";
import type { ExportKind, TranscriptionOutput } from "@/hooks/useTranscription";

interface Props {
  output: TranscriptionOutput;
  copied: boolean;
  actionError: string | null;
  onCopy: () => void;
  exporting: boolean;
  onExport: (kind: ExportKind) => void;
  onNew: () => void;
}

/** Formatos que necesitan marcas de tiempo. */
const TIMED_KINDS: ExportKind[] = ["srt", "vtt"];
const NO_TIMES_NOTE =
  "Parte del audio se transcribió con un servicio que no da tiempos; los subtítulos no serían precisos.";

/** Resultado: texto legible, información y acciones. */
const EXPORT_OPTIONS: { kind: ExportKind; icon: ReactNode; label: string; hint: string }[] = [
  { kind: "txt", icon: <FileText />, label: "Texto (.txt)", hint: "Texto plano, sin formato" },
  { kind: "docx", icon: <FileText />, label: "Word (.docx)", hint: "Documento editable" },
  { kind: "pdf", icon: <FileText />, label: "PDF (.pdf)", hint: "Listo para leer o imprimir" },
  {
    kind: "srt",
    icon: <Subtitles />,
    label: "Subtítulos SRT (.srt)",
    hint: "Con marcas de tiempo",
  },
  {
    kind: "vtt",
    icon: <Subtitles />,
    label: "Subtítulos WebVTT (.vtt)",
    hint: "Para video en web",
  },
];

export function ResultView({
  output,
  copied,
  actionError,
  exporting,
  onCopy,
  onExport,
  onNew,
}: Props) {
  const hasText = output.paragraphs.length > 0;
  return (
    <section className="space-y-4">
      <div className="bg-card max-h-[max(12rem,calc(100dvh-16rem))] min-h-48 overflow-y-auto rounded-2xl border p-6 shadow-sm">
        <div className="space-y-4 text-base leading-relaxed select-text">
          {hasText ? (
            output.paragraphs.map((p, i) => <p key={i}>{p}</p>)
          ) : (
            <p>No se detectó voz en este archivo.</p>
          )}
        </div>
      </div>
      <p className="text-muted-foreground text-xs">
        Idioma: {languageName(output.language)} · {formatAudioLength(output.durationSec)} de audio ·
        transcrito en {formatElapsed(output.elapsedSec)} · {describeTranscriber(output.chunks)}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={onCopy} disabled={!hasText}>
          {copied ? <Check /> : <Copy />} {copied ? "¡Copiado!" : "Copiar"}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" disabled={exporting || !hasText}>
              {exporting ? <Loader2 className="animate-spin" /> : <Save />}
              {exporting ? "Generando…" : "Guardar como…"}
              {!exporting && <ChevronDown />}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64">
            {EXPORT_OPTIONS.map((o) => (
              <DropdownMenuItem
                key={o.kind}
                disabled={output.withoutTimestamps && TIMED_KINDS.includes(o.kind)}
                onSelect={() => onExport(o.kind)}
              >
                {o.icon}
                <span className="flex flex-col">
                  <span>{o.label}</span>
                  <span className="text-muted-foreground text-xs">{o.hint}</span>
                </span>
              </DropdownMenuItem>
            ))}
            {output.withoutTimestamps && (
              <p className="text-muted-foreground px-2 py-1.5 text-xs">{NO_TIMES_NOTE}</p>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button variant="ghost" className="ml-auto" onClick={onNew}>
          Nueva transcripción
        </Button>
      </div>
      {actionError && (
        <p role="alert" className="text-destructive text-sm">
          {actionError}
        </p>
      )}
    </section>
  );
}
