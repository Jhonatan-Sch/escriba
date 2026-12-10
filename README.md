<div align="center">

# Escriba

**Transcribe audio y video a texto, gratis, en tu equipo o en la nube.**

[![Última versión](https://img.shields.io/github/v/release/Jhonatan-Sch/escriba?label=versi%C3%B3n)](https://github.com/Jhonatan-Sch/escriba/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/Jhonatan-Sch/escriba/ci.yml?branch=main&label=CI)](https://github.com/Jhonatan-Sch/escriba/actions/workflows/ci.yml)
[![Licencia: Apache-2.0](https://img.shields.io/badge/licencia-Apache--2.0-blue)](LICENSE)
![Plataforma: Windows](https://img.shields.io/badge/plataforma-Windows%2010%2F11-0078D4)

### [⬇️ Descargar para Windows](https://github.com/Jhonatan-Sch/escriba/releases/latest)

</div>

<p align="center">
  <img src="docs/screenshots/inicio.png" width="49%" alt="Pantalla de inicio de Escriba: zona para arrastrar un audio o video y selector de idioma">
  <img src="docs/screenshots/resultado.png" width="49%" alt="Resultado de una transcripción en Escriba, con botones para copiar y guardar como Word, PDF o subtítulos">
</p>

Escriba convierte grabaciones, reuniones, clases o videos en texto. Por defecto trabaja **en tu
equipo**, sin cuentas ni claves. Si quieres más velocidad, puedes activar el **modo rápido** con
servicios gratuitos en la nube. Es de código abierto y no tiene servidor propio: tú pones tu propia
clave.

## Características

- **Sin configuración:** instalas, descargas el motor con un clic y transcribes. El modo local es el predeterminado.
- **Local y privado:** usa [whisper.cpp](https://github.com/ggml-org/whisper.cpp). El motor se descarga una sola vez y Escriba recomienda el modelo adecuado para tu equipo. Aprovecha la GPU (Vulkan: NVIDIA, AMD, Intel) si la hay; si no, usa la CPU.
- **Modo rápido (nube):** Groq, con respaldo automático a Cloudflare, luego Gemini y, si todo falla, el motor local.
- **Asistente guiado** para conseguir tu código de acceso de Groq, con comprobación inmediata.
- **Códigos guardados de forma segura** en el Administrador de credenciales de Windows.
- **Pausar y reanudar**, y continuar una transcripción a medias aunque hayas cerrado la app.
- **Historial** de transcripciones recientes.
- **Exporta** a TXT, DOCX, PDF, SRT y VTT.
- **Idioma automático** o el que elijas.
- **Modo oscuro** automático, según el tema de Windows.

## Descargar e instalar

Solo para Windows por ahora. No necesitas saber programar.

1. Entra en la [última versión](https://github.com/Jhonatan-Sch/escriba/releases/latest).
2. En "Assets", descarga el archivo que termina en `-setup.exe`.
3. Haz doble clic en el archivo y sigue el asistente. Se instala solo para tu usuario y no pide
   permisos de administrador.

**Requisitos:** Windows 10 u 11 de 64 bits. El motor local requiere un procesador con AVX2 (casi
todos los fabricados desde 2013; algunos Celeron y Pentium económicos no lo son); el modo rápido
(nube) funciona en cualquier procesador de 64 bits. Escriba usa WebView2, que
ya viene con Windows 11 y con casi todos los Windows 10 actualizados; si falta, el instalador lo
descarga e instala solo (necesita conexión a internet en ese momento).

**Aviso de SmartScreen.** Al abrir el instalador, Windows puede mostrar "Windows protegió su PC".
Es normal: la app todavía no está firmada digitalmente (la firma de código es un trámite de pago o
con requisitos que se hará más adelante), y Windows desconfía de todo programa poco conocido y sin
firma. Para continuar, pulsa **Más información** y luego **Ejecutar de todos modos**.

Escriba es de código abierto: el instalador se compila en GitHub Actions a partir del código
público de este repositorio, así que puedes revisar qué contiene.

## Cómo funciona

|           | Modo local (predeterminado)         | Modo rápido (nube)                   |
| --------- | ----------------------------------- | ------------------------------------ |
| Necesita  | Nada. Descargar el motor una vez    | Un código de acceso gratuito de Groq |
| Velocidad | Depende de tu equipo; mejor con GPU | Normalmente < 10 min por hora        |
| Tu audio  | No sale de tu equipo                | Se envía al servicio en la nube      |

En modo rápido, si un servicio falla o agota su cuota gratuita, Escriba pasa solo al siguiente.
El orden es **Groq → Cloudflare → Gemini → motor local**.

### Servicios en la nube

| Servicio                                                               | Qué necesitas                                          | Notas                                                            |
| ---------------------------------------------------------------------- | ------------------------------------------------------ | ---------------------------------------------------------------- |
| [Groq](https://groq.com)                                               | Un código de acceso (el asistente te guía)             | Servicio principal del modo rápido                               |
| [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/) | Un token con permiso "Workers AI" y el ID de tu cuenta | Respaldo. Cuota gratuita diaria                                  |
| [Google Gemini](https://ai.google.dev)                                 | Un código de acceso y aceptar su aviso de privacidad   | Respaldo. No da tiempos: con él no se pueden exportar SRT ni VTT |

**Privacidad:** en modo local tu audio no sale del equipo. En la nube, el audio se envía al
servicio que lo procesa y se rige por sus condiciones. En el plan gratuito de Gemini, Google puede
usar los datos para mejorar sus modelos, por eso Escriba te pide aceptar el aviso antes de activarlo.

**Trae tu propia clave:** Escriba no tiene servidor propio. Tus códigos van directamente de tu
equipo al servicio que elijas, y las cuotas gratuitas son las tuyas. Más detalle en la
[política de privacidad](PRIVACY.md).

## Preguntas frecuentes

**¿Es gratis?** Sí. El modo local es ilimitado. El modo rápido usa las cuotas gratuitas de cada
servicio, que tienen límites y pueden cambiar.

**¿Mis audios salen de mi equipo?** No en modo local. En modo rápido sí: se envían al servicio en
la nube que lo procese. Escriba no tiene telemetría ni analíticas; todo está explicado en la
[política de privacidad](PRIVACY.md).

**¿Dónde se guardan mis códigos de acceso?** En el Administrador de credenciales de Windows, no en
un archivo de texto de la app.

**¿Por qué Windows muestra un aviso (SmartScreen)?** Porque la app aún no tiene firma digital. Mira
la explicación en [Descargar e instalar](#descargar-e-instalar) y la
[política de firma de código](#política-de-firma-de-código).

**¿Y macOS, Linux o Android?** Están en la [hoja de ruta](docs/PLAN.md), todavía sin fecha.

## Para desarrolladores

**Stack:** Tauri 2, React 19, TypeScript, Vite, Tailwind CSS v4 y shadcn/ui; Rust con whisper.cpp
(`whisper-rs`) para el motor local. Pruebas con Vitest; ESLint y Prettier.

### Requisitos de compilación (Windows)

- Node 24 y [pnpm](https://pnpm.io).
- [Rust](https://rustup.rs) y las Build Tools de Visual Studio 2022 con "Desarrollo para el escritorio con C++".
- **CMake** y **Ninja** (vienen con las Build Tools de VS 2022 en
  `...\Common7\IDE\CommonExtensions\Microsoft\CMake\`; añade la carpeta `Ninja` al `PATH`).
- **LLVM/libclang** (bindgen): `winget install --id LLVM.LLVM -e`; si no se detecta, define
  `LIBCLANG_PATH=C:\Program Files\LLVM\bin`.
- **Vulkan SDK** (solo para compilar): `winget install --id KhronosGroup.VulkanSDK -e` y comprueba
  que `VULKAN_SDK` apunta a su carpeta. CI usa la 1.4.363.0.

Para usar la GPU basta el driver; si el equipo no tiene Vulkan, la app transcribe con CPU. Para
forzar CPU, define `ESCRIBA_FORCE_CPU=1`.

**Rutas largas:** los shaders de Vulkan generan rutas de más de 250 caracteres. El repo ya usa
Ninja (`src-tauri/.cargo/config.toml`), pero si lo tienes en una ruta profunda, compila en una
carpeta corta (por ejemplo `CARGO_TARGET_DIR=C:\eb`). Si ves "Generator Ninja does not support
instance specification", borra `build/whisper-rs-sys` del directorio de compilación (caché antigua
de CMake). El flujo real de compilación está en [ci.yml](.github/workflows/ci.yml).

### Comandos

```sh
pnpm install
pnpm tauri dev      # app de escritorio en desarrollo
pnpm lint
pnpm typecheck
pnpm test
pnpm build          # solo la parte web
pnpm tauri build    # instalador de Windows (NSIS)
```

### Estructura

- `src/core/`: núcleo TypeScript independiente de plataforma (sin Tauri ni React; lo verifica ESLint).
- `src/platform/`: interfaz `Platform` e implementaciones (`tauri/`, `web/`).
- `src/components/`, `src/lib/`: interfaz React y utilidades.
- `src-tauri/`: backend Rust (whisper.cpp, audio, almacén de claves).
- `docs/PLAN.md`: arquitectura, proveedores y decisiones.

### Publicar una versión

Al subir una etiqueta `v*`, [release.yml](.github/workflows/release.yml) genera el instalador y
crea una release en **borrador** para revisarla antes de publicarla.

## Hoja de ruta

Detalle en [docs/PLAN.md](docs/PLAN.md#6-hoja-de-ruta).

| Fase | Contenido                                                                  | Estado              |
| ---- | -------------------------------------------------------------------------- | ------------------- |
| 0    | Repo, Tauri + React, CI, licencia                                          | Hecha               |
| 1    | Núcleo TypeScript y primer servicio en la nube (Groq)                      | Hecha               |
| 2    | Motor local whisper.cpp con GPU Vulkan                                     | Hecha               |
| 3    | Respaldo automático entre servicios, DOCX/PDF/VTT, cortes en silencios     | Hecha               |
| 4    | Claves seguras, reanudación, asistente de modo rápido, pulido e instalador | Hecha (MVP, v0.1.0) |
| 5    | Android                                                                    | Pendiente           |
| 6    | macOS y Linux, versión web con motor local                                 | Pendiente           |
| 7    | iOS                                                                        | Pendiente           |
| 8+   | Hablantes, editor sincronizado, resumen y traducción                       | Idea                |

## Contribuir

Los issues y pull requests son bienvenidos. Antes de enviar cambios, ejecuta `pnpm lint`,
`pnpm typecheck` y `pnpm test`. Si vas a hacer algo grande, abre antes un issue para comentarlo.

Al participar aceptas el [Código de conducta](CODE_OF_CONDUCT.md). Para reportar una
vulnerabilidad de forma privada, mira [SECURITY.md](SECURITY.md). Los cambios de cada versión
están en el [registro de cambios](CHANGELOG.md).

## Política de firma de código

- **Compilación:** las versiones de Windows se compilan exclusivamente en GitHub Actions, a partir
  del código de este repositorio ([release.yml](.github/workflows/release.yml)), en los
  _runners_ de GitHub y sin pasos manuales. Cada instalador se puede rastrear hasta su commit.
- **Roles:** autor y _committer_, revisor y aprobador de las versiones:
  [Jhonatan-Sch](https://github.com/Jhonatan-Sch). Hoy es un proyecto de una sola persona.
- **Estado:** la v0.1.0 **no está firmada**. Está previsto solicitar firma de código gratuita a la
  [SignPath Foundation](https://signpath.org). Si se aprueba, aquí figurará: "Firma de código
  gratuita proporcionada por SignPath.io, certificado de SignPath Foundation". Hasta entonces, no
  se debe dar por hecha.
- **Privacidad:** la app no recopila datos ni tiene telemetría; los detalles, en la
  [política de privacidad](PRIVACY.md).

## Licencia y créditos

Escriba se distribuye bajo la [Licencia Apache 2.0](LICENSE).

Está construido con ayuda de proyectos de terceros:

- [whisper.cpp](https://github.com/ggml-org/whisper.cpp) (MIT): motor de transcripción local.
- [Tauri](https://tauri.app) y [React](https://react.dev): base de la aplicación.
- [shadcn/ui](https://ui.shadcn.com): componentes de interfaz.
- [Noto Sans](https://fonts.google.com/noto) (SIL OFL): fuente incrustada en los PDF
  ([licencia](src/assets/fonts/OFL.txt)).

Groq, Cloudflare, Google y Gemini son marcas de sus respectivos dueños. Escriba es un proyecto
independiente, sin afiliación con ellos.
