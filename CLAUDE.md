# Escriba

App de código abierto para transcribir audio/video a texto (TXT, DOCX, PDF, SRT, VTT) con
modelos de IA gratuitos en la nube + modelo local, con fallback automático entre proveedores.

- Plan completo, arquitectura y hoja de ruta: [docs/PLAN.md](docs/PLAN.md)
- Estado actual: Fase 1 completada (núcleo + Groq + TXT/SRT). Siguiente: Fase 2 (modelo local por defecto).
- Comandos: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm tauri dev`.
- Regla de arquitectura: `src/core/` no importa Tauri ni React (lo verifica ESLint).

## Reglas de trabajo

- Responder en español.
- Claude es orquestador: delega implementación a subagentes ligeros (sonnet/haiku) con
  prompts autocontenidos y revisa el resultado; usa skills cuando aporten.
- No avanzar de fase de la hoja de ruta sin aprobación del usuario.
- Stack: Tauri 2 + React + TypeScript (núcleo) + Rust (whisper.cpp, audio). Sin servidor propio
  ("trae tu propia clave").
