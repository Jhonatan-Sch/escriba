# Escriba — Plan del proyecto

> Estado (2026-12-09): **Fases 0–4.5 completadas → publicada la
> [v0.1.1](https://github.com/Jhonatan-Sch/escriba/releases/tag/v0.1.1)** (instalador de Windows).
> Transcripción local por defecto (whisper.cpp + GPU Vulkan) y modo rápido en la nube con respaldo
> automático (Groq → Cloudflare → Gemini → motor local); claves en el llavero del sistema;
> pausar/reanudar e historial; exportación TXT, DOCX, PDF, SRT y VTT. En CPU sin AVX2 el motor
> local se desactiva y se usa la nube.
> Pendientes: solicitar la firma gratuita a SignPath Foundation (Puter descartado el 2026-12-09).
> Fase 5 (Android) aprobada (sección 12); desarrollo desde el 2026-12-10.

## 1. Visión

Aplicación **de código abierto** tipo TurboScribe para transcribir audio y video a texto
(TXT, DOCX, PDF, SRT, VTT), pensada como **programa** (escritorio y móvil) y con versión web.

Principios:
- **Gratis para el usuario**: usa cuotas gratuitas de proveedores de IA y un modelo local.
- **Sin servidor propio** ("trae tu propia clave"): cada usuario configura sus claves gratuitas;
  sin claves, todo funciona con el modelo local.
- **Audios largos sin problemas** (30 min, 1 h o más): troceado, cola persistente y reanudación.
- **Fallback automático entre proveedores**: si se agota la cuota de uno, se continúa con el siguiente.

## 2. Alcance del MVP

Incluye:
- Importar archivo de audio/video (mp3, m4a, wav, flac, ogg, mp4, mkv, mov, webm).
- Transcripción con cadena de proveedores configurable + modelo local.
- Progreso por trozo, pausa/reanudar, recuperación tras cerrar la app.
- Exportar a TXT, DOCX, PDF, SRT, VTT.
- Gestión de claves de API (guardadas de forma segura en el dispositivo).

Fuera del MVP (fases posteriores): identificación de hablantes, editor sincronizado con el audio,
resumen/traducción con LLM, historial avanzado, transcripción en tiempo real.

## 3. Stack tecnológico

| Pieza | Tecnología | Notas |
|---|---|---|
| Shell multiplataforma | **Tauri 2** | Windows, macOS, Linux, Android, iOS desde un solo código |
| UI | **React + TypeScript + Vite** | Mismo frontend para app y web |
| Estilos | Tailwind CSS + shadcn/ui | Componentes copiados al proyecto (editables) |
| Núcleo (lógica) | **TypeScript** | Cola, enrutador de proveedores, unión de trozos, exportación |
| Motor local (app) | **whisper.cpp** vía `whisper-rs` (Rust) | GPU por Vulkan/CUDA en PC; modelos pequeños en móvil |
| Motor local (web) | **transformers.js** + WebGPU | Más lento; fallback en navegador |
| Decodificación audio | `symphonia` (Rust) en app; WebAudio/ffmpeg.wasm en web | Sin dependencia de ffmpeg instalado |
| Exportación | `docx`, `pdf-lib` (JS) | Generado en el dispositivo |
| Persistencia | SQLite (plugin Tauri) en app; IndexedDB en web | Cola de trabajos y transcripciones |
| Claves | Stronghold / keychain del SO en app; almacenamiento local cifrado en web | |
| CI/CD | GitHub Actions | Builds de todas las plataformas (macOS/iOS en runners de GitHub) |
| Hosting web | GitHub Pages o Cloudflare Pages | Gratis, sitio estático |

Lenguajes a aprender: **TypeScript** (≈85–90 % del código) y **Rust** (motor local y audio).

## 4. Arquitectura

```
┌──────────────────────── UI (React) ────────────────────────┐
│  Importar · Cola/progreso · Ajustes (claves, prioridad) ·  │
│  Vista de transcripción · Exportar                         │
└───────────────┬────────────────────────────────────────────┘
                │
┌───────────────▼──────────── Núcleo (TypeScript) ───────────┐
│  JobManager ── cola persistente de trabajos y trozos       │
│  Chunker ───── audio → 16 kHz mono → trozos con solape     │
│  ProviderRouter ── cadena de prioridad + estado de cuotas  │
│  Merger ────── une trozos, corrige tiempos, quita solapes  │
│  Exporters ─── TXT · DOCX · PDF · SRT · VTT                │
└───────┬───────────────────────────────┬────────────────────┘
        │ interfaz Provider             │ interfaz Platform
┌───────▼─────────┐            ┌────────▼──────────────────────┐
│ Adaptadores     │            │ App (Tauri/Rust): whisper.cpp,│
│ nube: Groq,     │            │   symphonia, SQLite, keychain │
│ Gemini, ...     │            │ Web: transformers.js, WebAudio│
└─────────────────┘            │   IndexedDB                   │
                               └───────────────────────────────┘
```

### 4.1 Flujo de un trabajo
1. El usuario importa un archivo → se crea un **Job**.
2. **Chunker**: decodifica, remuestrea a 16 kHz mono y corta en trozos de ~5–10 min
   con ~2–5 s de solape (idealmente cortando en silencios). Se comprimen para respetar
   el tamaño máximo por petición de cada proveedor.
3. Cada trozo es una **tarea** persistida (`pendiente → en curso → hecha / fallida`).
4. **ProviderRouter** asigna cada tarea al primer proveedor disponible de la cadena.
5. **Merger** desplaza las marcas de tiempo de cada trozo y elimina el texto duplicado del solape.
6. Se guarda la transcripción y se puede exportar.

### 4.2 Fallback de proveedores
- Interfaz común: `transcribe(chunk, opciones) → { segmentos[{inicio, fin, texto}], idioma }`.
- Cadena configurable, ej.: `Groq → Gemini → Cloudflare → … → Local`.
- Ante **cuota agotada** (HTTP 429 o equivalente): el proveedor queda en *enfriamiento*
  hasta la hora de reinicio que indique (`retry-after`, cabeceras de rate-limit) y la tarea
  pasa al siguiente proveedor.
- Ante error transitorio (5xx, red): reintento con espera exponencial, luego fallback.
- El modelo **local** es siempre el último eslabón → la transcripción nunca se queda bloqueada.
- Se registra qué proveedor transcribió cada trozo (visible para el usuario).

## 5. Proveedores gratuitos

Verificado en diciembre de 2026 con fuentes oficiales. (nv) = no verificado: hay que probarlo al implementar.

| # | Proveedor | Gratuidad | Límites clave | Timestamps | Notas |
|---|---|---|---|---|---|
| 1 | **Groq** (whisper-large-v3-turbo / v3) | Recurrente | 20 RPM, 2.000 RPD, 2 h audio/hora, 8 h/día, ≤25 MB por archivo | Segmento + palabra | 429 + `retry-after`, `x-ratelimit-*`. ¿Tarjeta? (nv) |
| 2 | **Cloudflare Workers AI** (whisper-large-v3-turbo) | Recurrente diaria | 10.000 Neurons/día ≈ 200 min/día, reinicio 00:00 UTC | Segmentos + VTT | ✅ Probado (2026-12-08): acepta trozos de 600 s (~25,6 MB en base64). Sin CORS: va por tauri-plugin-http (solo escritorio). Cuota agotada = código 3036 |
| 3 | **Google Gemini** Flash / Flash-Lite | Recurrente | RPM/RPD solo visibles en AI Studio (nv), inline ≤20 MB | **No estructurados** | ⚠️ El free tier usa los datos para entrenar: avisar al usuario. ✅ Probado (2026-12-08) con `gemini-3.8-flash`; trozos >14 MB por la Files API |
| 4 | **ElevenLabs Scribe** | Mensual | 4,5 h/mes batch | (nv) | Alta calidad |
| 5 | **Deepgram** Nova-3 | Crédito único $200, sin tarjeta | ≈775 h en total | Palabra | No caduca |
| 6 | AssemblyAI ($50) · Speechmatics ($100) · Gladia (50 €) | Crédito único | — | (nv) | Opcionales. Gladia entrena con los datos por defecto |
| 7 | **Local** (whisper.cpp) | Ilimitado | Depende del hardware | Segmento + palabra | Siempre el último eslabón |

**Descartados:** OpenAI (sin nivel gratuito), Mistral Voxtral (el plan Free no da acceso a la API, devuelve 402), Hugging Face (sin créditos gratuitos), Google Cloud STT (exige tarjeta), Azure F0 (solo tiempo real con 1 conexión a la vez, no transcribe archivos).

**Implicaciones de diseño:**
- **Trozos de ≤25 MB**, el límite de Groq. Con audio comprimido (p. ej. Opus/MP3 de 16 kHz mono), 10 minutos ocupan bastante menos de 25 MB.
- Los proveedores **sin timestamps fiables** (Gemini) sirven para TXT/DOCX/PDF, pero no para SRT/VTT. El router debe conocer las *capacidades* de cada proveedor.
- Los **créditos únicos** van detrás de las cuotas recurrentes, para no gastarlos mientras haya cuota gratuita que se renueva.
- Mostrar un **aviso de privacidad** antes de activar proveedores que entrenan con los datos.

### 5.1 Experiencia del usuario final (decidido 2026-12-05)

Principio: **valor primero, configuración después**. El usuario no debe saber qué es una API key
para transcribir.

1. **Por defecto: modelo local.** Instalar → arrastrar audio → transcribir. Sin cuentas ni claves.
2. **"Modo rápido" opcional (nube)**, sin tecnicismos ("Groq", "API key" no aparecen en la UI
   principal). Asistente guiado: abre la página del proveedor, instrucciones paso a paso, detección
   de la clave en el portapapeles y **validación inmediata** con una petición de prueba. La app lo
   sugiere según el hardware ("en tu equipo, 1 h de audio ≈ 40 min en local o ≈ 2 min en modo rápido").
3. **Puter.js**: evaluado el 2026-12-08 y **aplazado a la Fase 4** (decisión del autor). Tiene
   `puter.ai.speech2txt`, pero: sus términos (sección 8, 2023) prohíben apps de terceros; la
   política de privacidad (2022) no cubre la IA ni a los terceros que reciben el audio; no hay
   evidencia de que `puter.auth.signIn` funcione en WebView2/Tauri (`unsupported_origin`); la
   cuota gratuita y el coste por hora no se publican; máx. 10 MiB por petición y tiempos solo por
   palabra (con Gemini). Revisar al hacer el asistente de "Modo rápido" y preguntar a Puter.
   Fuentes: docs.puter.com/AI/speech2txt, docs.puter.com/Auth/signIn, puter.com/terms, puter.com/privacy.

   **Descartado (2026-12-09)**: términos que prohíben su uso en apps de terceros, privacidad sin
   cobertura de IA, inicio de sesión no probado en WebView2 y coste no publicado. Solo se
   revisaría si cambian sus términos.
4. **OpenRouter (OAuth PKCE)**, más adelante: login de un clic para quien prefiera pagar
   céntimos por máxima calidad.

Descartado: **Google OAuth + Gemini** (no está claro si la cuota se cobra al usuario o al
desarrollador; exige verificación de Google; límite de 100 usuarios sin verificar), y
**clave compartida dentro de la app** (cualquiera puede extraerla, la cuota es única para todos
y va contra las condiciones de los proveedores).

## 6. Hoja de ruta

| Fase | Contenido | Plataformas |
|---|---|---|
| 0 | ✅ Repo, Tauri + React, CI básico, estructura de carpetas, licencia | — |
| 1 | ✅ Núcleo TS: Job/Chunker/Merger + 1 proveedor nube (Groq) + exportación TXT/SRT | Windows + Web |
| 2 | ✅ Motor local whisper.cpp (descarga de modelos, GPU Vulkan, modelo según hardware) → **experiencia por defecto, sin claves** | Windows |
| 3 | ✅ ProviderRouter con fallback + Cloudflare y Gemini + DOCX/PDF/VTT + cortes en silencios (Puter aplazado a la Fase 4) | Windows + Web |
| 4 | ✅ Persistencia, reanudación, gestión segura de claves, **asistente "Modo rápido"**, pulido UI → **MVP** | Windows + Web |
| 5 | Android (modelos pequeños, permisos, background) | Android |
| 6 | Builds macOS / Linux en GitHub Actions, publicación de releases + **versión web publicada con motor local (transformers.js + WebGPU)** (aplazado desde la 2d) | macOS, Linux, Web |
| 7 | iOS (requiere cuenta Apple para publicar) | iOS |
| 8+ | Hablantes, editor sincronizado, resumen/traducción con LLM | Todas |

## 7. Forma de trabajo

- Claude actúa como **orquestador**: planifica, define tareas acotadas y revisa.
- La implementación se delega a subagentes de modelos más ligeros (Sonnet / Haiku).
- Se usan skills cuando aportan (exportación docx/pdf, ejecutar la app, code review por fase).
- No se avanza de fase sin el visto bueno del autor.

## 8. Decisiones abiertas

- [x] Licencia: **Apache-2.0** (permisiva + protección de patentes, compatible con la App Store de iOS; la misma que usa Tauri).
- [x] Nombre: **Escriba**. (Repo en GitHub: se crea en la Fase 0.)
- [x] UI: **Tailwind CSS + shadcn/ui**.
- [x] Modelos por defecto: PC con GPU → large-v3-turbo q5 (~550 MB); PC sin GPU → small; móvil → base (tiny en equipos modestos). Se descargan en el primer uso; no van en el instalador.
- [x] Lista y orden por defecto de proveedores: orden de la sección 5, confirmado por el autor (2026-12-05).

## 9. Fase 3 (aprobada 2026-12-06, completada 2026-12-08)

| Paso | Contenido |
| --- | --- |
| 3a | **ProviderRouter**: cadena con fallback automático, enfriamiento por cuota (`retry-after`), respeto de capacidades (sin timestamps → no apto para SRT/VTT) |
| 3b | **Cortes en silencios** (elimina el texto repetido entre trozos) |
| 3c | Exportar **DOCX, PDF y VTT** |
| 3d | Más proveedores: **Cloudflare**, **Gemini** (con aviso de privacidad). Puter: evaluado y aplazado a la Fase 4 (ver 5.1) |

Política del router:

- Modo **"En este equipo"** (por defecto): solo local; nunca envía audio fuera.
- Modo **"Rápido en la nube"**: nube primero (Groq → Cloudflare → …); si se agotan todas las
  cuotas, el **modelo local termina el trabajo** en lugar de fallar.

## 10. Fase 4 (aprobada y completada 2026-12-08) → MVP v0.1.0

| Paso | Contenido |
| --- | --- |
| 4a | **Claves seguras**: llavero del sistema (Administrador de credenciales de Windows) con el crate `keyring`, migración automática desde localStorage. En web siguen en el navegador, con nota honesta (cifrar sin secreto no protege nada). Sustituye a Stronghold, que Tauri dejará de mantener |
| 4b | **Reanudación e historial**: estado del trabajo en JSON tras cada trozo; ofrecer continuar al abrir; lista de transcripciones recientes. JSON en vez de SQLite: suficiente para el MVP (SQLite, con el historial avanzado) |
| 4c | **Asistente "Modo rápido"**: estimación según el equipo, guía paso a paso, detección de la clave en el portapapeles y validación inmediata sin gastar cuota. Revisar Puter si han cambiado sus términos |
| 4d | **Pulido**: textos, estados vacíos, errores, accesibilidad, modo oscuro; revisión de código |
| 4e | **Instalador de Windows** generado en GitHub Actions al publicar una versión (v0.1.0); decidir sobre la firma de código |

**Nota 4e (decidido):** v0.1.0 se publica **sin firma de código**; la firma gratuita para código abierto se pedirá más adelante (de ahí el aviso de SmartScreen, explicado en el README). Instalador **NSIS por usuario** (`installMode: currentUser`, sin administrador; WebView2 con `downloadBootstrapper`). El workflow `.github/workflows/release.yml` se dispara al subir una etiqueta `v*` y crea una **release en borrador** con el instalador, para revisarla antes de publicarla. Lección del primer borrador: el instalador de CI se cerraba al arrancar (0xc000001d, instrucción ilegal) porque whisper.cpp se compilaba con `-march=native` del servidor (AVX-512). Arreglo: `GGML_NATIVE=OFF` en `src-tauri/.cargo/config.toml` (base AVX2). Mejora futura: variantes de CPU elegidas al arrancar (`GGML_BACKEND_DL` + `GGML_CPU_ALL_VARIANTS`) para procesadores sin AVX2. Segunda lección: el exe dependía de `MSVCP140.dll` (Visual C++ Redistributable, ausente en un Windows recién instalado); se enlaza estática la biblioteca de C/C++ (`crt-static` + `CMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded` con la política CMP0091). `vulkan-1.dll` ya era de carga diferida (`vulkan_guard.rs`). **v0.1.0 publicada el 2026-12-08.**

## 11. Fase 4.5 (aprobada 2026-12-09) → v0.1.1 ✅ (publicada 2026-12-09)

| Paso | Contenido |
| --- | --- |
| 4.5a | ✅ **Preparación para la firma**: PRIVACY.md, SECURITY.md, CODE_OF_CONDUCT.md, CHANGELOG.md y política de firma en el README. Solicitar firma gratuita a **SignPath Foundation**. Plan B: **Certum** (≈ 49 €/año). **Azure Artifact Signing** descartado: no está disponible para particulares fuera de EE. UU. y Canadá |
| 4.5b | **Captura de pantalla** en el README (`docs/screenshots/`) ✅ |
| 4.5c | **Procesadores sin AVX2**: investigar el coste de (1) el mínimo, que la app arranque y funcione solo en modo nube, y (2) el completo, variantes de CPU (`GGML_BACKEND_DL` + `GGML_CPU_ALL_VARIANTS`). ✅ Elegido el mínimo: `cpu.rs` detecta AVX2 antes de tocar ggml; verificado con Intel SDE (`-snb`, `-nhm`) |
| 4.5d | **Probar una nota de voz .opus de WhatsApp** ✅ |
| 4.5e | **Publicar v0.1.1** ✅ |

**Nota:** ninguna firma elimina el aviso de SmartScreen al instante; la reputación se acumula con
el tiempo ([fuente](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)).

## 12. Fase 5: Android (plan aprobado 2026-12-09; desarrollo desde el 2026-12-10) → v0.2.0

| Paso | Contenido |
| --- | --- |
| 5a | **Herramientas y primera versión en un móvil real**: Android Studio, SDK, NDK, JDK y destinos de Rust para Android. Pruebas por USB en un teléfono físico (el emulador es demasiado pesado con 7,7 GB de RAM) |
| 5b | **Modo nube en Android**: selección de archivos (`content://`), códigos en el almacén cifrado de Android, interfaz táctil para pantallas de ~360 px |
| 5c | **Motor local en el móvil** (whisper.cpp para ARM, modelos base/tiny, solo CPU). **Fuera de la primera versión**: se hará después si se complica |
| 5d | **"Compartir con Escriba"** desde otras apps (p. ej. notas de voz de WhatsApp) y que Android no corte los trabajos largos (servicio en primer plano, en Kotlin) |
| 5e | **APK firmado en GitHub Actions** y publicación de la **v0.2.0** (Android + Windows). Después, solicitar la firma a SignPath Foundation |

**Decisiones (2026-12-09):**
- Versión mínima: **Android 7 (API 24)**, la mínima de Tauri 2. Teléfono de pruebas del autor: **realme 7 Pro**.
- Distribución: **APK en GitHub Releases** (gratis). Google Play queda para más adelante.
- Primera versión: **5a + 5b + 5d**; 5c después.
- Firma de Windows: se solicita a SignPath con la v0.2.0, cuando el proyecto tenga tres versiones publicadas. La verificación en dos pasos de GitHub ya está activa.
