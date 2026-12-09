import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatAudioLength } from "@/lib/messages";
import type { HistoryEntry } from "@/lib/jobStore";

interface Props {
  entries: HistoryEntry[];
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
}

/** "Recientes": las últimas transcripciones guardadas en este equipo. */
export function RecentList({ entries, onOpen, onDelete }: Props) {
  if (entries.length === 0) return null;
  return (
    <section className="space-y-2" aria-labelledby="recientes">
      <h2 id="recientes" className="text-muted-foreground text-sm font-medium">
        Recientes
      </h2>
      <ul className="divide-y rounded-2xl border">
        {entries.map((e) => (
          <li key={e.id} className="flex items-center gap-2 pr-2">
            <button
              type="button"
              aria-label={`Abrir «${e.fileName}»`}
              onClick={() => onOpen(e.id)}
              className="hover:bg-muted/50 min-w-0 flex-1 rounded-2xl px-4 py-3 text-left"
            >
              <span className="block truncate font-medium">{e.fileName}</span>
              <span className="text-muted-foreground block text-xs">
                {new Date(e.createdAt).toLocaleDateString("es", {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                })}{" "}
                · {formatAudioLength(e.durationSec)}
              </span>
            </button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Borrar «${e.fileName}» del historial`}
              onClick={() => onDelete(e.id)}
            >
              <Trash2 />
            </Button>
          </li>
        ))}
      </ul>
      <p className="text-muted-foreground text-xs">El historial se guarda solo en este equipo.</p>
    </section>
  );
}
