// The runner's own checks, beside the specification's cases: each counted, each failure named
import { Quantity } from "@lescommitters/effect-quantity"

export const runnerChecks = { support: 0, violations: [] as Array<string> }

const fail = (what: string) => {
  runnerChecks.violations.push(what)
}

export const check = (ok: boolean, what: () => string) => {
  runnerChecks.support++
  if (!ok) fail(what())
}

// One quantity and another: the same value in the same unit
export const same = (x: Quantity.Quantity, y: Quantity.Quantity): boolean =>
  Quantity.equals(x as any, y as any) && Quantity.UnitEquivalence(x.unit, y.unit)

// What runs beside the cases themselves: adapters give the specification's own cases to the library's other entry
// points (Schema, compiled and derived codecs, Duration, the throwing forms, the host's views); off with
// QUANTITY_SPEC_CASES_ONLY=bare (`pnpm coverage-spec-bare`), to see what the cases reach through one entry point. The
// runner invents no check of its own: every property it holds is a case or a property of the specification
export const adapting = process.env.QUANTITY_SPEC_CASES_ONLY !== "bare"
