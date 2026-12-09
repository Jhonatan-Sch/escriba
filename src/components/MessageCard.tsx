import { AlertCircle, Info } from "lucide-react";
import { Button } from "@/components/ui/button";

interface Props {
  kind: "error" | "info";
  message: string;
  /** Sin acción, la tarjeta solo informa (p. ej. se cierra sola). */
  actionLabel?: string;
  onAction?: () => void;
}

/** Tarjeta amable para errores o avisos (p. ej. cancelado), con una acción opcional. */
export function MessageCard({ kind, message, actionLabel, onAction }: Props) {
  const Icon = kind === "error" ? AlertCircle : Info;
  return (
    <section
      role={kind === "error" ? "alert" : "status"}
      className="bg-card space-y-4 rounded-2xl border p-8 text-center shadow-sm"
    >
      <Icon
        className={
          kind === "error"
            ? "text-destructive mx-auto size-10"
            : "text-muted-foreground mx-auto size-10"
        }
        strokeWidth={1.5}
      />
      <p className="text-lg">{message}</p>
      {actionLabel && onAction && (
        <Button size="lg" variant={kind === "error" ? "default" : "outline"} onClick={onAction}>
          {actionLabel}
        </Button>
      )}
    </section>
  );
}
