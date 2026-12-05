# Escriba

App de código abierto para transcribir audio y video a texto (TXT, DOCX, PDF, SRT, VTT) usando
modelos de IA gratuitos en la nube y un modelo local, con fallback automático entre proveedores.
Sin servidor propio: "trae tu propia clave".

> **Estado:** desarrollo temprano (Fase 0, esqueleto). Todavía no transcribe nada.
> El plan completo está en [docs/PLAN.md](docs/PLAN.md).

## Stack

- Tauri 2 + React + TypeScript + Vite
- Tailwind CSS v4 + shadcn/ui
- Rust (whisper.cpp, audio) en `src-tauri/`
- Vitest, ESLint, Prettier

## Estructura

- `src/core/`: núcleo TypeScript independiente de plataforma (sin Tauri ni React)
- `src/platform/`: interfaz `Platform` e implementaciones (`tauri/`, `web/`)
- `src/components/`, `src/lib/`: interfaz React y utilidades
- `src-tauri/`: backend Rust

## Cómo ejecutar

Requisitos: Node 24, pnpm, [Rust](https://rustup.rs) y, en Windows, las
Microsoft C++ Build Tools (MSVC) con WebView2.

```sh
pnpm install
pnpm tauri dev
```

Otros scripts: `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm format`, `pnpm build`.

## Licencia

[Apache License 2.0](LICENSE)
