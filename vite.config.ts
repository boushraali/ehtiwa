import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

const sharedDir = fileURLToPath(new URL("./shared", import.meta.url));

export default defineConfig({
  root: "client",
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@shared": sharedDir } },
  server: {
    port: 5173,
    // In development the API runs on :8080; the browser only ever talks to Vite.
    proxy: { "/api": { target: "http://localhost:8080", changeOrigin: false } },
  },
  build: { outDir: "../dist/client", emptyOutDir: true },
});
