import { useState, type ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Settings } from "@/hooks/useSettings";

interface Props {
  settings: Settings;
  /** Cloudflare solo funciona si la plataforma tiene un `fetch` sin CORS (escritorio). */
  hasHttpFetch: boolean;
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="select-text underline">
      {children}
    </a>
  );
}

/** Campo de texto secreto con mostrar/ocultar. */
function SecretField({
  id,
  label,
  value,
  onChange,
  onBlur,
  disabled,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  disabled?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex gap-2">
        <Input
          id={id}
          type={visible ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          disabled={disabled}
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? `Ocultar ${label}` : `Mostrar ${label}`}
        >
          {visible ? <EyeOff /> : <Eye />}
        </Button>
      </div>
    </div>
  );
}

/** Servicios gratuitos adicionales (Cloudflare y Gemini) que respaldan al principal. */
export function MoreCloudServices({ settings, hasHttpFetch }: Props) {
  return (
    <details className="space-y-3">
      <summary className="cursor-pointer text-sm font-medium">
        Más servicios en la nube (opcional)
      </summary>
      <div className="space-y-6 pt-3">
        <p className="text-muted-foreground text-sm">
          Si el servicio principal llega a su límite gratuito, usamos estos antes de pasar a tu
          equipo.
        </p>

        <div className="space-y-3">
          <h4 className="text-sm font-medium">Cloudflare</h4>
          {!hasHttpFetch && (
            <p className="text-muted-foreground text-xs">Disponible en la app de escritorio.</p>
          )}
          <SecretField
            id="cf-account"
            label="ID de cuenta"
            value={settings.cloudflareAccountId}
            onChange={settings.setCloudflareAccountId}
            disabled={!hasHttpFetch}
          />
          <SecretField
            id="cf-token"
            label="Token"
            value={settings.cloudflareToken}
            onChange={settings.setCloudflareToken}
            onBlur={settings.flushSecrets}
            disabled={!hasHttpFetch}
          />
          <p className="text-muted-foreground text-xs">
            Gratis en{" "}
            <ExternalLink href="https://dash.cloudflare.com/profile/api-tokens">
              dash.cloudflare.com
            </ExternalLink>
            : crea un token con el permiso &quot;Workers AI&quot; y copia el ID de tu cuenta.
          </p>
        </div>

        <div className="space-y-3">
          <h4 className="text-sm font-medium">Gemini (Google)</h4>
          <SecretField
            id="gemini-key"
            label="Clave"
            value={settings.geminiApiKey}
            onChange={settings.setGeminiApiKey}
            onBlur={settings.flushSecrets}
          />
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={settings.geminiConsent}
              onChange={(e) => settings.setGeminiConsent(e.target.checked)}
            />
            Entiendo que, con el nivel gratuito, Google puede usar el audio para mejorar sus
            productos.
          </label>
          {settings.geminiApiKey.trim() !== "" && !settings.geminiConsent && (
            <p className="text-muted-foreground text-xs">
              Marca la casilla para que Gemini se use al transcribir.
            </p>
          )}
          <p className="text-muted-foreground text-xs">
            Consíguela gratis en{" "}
            <ExternalLink href="https://aistudio.google.com/apikey">
              aistudio.google.com/apikey
            </ExternalLink>
            . No da tiempos, así que no sirve para subtítulos.
          </p>
        </div>
      </div>
    </details>
  );
}
