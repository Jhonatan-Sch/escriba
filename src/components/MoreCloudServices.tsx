import { useRef, useState, type ReactNode } from "react";
import { Check, Eye, EyeOff } from "lucide-react";
import { validateCloudflare, validateGemini, type KeyValidation } from "@/core";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Settings } from "@/hooks/useSettings";
import { describeKeyFailure } from "@/lib/messages";

interface Props {
  settings: Settings;
  /** Cloudflare solo funciona si la plataforma tiene un `fetch` sin CORS (escritorio). */
  hasHttpFetch: boolean;
  /** `fetch` sin CORS de la plataforma (escritorio), para comprobar Cloudflare y Gemini. */
  httpFetch?: typeof fetch;
  /** Mostrar la sección desplegada al montarse (llegada desde el asistente). */
  defaultOpen?: boolean;
}

type Check = { state: "idle" | "checking" | "ok" } | { state: "error"; message: string };

/** Comprobación de un código: estado, y `run` que lo valida contra el servicio. */
function useCheck(invalidText: string) {
  const [check, setCheck] = useState<Check>({ state: "idle" });
  // Solo cuenta la última comprobación: una respuesta tardía no pisa a una más nueva.
  const latest = useRef(0);
  const reset = () => {
    latest.current++;
    setCheck({ state: "idle" });
  };
  const run = async (validate: () => Promise<KeyValidation>) => {
    const id = ++latest.current;
    setCheck({ state: "checking" });
    try {
      const r = await validate();
      if (id !== latest.current) return;
      setCheck(
        r.ok ? { state: "ok" } : { state: "error", message: describeKeyFailure(r, invalidText) },
      );
    } catch {
      if (id === latest.current) {
        setCheck({
          state: "error",
          message: "No pudimos comprobar el código. Inténtalo de nuevo en un rato.",
        });
      }
    } finally {
      // Nunca se queda en "Comprobando…" (p. ej. si esta comprobación quedó obsoleta).
      if (id === latest.current) setCheck((c) => (c.state === "checking" ? { state: "idle" } : c));
    }
  };
  return { check, reset, run };
}

/** Resultado de la comprobación junto al campo: ✓ o el error, y un botón para repetirla. */
function CheckLine({
  check,
  disabled,
  onCheck,
}: {
  check: Check;
  disabled: boolean;
  onCheck: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={disabled || check.state === "checking"}
        onClick={onCheck}
      >
        Comprobar
      </Button>
      <p role="status" className="text-xs">
        {check.state === "checking" && <span className="text-muted-foreground">Comprobando…</span>}
        {check.state === "ok" && (
          <span className="inline-flex items-center gap-1 text-green-700 dark:text-green-400">
            <Check className="size-3.5" aria-hidden /> Código correcto
          </span>
        )}
        {check.state === "error" && <span className="text-destructive">{check.message}</span>}
      </p>
    </div>
  );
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
export function MoreCloudServices({ settings, hasHttpFetch, httpFetch, defaultOpen }: Props) {
  const cf = useCheck("Ese código de acceso o ese ID de cuenta no funcionan. Revísalos.");
  const gemini = useCheck("Ese código no funciona. Comprueba que lo copiaste entero.");
  const cfReady =
    settings.cloudflareAccountId.trim() !== "" && settings.cloudflareToken.trim() !== "";
  const geminiReady = settings.geminiApiKey.trim() !== "";
  const checkCloudflare = () =>
    cf.run(() =>
      validateCloudflare(settings.cloudflareAccountId, settings.cloudflareToken, httpFetch),
    );
  const checkGemini = () => gemini.run(() => validateGemini(settings.geminiApiKey, httpFetch));
  return (
    <details className="space-y-3" open={defaultOpen || undefined}>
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
            label="ID de cuenta de Cloudflare"
            value={settings.cloudflareAccountId}
            onChange={(v) => {
              cf.reset();
              settings.setCloudflareAccountId(v);
            }}
            disabled={!hasHttpFetch}
          />
          <SecretField
            id="cf-token"
            label="Código de acceso (token)"
            value={settings.cloudflareToken}
            onChange={(v) => {
              cf.reset();
              settings.setCloudflareToken(v);
            }}
            onBlur={() => {
              settings.flushSecrets();
              if (cfReady && cf.check.state === "idle") void checkCloudflare();
            }}
            disabled={!hasHttpFetch}
          />
          <CheckLine
            check={cf.check}
            disabled={!hasHttpFetch || !cfReady}
            onCheck={() => void checkCloudflare()}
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
            label="Código de acceso de Gemini"
            value={settings.geminiApiKey}
            onChange={(v) => {
              gemini.reset();
              settings.setGeminiApiKey(v);
            }}
            onBlur={() => {
              settings.flushSecrets();
              if (geminiReady && gemini.check.state === "idle") void checkGemini();
            }}
          />
          <CheckLine
            check={gemini.check}
            disabled={!geminiReady}
            onCheck={() => void checkGemini()}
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
