import path from "node:path";
import process from "node:process";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "./src") },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
  },

  // Opciones de Vite pensadas para Tauri (solo aplican en `tauri dev` / `tauri build`)
  // 1. evita que Vite oculte los errores de Rust
  clearScreen: false,
  // 2. Tauri espera un puerto fijo; falla si no está disponible
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: {
      // 3. ignora src-tauri
      ignored: ["**/src-tauri/**"],
    },
  },
});
