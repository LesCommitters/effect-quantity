import * as path from "node:path"
import { defineConfig } from "vitest/config"

const alias = {
  "@lescommitters/effect-quantity": path.join(import.meta.dirname, "src/index.ts")
}

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@lescommitters\/effect-quantity\/(.*)$/, replacement: path.join(import.meta.dirname, "src/$1.ts") },
      { find: "@lescommitters/effect-quantity", replacement: alias["@lescommitters/effect-quantity"] }
    ]
  },
  test: {
    setupFiles: [path.join(import.meta.dirname, "vitest.setup.ts")],
    passWithNoTests: true,
    include: ["test/**/*.test.ts"],
    exclude: ["**/node_modules/**", "**/dist/**", "**/test/utils/**"],
    sequence: { concurrent: true }
  }
})
