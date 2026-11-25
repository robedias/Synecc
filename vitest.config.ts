import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const src = (pkg: string) => fileURLToPath(new URL(`./packages/${pkg}/src/index.ts`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@synecc/ddi-model": src("ddi-model"),
      "@synecc/ui": src("ui"),
      "@synecc/db": src("db"),
      "@synecc/connectors": src("connectors"),
      "@synecc/worker": fileURLToPath(new URL("./apps/worker/src/index.ts", import.meta.url))
    }
  },
  test: {
    include: ["packages/*/src/**/*.test.ts", "apps/*/src/**/*.test.ts", "tests/**/*.test.ts"],
    environment: "node",
    testTimeout: 30000
  }
});
