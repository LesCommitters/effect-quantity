// Kinds (QuantityKind) held to the specification's cases: a case's operands, as values of one kind, give the
// quantities' answer, kept of the kind; operands of two kinds the case declares are refused (VIM 1.2), where
// quantities of one dimension are not (this library is dimensions-only)
import { assertFalse, assertTrue, strictEqual, throws } from "@effect/vitest/utils"
import { Quantity, QuantityKind, QuantitySchema, type QuantityUnit } from "@lescommitters/effect-quantity"
import { BigDecimal, Equal, Exit, Hash, Schema } from "effect"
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
  const x = K.check(a)
  if (m !== undefined && n !== undefined && m !== n) {
    const y = kindOf(n, b.unit).check(b)
    const refused = {
      sum: QuantityKind.sum,
      subtract: QuantityKind.subtract,
      min: QuantityKind.min,
      max: QuantityKind.max
    }
    throws(() => (op === "compare" ? QuantityKind.Order : refused[op])(x, y))
    assertFalse(Equal.equals(x, y))
    return
  }
  const y = K.check(b)
  switch (op) {
    case "sum":
      return agrees(QuantityKind.sum(x, y), Quantity.sum(a, b as any), op)
    case "subtract":
      return agrees(QuantityKind.subtract(x, y), Quantity.subtract(a, b as any), op)
    case "min":
      return agrees(QuantityKind.min(x, y), Quantity.min(a, b as any), op)
    case "max":
      return agrees(QuantityKind.max(x, y), Quantity.max(a, b as any), op)
    case "compare":
      strictEqual(QuantityKind.Order(x, y), Quantity.Order(a, b))
      strictEqual(QuantityKind.Equivalence(x, y), Quantity.Order(a, b) === 0)
      agrees(K.map(x, Quantity.negate), Quantity.negate(a), "map")
      return agrees(QuantityKind.negate(x), Quantity.negate(a), "negate")
  }
}

/** A value of a kind: made from its amount in every way, equal, hashed, guarded, written and piped as the kind's. */
export const kindValue = (a: Q): void => {
  const K = kindOf("Q", a.unit)
  const x = K.check(a)
  const again = K(a.amount, a.unit)
  assertTrue(Equal.equals(x, again))
  strictEqual(Hash.hash(x), Hash.hash(again))
  assertFalse(Equal.equals(x, a))
  assertFalse(Equal.equals(x, kindOf("R", a.unit).check(a)))
  assertTrue(K.is(x) && !K.is(a) && !kindOf("R", a.unit).is(x))
  assertTrue(x.pipe(QuantityKind.forget) === a)
  strictEqual(String(x), `Q(${Quantity.format(a)})`)
  strictEqual(JSON.stringify(x), JSON.stringify({ _id: "QuantityKind", kind: "Q", quantity: Quantity.format(a) }))
  strictEqual(inspect(x), inspect(x.toJSON()))
  // text and a bigint, read in the base unit when no unit is given
  assertTrue(Equal.equals(K("1"), K(1n)))
  assertTrue(Equal.equals(K(1n).quantity, Quantity.make(BigDecimal.fromBigInt(1n), a.unit)))
  // text that is no amount, or a number (from untyped code), is refused
  throws(() => K("one"))
  throws(() => K(1))
  // its schema reads the quantity as the value, and writes the value as the quantity
  const S = QuantitySchema.Kinded(K, QuantitySchema.Quantity)
  assertTrue(Equal.equals(Schema.decodeUnknownSync(S)(a), x) && Schema.encodeSync(S)(x) === a)
  // a quantity with no kind is no value of the kind
  throws(() => QuantityKind.sum(x, a as any))
  throws(() => K.map(a, Quantity.negate))
}

/** A conversion of a value of a kind, kept of it; into a unit of another dimension, no value of a kind of that unit. */
export const kindConvert = (a: Q, unit: QuantityUnit.Unit): void => {
  const K = kindOf("Q", a.unit)
  if (!Equal.equals(unit.dimension, a.unit.dimension)) return throws(() => kindOf("Q", unit).check(a))
  // a map within the dimension: the function's reason, or its quantity of the kind
  agrees(K.map(K.check(a), (q: Q) => Quantity.convert(q, unit as any)), Quantity.convert(a, unit as any), "map")
  agrees(QuantityKind.convert(K.check(a), unit), Quantity.convert(a, unit as any), "convert")
}

/** A value of a kind times a safe integer. */
export const kindTimes = (a: Q, factor: number): void => {
  const K = kindOf("Q", a.unit)
  agrees(QuantityKind.times(K.check(a), factor), (Quantity.times as any)(a, factor), "times")
}

/** A kind with a step holds the multiples of it only (D85). */
export const kindStep = (a: Q, step: Q, multiple: boolean): void => {
  const K = kindOf("Q", a.unit, step)
  const checked = K.check(a)
  strictEqual(checked === "inexact", !multiple)
  strictEqual(Exit.isSuccess(Schema.decodeUnknownExit(QuantitySchema.Kinded(K, QuantitySchema.Quantity))(a)), multiple)
  if (multiple) {
    agrees(checked, a, "a multiple of the step")
    agrees(K(a.amount, a.unit), a, "an amount, a multiple of the step")
  } else {
    throws(() => K(a.amount, a.unit))
    strictEqual(K.map(kindOf("Q", a.unit).check(a), () => a), "inexact")
  }
}
