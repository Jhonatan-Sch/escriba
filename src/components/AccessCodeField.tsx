import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface Props {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  autoFocus?: boolean;
}

/** Campo del código de acceso del modo rápido (la clave del servicio), con mostrar/ocultar. */
export function AccessCodeField({ value, onChange, onBlur, autoFocus }: Props) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="space-y-2">
      <Label htmlFor="access-code">Código de acceso</Label>
      <div className="flex gap-2">
        <Input
          id="access-code"
          type={visible ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          autoComplete="off"
          spellCheck={false}
          autoFocus={autoFocus}
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? "Ocultar código" : "Mostrar código"}
        >
          {visible ? <EyeOff /> : <Eye />}
        </Button>
      </div>
      <p className="text-muted-foreground text-xs">
        Consíguelo gratis en{" "}
        <a
          href="https://console.groq.com/keys"
          target="_blank"
          rel="noreferrer"
          className="select-text underline"
        >
          console.groq.com/keys
        </a>
        . Pronto: asistente guiado.
      </p>
    </div>
  );
}
