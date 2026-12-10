# Registro de cambios

Todos los cambios relevantes de Escriba se documentan en este archivo.

El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y el proyecto usa
[Versionado Semántico](https://semver.org/lang/es/).

## [Unreleased]

## [0.1.1] - 2026-12-09

### Cambiado

- En procesadores sin AVX2 la app ya no se cierra al arrancar: el motor local se desactiva con un
  aviso amable y todo se ofrece por el modo rápido en la nube, que funciona en cualquier
  procesador de 64 bits. Se comprueba el procesador antes de tocar whisper.cpp/ggml.
- La vista del resultado aprovecha toda la altura de la ventana.
- La opción de idioma automático se llama "Detectar automáticamente" y ya no se corta.

### Corregido

- El idioma detectado en la nube aparecía en inglés ("Spanish"); ahora se muestra en español en la
  app y en los documentos exportados, también para idiomas fuera de la lista.

### Documentación

- Capturas de pantalla en el README.

### Notas

- Comprobado con Intel SDE emulando procesadores Sandy Bridge (sin AVX2) y Nehalem (sin AVX).
- El motor local sigue necesitando AVX2. El instalador sigue sin firmar.

## [0.1.0] - 2026-12-08

Primera versión pública (MVP) para Windows 10/11 de 64 bits.

### Añadido

- Transcripción local con whisper.cpp, aceleración por GPU con Vulkan (NVIDIA, AMD, Intel) y caída
  automática a CPU. Recomendación del modelo y estimación de tiempos según el equipo.
- Modo rápido en la nube con Groq y respaldo automático Cloudflare Workers AI, luego Google Gemini
  y, si todo falla, el motor local. Aviso de privacidad antes de activar Gemini.
- Corte del audio en silencios para procesarlo por trozos.
- Exportación a TXT, DOCX, PDF, SRT y VTT.
- Códigos de acceso guardados en el almacén seguro del sistema (Administrador de credenciales de
  Windows), con migración automática desde el almacenamiento anterior.
- Pausar y reanudar, continuar un trabajo a medias tras cerrar la app e historial de transcripciones.
- Asistente guiado del modo rápido con detección del código en el portapapeles (con confirmación)
  y validación inmediata.
- Botón para cancelar una transcripción.
- Accesibilidad, mensajes de error claros y modo oscuro automático.
- Instalador NSIS por usuario (sin permisos de administrador) generado en GitHub Actions.

### Notas

- El instalador **no está firmado**, por lo que Windows SmartScreen puede mostrar un aviso.
- Requiere un procesador con AVX2.

[Unreleased]: https://github.com/Jhonatan-Sch/escriba/compare/v0.1.1...HEAD
[0.1.1]: https://github.com/Jhonatan-Sch/escriba/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/Jhonatan-Sch/escriba/releases/tag/v0.1.0
