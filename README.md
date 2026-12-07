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

- **Vulkan SDK** (solo para compilar; aceleración por GPU en Windows):
  `winget install --id KhronosGroup.VulkanSDK -e` y comprobar que la variable `VULKAN_SDK`
  apunta a su carpeta (p. ej. `C:\VulkanSDK\1.4.363.0`; abre una terminal nueva tras instalar).

Todos deben estar en el `PATH`/entorno al ejecutar `cargo`/`pnpm tauri`.

**GPU:** en Windows la build incluye el backend Vulkan de whisper.cpp (NVIDIA, AMD, Intel) y
elige la GPU dedicada si hay varias. Para usarla no hace falta el SDK, solo el driver de la
GPU. Si el equipo no tiene Vulkan, la app arranca igual y transcribe con CPU. Para forzar CPU
define `ESCRIBA_FORCE_CPU=1`.

**Rutas largas:** la compilación de los shaders de Vulkan genera rutas de más de 250
caracteres, y falla si la carpeta de compilación está en una ruta profunda.

- El repo ya usa el generador **Ninja** (`src-tauri/.cargo/config.toml`). Ninja viene con las
  Build Tools; añade `...\Common7\IDE\CommonExtensions\Microsoft\CMake\Ninja` al `PATH`.
- Si el repo está en una ruta larga (p. ej. dentro de `Documents`), usa una carpeta de
  compilación corta. Una opción es crear `.cargo/config.toml` en una carpeta superior al repo
  con `[build]` y `target-dir = "C:/eb"`. También vale la variable `CARGO_TARGET_DIR=C:\eb`.
- Si ves el error "Generator Ninja does not support instance specification", borra la carpeta
  `build/whisper-rs-sys` del directorio de compilación: es una caché de CMake antigua.

```sh
pnpm install
pnpm tauri dev
```

Otros scripts: `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm format`, `pnpm build`.

## Licencia

[Apache License 2.0](LICENSE)
