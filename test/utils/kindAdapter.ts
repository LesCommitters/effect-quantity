// Kinds (QuantityKind) held to the specification's cases: a case's operands, as values of one kind, give the
// quantities' answer, kept of the kind; operands of two kinds the case declares are refused (VIM 1.2), where
// quantities of one dimension are not (this library is dimensions-only)
import { assertFalse, assertTrue, strictEqual, throws } from "@effect/vitest/utils"
import { Quantity, QuantityKind, type QuantityUnit } from "@lescommitters/effect-quantity"
import { BigDecimal, Equal, Hash, Result } from "effect"
import { inspect } from "node:util"

type Q = Quantity.Quantity

const kindOf = (name: string, unit: QuantityUnit.Unit, step?: Q): any =>
  (QuantityKind.make as any)(name, unit, step === undefined ? undefined : { step: Quantity.step("Q", step as any) })

// The kind an argument declares (`{"kind": …, "value": …}`), if any
const declared = (arg: unknown): string | undefined =>
  typeof arg === "object" && arg !== null && typeof (arg as any).kind === "string" ? (arg as any).kind : undefined

// A kind's answer agrees with the quantities': the same quantity, or the same reason
const agrees = (kinded: unknown, plain: unknown, what: string): void => {
  const same = QuantityKind.isKinded(kinded)
    ? Quantity.isQuantity(plain) && Equal.equals(kinded.quantity, plain)
    : kinded === plain
  if (!same) throw new Error(`${what}: the kind gives ${String(kinded)}, the quantities ${String(plain)}`)
}

/** A binary operation of the case on its operands as values of a kind, once the quantities' answer is had. */
export const kindBinary = (
  args: ReadonlyArray<unknown>,
  a: Q,
  b: Q,
  op: "sum" | "subtract" | "min" | "max" | "compare"
): void => {
  const [m, n] = [declared(args[0]), declared(args[1])]
  const K = kindOf(m ?? "Q", a.unit)
  const x = K.from(a)
  if (m !== undefined && n !== undefined && m !== n) {
    const y = kindOf(n, b.unit).from(b)
    throws(() => (op === "compare" ? K.Order : K[op])(x, y))
    assertFalse(Equal.equals(x, y))
    return
  }
  const y = K.from(b)
  switch (op) {
    case "sum":
      return agrees(K.sum(x, y), Quantity.sum(a, b as any), op)
    case "subtract":
      return agrees(K.subtract(x, y), Quantity.subtract(a, b as any), op)
    case "min":
      return agrees(K.min(x, y), Quantity.min(a, b as any), op)
    case "max":
      return agrees(K.max(x, y), Quantity.max(a, b as any), op)
    case "compare":
      strictEqual(K.Order(x, y), Quantity.Order(a, b))
      strictEqual(K.Equivalence(x, y), Quantity.Order(a, b) === 0)
      return agrees(K.negate(x), Quantity.negate(a), "negate")
  }
}

/** A value of a kind: made from its amount in every way, equal, hashed, guarded, written and piped as the kind's. */
export const kindValue = (a: Q): void => {
  const K = kindOf("Q", a.unit)
  const x = K.from(a)
  const again = K.make(a.amount, a.unit)
  assertTrue(Equal.equals(x, again))
  strictEqual(Hash.hash(x), Hash.hash(again))
  assertFalse(Equal.equals(x, a))
  assertFalse(Equal.equals(x, kindOf("R", a.unit).from(a)))
  assertTrue(K.is(x) && !K.is(a) && !kindOf("R", a.unit).is(x))
  assertTrue(x.pipe(QuantityKind.forget) === a)
  strictEqual(String(x), `Q(${Quantity.format(a)})`)
  strictEqual(JSON.stringify(x), JSON.stringify({ _id: "QuantityKind", kind: "Q", quantity: Quantity.format(a) }))
  strictEqual(inspect(x), inspect(x.toJSON()))
  // text and a bigint, read in the base unit when no unit is given
  const one = K.read("1")
  assertTrue(Result.isSuccess(one) && Equal.equals(one.success, K(1n)))
  assertTrue(Equal.equals(K(1n).quantity, Quantity.make(BigDecimal.fromBigInt(1n), a.unit)))
  // text that is no amount, or a number (from untyped code), is refused
  assertTrue(Result.isFailure(K.read("one")) && Result.isFailure(K.read(1)))
  throws(() => K("one"))
  // a quantity with no kind is no value of the kind
  throws(() => K.sum(x, a))
}

/** A conversion of a value of a kind, kept of it; into a unit of another dimension, no value of a kind of that unit. */
export const kindConvert = (a: Q, unit: QuantityUnit.Unit): void => {
  const K = kindOf("Q", a.unit)
  if (!Equal.equals(unit.dimension, a.unit.dimension)) return throws(() => kindOf("Q", unit).from(a))
  agrees(K.convert(K.from(a), unit), Quantity.convert(a, unit as any), "convert")
}

/** A value of a kind times a safe integer. */
export const kindTimes = (a: Q, factor: number): void => {
  const K = kindOf("Q", a.unit)
  agrees(K.times(K.from(a), factor), (Quantity.times as any)(a, factor), "times")
}

/** A kind with a step holds the multiples of it only (D85). */
export const kindStep = (a: Q, step: Q, multiple: boolean): void => {
  const K = kindOf("Q", a.unit, step)
  strictEqual(K.check(a) === "inexact", !multiple)
  strictEqual(Result.isSuccess(K.read(a.amount, a.unit)), multiple)
  if (multiple) agrees(K.from(a), a, "a multiple of the step")
  else throws(() => K.from(a))
}
