import { TriangleAlert } from "lucide-react";

interface Props {
  /** Los códigos se guardan en el llavero del sistema (escritorio). */
  secure: boolean;
  /** El almacén seguro falló y algún código quedó en la app sin cifrar. */
  fellBack: boolean;
}

/** Nota discreta sobre dónde se guardan los códigos de acceso. */
export function SecretsNote({ secure, fellBack }: Props) {
  if (secure && fellBack) {
    return (
      <p role="note" className="flex gap-2 text-xs text-amber-800 dark:text-amber-300">
        <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        No pudimos usar el almacén seguro del sistema; el código se guarda en esta app sin cifrar.
      </p>
    );
  }
  return (
    <p className="text-muted-foreground text-xs">
      {secure
        ? "Los códigos se guardan cifrados en el almacén seguro de Windows."
        : "En el navegador, los códigos se guardan en este navegador. No los uses en equipos compartidos."}
    </p>
  );
}
