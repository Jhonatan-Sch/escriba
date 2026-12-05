import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface Props {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

/** Campo de la clave de Groq con botón mostrar/ocultar y ayuda. */
export function ApiKeyField({ value, onChange, disabled }: Props) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="space-y-2">
      <Label htmlFor="groq-key">Clave de Groq</Label>
      <div className="flex gap-2">
        <Input
          id="groq-key"
          type={visible ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="gsk_..."
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? "Ocultar clave" : "Mostrar clave"}
        >
          {visible ? <EyeOff /> : <Eye />}
        </Button>
      </div>
      <p className="text-muted-foreground text-xs">
        Consigue una clave gratuita en{" "}
        <a
          href="https://console.groq.com/keys"
          target="_blank"
          rel="noreferrer"
          className="select-text underline"
        >
          https://console.groq.com/keys
        </a>
        . Fase temporal: la clave se guarda sin cifrar en este dispositivo; el almacenamiento seguro
        llegará más adelante.
      </p>
    </div>
  );
}
