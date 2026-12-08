/** Error base de un proveedor de transcripción. */
export class ProviderError extends Error {
  constructor(
    message: string,
    public readonly providerId: string,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

/** Límite de uso alcanzado (HTTP 429). */
export class RateLimitError extends ProviderError {
  constructor(
    message: string,
    providerId: string,
    public readonly retryAfterSec?: number,
  ) {
    super(message, providerId);
  }
}

/** Fallo transitorio: 5xx, red o timeout. Se puede reintentar. */
export class TransientError extends ProviderError {}

/** Credenciales inválidas o sin permiso (401/403). */
export class AuthError extends ProviderError {}

/** Error 4xx no recuperable (p. ej. 413 archivo demasiado grande). */
export class FatalProviderError extends ProviderError {}

/** Ningún proveedor pudo completar el trabajo (o no había ninguno utilizable). */
export class AllProvidersFailedError extends ProviderError {
  constructor(
    message: string,
    public readonly causes: { providerId: string; error: unknown }[],
    providerId = "router",
  ) {
    super(message, providerId);
  }
}
