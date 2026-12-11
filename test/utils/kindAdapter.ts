// Kinds (QuantityKind) held to the specification's cases: a case's operands, as values of one kind, give the
// quantities' answer, kept of the kind; operands of two kinds the case declares are refused (VIM 1.2), by the
// operations and by a kind's check, its map and its schema
import { assertTrue, strictEqual, throws } from "@effect/vitest/utils"
import { Quantity, QuantityKind, QuantitySchema, type QuantityUnit } from "@lescommitters/effect-quantity"
import { BigDecimal, Equal, Exit, Hash, Schema } from "effect"

type Q = Quantity.Quantity

const kindOf = (name: string, unit: QuantityUnit.Unit, step?: Q): any =>
  (QuantityKind.make as any)(name, unit, step === undefined ? undefined : { step: Quantity.step("Q", step as any) })

// The kind an argument declares (`{"kind": …, "value": …}`), if any
const declared = (arg: unknown): string | undefined =>
  typeof arg === "object" && arg !== null && typeof (arg as any).kind === "string" ? (arg as any).kind : undefined

// A kind's answer agrees with the quantities': the same value, of the kind, or the same reason
const agrees = (kinded: unknown, plain: unknown, what: string, kind = "Q"): void => {
  const same = Quantity.isQuantity(kinded)
    ? Quantity.isQuantity(plain) && Equal.equals(kinded, plain) && kinded.unit.kind === kind
    : kinded === plain
  if (!same) throw new Error(`${what}: the kind gives ${String(kinded)}, the quantities ${String(plain)}`)
}

// The kind an operand is of: declared, or named by its symbol (\`1 Gy\`)
const kindOfArg = (arg: unknown, q: Q): string | undefined => declared(arg) ?? q.unit.kind

/** Operands of two kinds, which the quantities refused: refused as values of their kinds too (VIM 1.2). */
export const kindRefused = (
  args: ReadonlyArray<unknown>,
  a: Q,
  b: Q,
  op: "sum" | "subtract" | "min" | "max" | "compare"
): void => {
  const [m, n] = [kindOfArg(args[0], a), kindOfArg(args[1], b)]
  if (m === undefined || n === undefined || m === n) return
  const K = kindOf(m, a.unit)
  const x = K.check(a)
  const y = kindOf(n, b.unit).check(b)
  const refused = {
    sum: QuantityKind.sum,
    subtract: QuantityKind.subtract,
    min: QuantityKind.min,
    max: QuantityKind.max
  }
  // refused by the operations (compared: by the types; the quantities' comparisons throw), by the kind's check, its
  // map and its schema
  if (op !== "compare") throws(() => refused[op](x, y))
  throws(() => K.check(y))
  throws(() => K.map(x, () => y))
  assertTrue(Exit.isFailure(Schema.decodeUnknownExit(QuantitySchema.Kinded(K, QuantitySchema.Quantity))(y)))
}

/** A binary operation of the case on its operands as values of a kind, once the quantities' answer is had. */
export const kindBinary = (
  args: ReadonlyArray<unknown>,
  a: Q,
  b: Q,
  op: "sum" | "subtract" | "min" | "max" | "compare"
): void => {
  // the kind the operands are of: one of them names it, or any
  const name: string = kindOfArg(args[0], a) ?? kindOfArg(args[1], b) ?? "Q"
  const K = kindOf(name, a.unit)
  const x = K.check(a)
  const y = K.check(b)
  switch (op) {
    case "sum":
      return agrees(QuantityKind.sum(x, y), Quantity.sum(a, b as any), op, name)
    case "subtract":
      return agrees(QuantityKind.subtract(x, y), Quantity.subtract(a, b as any), op, name)
    case "min":
      return agrees(QuantityKind.min(x, y), Quantity.min(a, b as any), op, name)
    case "max":
      return agrees(QuantityKind.max(x, y), Quantity.max(a, b as any), op, name)
    case "compare":
      strictEqual(QuantityKind.Order(x, y), Quantity.Order(a, b))
      strictEqual(QuantityKind.Equivalence(x, y), Quantity.Order(a, b) === 0)
      agrees(K.map(x, Quantity.negate), Quantity.negate(a), "map", name)
      return agrees(QuantityKind.negate(x), Quantity.negate(a), "negate", name)
  }
}

/** A value of a kind: made from its amount in every way, its quantity's value, guarded, forgotten as the kind's. */
export const kindValue = (a: Q): void => {
  // a value read of a kind (`1 Gy`) is that kind's; of none, any kind's
  const K = kindOf(a.unit.kind ?? "Q", a.unit)
  const x = K.check(a)
  const again = K(a.amount, a.unit)
  assertTrue(Equal.equals(x, again) && Equal.equals(x, a))
  strictEqual(Hash.hash(x), Hash.hash(again))
  assertTrue(K.is(x) && QuantityKind.isKinded(x) && !kindOf("R", a.unit).is(x))
  // its kind forgotten: the same value, of no kind, which any kind checks
  const plain = x.pipe(QuantityKind.forget)
  assertTrue(Equal.equals(plain, a) && plain.unit.kind === undefined && !QuantityKind.isKinded(plain) && !K.is(plain))
  assertTrue(kindOf("R", a.unit).check(plain).unit.kind === "R")
  // text and a bigint, read in the kind's unit when no unit is given
  assertTrue(Equal.equals(K("1"), K(1n)))
  assertTrue(Equal.equals(K(1n), Quantity.make(BigDecimal.fromBigInt(1n), a.unit)))
  // text that is no amount, or a number (from untyped code), is refused
  throws(() => K("one"))
  throws(() => K(1))
  // its schema reads the quantity as the value, and writes the value
  const S = QuantitySchema.Kinded(K, QuantitySchema.Quantity)
  assertTrue(Equal.equals(Schema.decodeUnknownSync(S)(a), x) && Schema.encodeSync(S)(x as any) === x)
}

/** A conversion of a value of a kind, kept of it; into a unit of another dimension, no value of a kind of that unit. */
export const kindConvert = (a: Q, unit: QuantityUnit.Unit): void => {
  if (!Equal.equals(unit.dimension, a.unit.dimension)) return throws(() => kindOf("Q", unit).check(a))
  // a map within the dimension: the function's reason, or its quantity of the kind
  const kind = a.unit.kind ?? "Q"
  const k = kindOf(kind, a.unit)
  agrees(k.map(k.check(a), (q: Q) => Quantity.convert(q, unit as any)), Quantity.convert(a, unit as any), "map", kind)
  agrees(QuantityKind.convert(k.check(a), unit), Quantity.convert(a, unit as any), "convert", kind)
}

/** A value of a kind times a safe integer. */
export const kindTimes = (a: Q, factor: number): void => {
  const kind = a.unit.kind ?? "Q"
  agrees(QuantityKind.times(kindOf(kind, a.unit).check(a), factor), (Quantity.times as any)(a, factor), "times", kind)
}

/** A kind with a step holds the multiples of it only (D85). */
export const kindStep = (a: Q, step: Q, multiple: boolean): void => {
  const K = kindOf(a.unit.kind ?? "Q", a.unit, step)
  const checked = K.check(a)
  strictEqual(checked === "inexact", !multiple)
  strictEqual(Exit.isSuccess(Schema.decodeUnknownExit(QuantitySchema.Kinded(K, QuantitySchema.Quantity))(a)), multiple)
  if (multiple) {
    agrees(checked, a, "a multiple of the step", K.name)
    agrees(K(a.amount, a.unit), a, "an amount, a multiple of the step", K.name)
  } else {
    throws(() => K(a.amount, a.unit))
    strictEqual(K.map(kindOf(K.name, a.unit).check(a), () => a), "inexact")
  }
}
