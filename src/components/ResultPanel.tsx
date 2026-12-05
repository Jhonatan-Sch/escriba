import { Copy, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { TranscriptionOutput } from "@/hooks/useTranscription";

interface Props {
  output: TranscriptionOutput;
  onExport: (kind: "txt" | "srt") => void;
  onCopy: () => void;
}

function formatDuration(sec: number): string {
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const mm = String(m).padStart(2, "0");
  const rr = String(r).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${rr}` : `${m}:${rr}`;
}

/** Transcripción final con su información y botones de exportación. */
export function ResultPanel({ output, onExport, onCopy }: Props) {
  return (
    <div className="space-y-3">
      <Textarea readOnly value={output.text} className="min-h-64 font-mono text-sm" />
      <p className="text-muted-foreground text-xs">
        Idioma: {output.language ?? "desconocido"} · {output.chunks}{" "}
        {output.chunks === 1 ? "trozo" : "trozos"} · Proveedor: {output.provider} · Duración:{" "}
        {formatDuration(output.durationSec)}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => onExport("txt")}>
          <Download /> Exportar TXT
        </Button>
        <Button variant="outline" onClick={() => onExport("srt")}>
          <Download /> Exportar SRT
        </Button>
        <Button variant="outline" onClick={onCopy}>
          <Copy /> Copiar
        </Button>
      </div>
    </div>
  );
}
