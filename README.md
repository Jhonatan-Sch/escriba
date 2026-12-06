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

En Windows, además, la transcripción local (whisper.cpp, crate `whisper-rs`) compila C++ y
genera enlaces con bindgen, así que hacen falta:

- **CMake** (viene con las Build Tools de VS 2022 en
  `...\Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin`, o `winget install Kitware.CMake`).
- **LLVM/libclang**: `winget install --id LLVM.LLVM -e` y, si no se detecta, definir
  `LIBCLANG_PATH=C:\Program Files\LLVM\bin`.

Ambos deben estar en el `PATH` al ejecutar `cargo`/`pnpm tauri`. La GPU (Vulkan) es opcional
y se activará más adelante con `--features vulkan` (requiere el SDK de Vulkan).

```sh
pnpm install
pnpm tauri dev
```

Otros scripts: `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm format`, `pnpm build`.

## Licencia

[Apache License 2.0](LICENSE)
