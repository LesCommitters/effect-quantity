import * as Doctest from "@effect/doctest/Plugin"
import * as path from "node:path"
import { defineConfig } from "vitest/config"

export default defineConfig({
  plugins: [Doctest.plugin()],
  resolve: {
    alias: [
      { find: /^@lescommitters\/effect-quantity\/(.*)$/, replacement: path.join(import.meta.dirname, "src/$1.ts") },
      { find: "@lescommitters/effect-quantity", replacement: path.join(import.meta.dirname, "src/index.ts") }
    ]
  },
  test: {
    isolate: false,
    maxWorkers: 1,
    passWithNoTests: true,
    testTimeout: 10_000,
    include: [],
    includeSource: ["src/**/*.ts"]
  }
})
