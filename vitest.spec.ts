// The quantity-spec conformance suite alone, with the library's coverage under it: what the specification exercises,
// not the library's own tests. The thresholds are a ratchet (raise them when the specification covers more, never
// lower them): a drop means a case or a capability left the suite. mergeConfig would concatenate `include`, so the
// test block is replaced.
import { defineConfig } from "vitest/config"
import base from "./vitest.config.ts"

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: ["test/QuantitySpec.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      reporter: ["text-summary", "json-summary", "json"],
      reportsDirectory: "reports/coverage-spec",
      // against quantity-spec 0.7.1, after the unreachable code was removed (2026-12-06)
      thresholds: { statements: 71, branches: 65, functions: 53, lines: 73 }
    }
  }
})
