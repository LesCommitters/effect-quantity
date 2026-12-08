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

// What runs beside the cases themselves, to measure what the specification alone covers (`pnpm coverage-spec-cases`):
// - adapters give the specification's own cases to the library's other entry points (Schema, compiled and derived
//   codecs, Duration, the throwing forms, the host's views): off only with QUANTITY_SPEC_CASES_ONLY=bare
// - the runner's invented checks (volume, colliding hashes, misuse, arbitraries, pairs) hold
//   properties the specification does not state: off with QUANTITY_SPEC_CASES_ONLY=1 or bare
const casesOnly = process.env.QUANTITY_SPEC_CASES_ONLY
export const adapting = casesOnly !== "bare"
export const runnerChecking = casesOnly !== "1" && casesOnly !== "bare"
// One group of invented checks alone, to see what each reaches: QUANTITY_SPEC_INVENTED=volume,pairs,…
const only = process.env.QUANTITY_SPEC_INVENTED?.split(",")
export const inventing = (group: string): boolean => runnerChecking && (only === undefined || only.includes(group))
