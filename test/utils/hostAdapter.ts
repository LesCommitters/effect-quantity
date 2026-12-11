// The host's view of the library's values: printing, serialising and inspecting them, and the throwing twins
import type { QuantityCodec } from "@lescommitters/effect-quantity"
import { Dimension, Quantity, QuantitySchema, QuantityUnit } from "@lescommitters/effect-quantity"
import { BigDecimal, Equal, Result, Schema } from "effect"
import { inspect } from "node:util"
import { check } from "./checks.ts"

/**
 * A value as the host shows it: printed, serialised and inspected as its text; its unit and dimension too, each equal
 * only to its own kind; piped through a function, that function's result
 */
export const hostValue = (q: Quantity.Quantity): void => {
  // Long values print as the short ones do: their texts, a thousand digits and more, are not written again here
  const a = BigDecimal.normalize(q.amount)
  if (Math.abs(a.scale - q.unit.exponent) > 1000 || a.value.toString(16).length > 800) return
  let text: string
  try {
    text = Quantity.format(q)
  } catch {
    // past what can be written (an exponent past a million): it has no text to print
    return
  }
  const unit = QuantityUnit.format(q.unit)
  const json = { _id: "Quantity", amount: BigDecimal.format(q.amount), unit }
  check(
    String(q) === `Quantity(${text})` && JSON.stringify(q) === JSON.stringify(json) && inspect(q) === inspect(json),
    () => `${text} prints otherwise`
  )
  const u = q.unit
  const d = u.dimension
  check(
    String(u) === `Unit(${unit})` && JSON.stringify(u) === JSON.stringify({ _id: "Unit", value: unit }) &&
      String(d) === `Dimension(${Dimension.format(d)})` &&
      JSON.stringify(d) === JSON.stringify({ _id: "Dimension", value: Dimension.format(d) }),
    () => `${text}: its unit or dimension prints otherwise`
  )
  check(
    // a unit naming a kind is another unit than the power of ten naming none (QuantityUnit.withKind)
    Equal.equals(u, QuantityUnit.make(d, u.exponent)) ===
        (u.numerator === 1n && u.denominator === 1n && u.kind === undefined) &&
      !Equal.equals(u, d) && !Equal.equals(d, u) && Equal.equals(d, Dimension.parseUnsafe(Dimension.format(d))),
    () => `${text}: its unit or dimension equal to another kind of value`
  )
  check(q.pipe((x) => x) === q && d.pipe((x) => x) === d, () => `${text}: piped otherwise`)
  // equal only to its own kind, called as the host calls it (Equal.equals compares hashes first); ordered as itself
  check(
    !(d as any)[Equal.symbol](u) && !(u as any)[Equal.symbol](d) && !(q as any)[Equal.symbol](u) &&
      (d as any)[Equal.symbol](Dimension.parseUnsafe(Dimension.format(d))) &&
      Dimension.Order(d, Dimension.parseUnsafe(Dimension.format(d))) === 0,
    () => `${text}: equal to another kind, or not ordered as itself`
  )
  // a schema's formatter writes its value's text
  check(
    quantityFormatter(q) === text && dimensionFormatter(d) === Dimension.format(d),
    () => `${text}: formatted otherwise by its schema`
  )
}

const quantityFormatter = Schema.toFormatter(QuantitySchema.Quantity)

const dimensionFormatter = Schema.toFormatter(QuantitySchema.Dimension)

/**
 * A vocabulary as the host shows it: its names, printed in the order they are serialised; each name a symbol it reads
 * as the unit serialised with it, and every unit it reads named (a symbol read in two spellings is named once)
 */
export const hostVocabulary = (v: QuantityCodec.Vocabulary<any>): void => {
  const reads = v.units as Record<string, QuantityUnit.Unit>
  const shown = (JSON.parse(JSON.stringify(v)) as { units: Record<string, string> }).units
  const named = Object.keys(shown)
  check(String(v) === `Vocabulary(${named.join(", ")})`, () => `${String(v)} prints otherwise`)
  check(
    named.every((name) => reads[name] !== undefined && QuantityUnit.format(reads[name]) === shown[name]) &&
      Object.values(reads).every((u) => named.some((name) => QuantityUnit.Equivalence(reads[name], u))),
    () => `${String(v)} serialises otherwise`
  )
}

/** The throwing twins: each throws exactly where its Result form fails, and otherwise gives the same value */
export const unsafeTwin = <A>(
  direct: Result.Result<A, unknown>,
  unsafe: () => A,
  same: (x: A, y: A) => boolean,
  what: string
) => {
  let got: A | undefined
  let thrown = false
  try {
    got = unsafe()
  } catch (e) {
    thrown = Quantity.isQuantityError(e)
  }
  check(
    Result.isSuccess(direct) ? got !== undefined && same(got, direct.success) : thrown,
    () => `${what}: the throwing form differs`
  )
}
