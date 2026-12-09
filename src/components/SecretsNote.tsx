import { TriangleAlert } from "lucide-react";

interface Props {
  /** Los códigos se guardan en el llavero del sistema (escritorio). */
  secure: boolean;
  /** El almacén seguro falló y algún código quedó en la app sin cifrar. */
  fellBack: boolean;
  /** No se pudo borrar un código del almacén seguro. */
  deleteFailed?: boolean;
}

/** Nota discreta sobre dónde se guardan los códigos de acceso. */
export function SecretsNote({ secure, fellBack, deleteFailed = false }: Props) {
  if (deleteFailed) {
    return (
      <p role="alert" className="flex gap-2 text-xs text-amber-800 dark:text-amber-300">
        <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        No pudimos borrar el código del almacén seguro. Inténtalo de nuevo.
      </p>
    );
  }
  if (secure && fellBack) {
    return (
      <p role="note" className="flex gap-2 text-xs text-amber-800 dark:text-amber-300">
        <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        No pudimos usar el almacén seguro del sistema; los códigos se guardan en esta app sin
        cifrar.
      </p>
    );
  }
  return (
    <p className="text-muted-foreground text-xs">
      {secure
        ? "Los códigos se guardan cifrados en el almacén seguro de tu sistema."
        : "En el navegador, los códigos se guardan en este navegador. No los uses en equipos compartidos."}
    </p>
  );
}
