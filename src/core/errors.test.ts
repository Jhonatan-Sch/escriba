import { describe, expect, it } from "vitest";
import {
  AuthError,
  FatalProviderError,
  ProviderError,
  RateLimitError,
  TransientError,
} from "./errors";

describe("errores de proveedor", () => {
  it("heredan de ProviderError y conservan providerId y nombre", () => {
    const errs = [
      new RateLimitError("x", "groq", 5),
      new TransientError("x", "groq"),
      new AuthError("x", "groq"),
      new FatalProviderError("x", "groq"),
    ];
    for (const e of errs) {
      expect(e).toBeInstanceOf(ProviderError);
      expect(e).toBeInstanceOf(Error);
      expect(e.providerId).toBe("groq");
    }
    expect(errs[0].name).toBe("RateLimitError");
    expect((errs[0] as RateLimitError).retryAfterSec).toBe(5);
  });
});
