# Escriba

App de código abierto para transcribir audio/video a texto (TXT, DOCX, PDF, SRT, VTT) con
modelos de IA gratuitos en la nube + modelo local, con fallback automático entre proveedores.

- Plan completo, arquitectura y hoja de ruta: [docs/PLAN.md](docs/PLAN.md)
- Estado actual: Fases 0–4 completadas: MVP publicado como v0.1.0 (2026-12-08). Pendientes y Fase 5 (Android) por decidir con el usuario; ver docs/PLAN.md (cabecera y sección 10).
- Comandos: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm tauri dev`.
- Regla de arquitectura: `src/core/` no importa Tauri ni React (lo verifica ESLint).

## Reglas de trabajo

- Responder en español.
- Claude es orquestador: delega implementación a subagentes ligeros (sonnet/haiku) con
  prompts autocontenidos y revisa el resultado; usa skills cuando aporten.
- No avanzar de fase de la hoja de ruta sin aprobación del usuario.
- Stack: Tauri 2 + React + TypeScript (núcleo) + Rust (whisper.cpp, audio). Sin servidor propio
  ("trae tu propia clave").
