// The runner's own checks, beside the specification's cases: each counted, each failure named
import { Quantity } from "@lescommitters/effect-quantity"

export const runnerChecks = { support: 0, violations: [] as Array<string> }

export const fail = (what: string) => {
  runnerChecks.violations.push(what)
}

export const check = (ok: boolean, what: () => string) => {
  runnerChecks.support++
  if (!ok) fail(what())
}

// One quantity and another: the same value in the same unit
export const same = (x: Quantity.Quantity, y: Quantity.Quantity): boolean =>
  Quantity.equals(x as any, y as any) && Quantity.UnitEquivalence(x.unit, y.unit)

// The runner's own checks run unless QUANTITY_SPEC_CASES_ONLY=1: off, what the specification's cases alone exercise
// is measured (`pnpm coverage-spec-cases`)
export const runnerChecking = process.env.QUANTITY_SPEC_CASES_ONLY !== "1"
