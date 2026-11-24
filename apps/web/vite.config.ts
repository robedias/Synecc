import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const src = (pkg: string) => fileURLToPath(new URL(`../../packages/${pkg}/src/index.ts`, import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@synecc/ddi-model": src("ddi-model"),
      "@synecc/ui": src("ui")
    }
  },
  server: {
    port: 5173,
    proxy: { "/api": "http://127.0.0.1:3000" }
  },
  build: { target: "es2022" }
});
