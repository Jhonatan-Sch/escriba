# core

Núcleo TypeScript independiente de plataforma: futuros `JobManager`, `Chunker`,
`ProviderRouter`, `Merger` y `Exporters`.

**Regla:** nada aquí puede importar de `@tauri-apps/*` ni de `react` (lo aplica ESLint).
Todo acceso a la plataforma se hace a través de la interfaz `Platform` (`src/platform/`).
