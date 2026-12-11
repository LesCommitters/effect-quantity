// The runner's own checks, beside the specification's cases: each counted, each failure named
import { Quantity, QuantityUnit } from "@lescommitters/effect-quantity"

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
  Quantity.equals(x as any, y as any) && QuantityUnit.Equivalence(x.unit, y.unit)

// The runner invents no check of its own: each it holds is a case or a property of the specification. The adapters
// hold entries-agree (quantity-spec D76): each case's outcome is the same through every entry point the library
// offers (Schema, writers compiled, installed, derived, redeclared or laddered, the throwing forms, Duration, the
// host's printed and serialised forms)
