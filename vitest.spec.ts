// The quantity-spec conformance suite alone, with the library's coverage under it: what the specification exercises,
// not the library's own tests. The thresholds are a ratchet (raise them when the specification covers more, never
// lower them): a drop means a case or a capability left the suite. mergeConfig would concatenate `include`, so the
// test block is replaced.
import { defineConfig } from "vitest/config"
import base from "./vitest.config.ts"

// QUANTITY_SPEC_CASES_ONLY=1 (`coverage-spec-cases`): the runner's own checks off, what the cases alone cover is
// reported, with no threshold; the ratchet holds the cases and the runner's checks together
const casesOnly = process.env.QUANTITY_SPEC_CASES_ONLY === "1"

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: ["test/QuantitySpec.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      reporter: ["text-summary", "json-summary", "json"],
      reportsDirectory: casesOnly ? "reports/coverage-spec-cases" : "reports/coverage-spec",
      // against quantity-spec 0.8.0 in progress: operations (sign to sumByDimension), dimensions, units, dimension checks, views,
      // limit values (D58), canonical text (D59), compiled writers, the Schema adapter, durations, points and host protocols held to every case (2026-12-08)
      ...(casesOnly ? {} : { thresholds: { statements: 100, branches: 100, functions: 100, lines: 100 } })
    }
  }
})
