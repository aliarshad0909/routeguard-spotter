/// <reference types="vitest/config" />
import path from "node:path";
import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": path.resolve(rootDir, "src") },
  },
  optimizeDeps: {
    // MapLibre ships its own web worker. When the dependency optimizer
    // rewrites the package, the worker entry it emits fails to load, the map
    // style never finishes parsing and the canvas stays blank in development.
    // Serving the package unbundled keeps the worker URL intact.
    exclude: ["maplibre-gl"],
  },
  worker: { format: "es" },
  server: {
    port: 5173,
    host: true,
    proxy: {
      // Keeps the browser on one origin in development, so no CORS
      // preflight is needed and the API base URL stays relative.
      "/api": {
        target: process.env.VITE_PROXY_TARGET ?? "http://localhost:8000",
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: "dist",
    sourcemap: false,
    rollupOptions: {
      output: {
        // Map and visualization libraries are large and change rarely;
        // splitting them keeps the application bundle small and cacheable.
        manualChunks(id) {
          if (id.includes("node_modules/maplibre-gl")) return "maplibre";
          if (id.includes("node_modules/@deck.gl")) return "deck";
          if (id.includes("node_modules/@math.gl")) return "deck";
          return undefined;
        },
      },
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/tests/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    css: false,
  },
});
