import { describe, it } from "@effect/vitest"
import { assertTrue, strictEqual, throws } from "@effect/vitest/utils"
import { Dimension, Quantity, QuantityCodec, QuantityUnit } from "@lescommitters/effect-quantity"
import { BigDecimal, Order, Result } from "effect"
import { defined } from "./utils/outcome.ts"

const V = QuantityCodec.vocabulary({ EUR: { "€": 0, "k€": 3 }, m: {} })
const q = (s: string) => QuantityCodec.decodeUnsafe(s, V)
// Quantities in euros, typed: operations on one dimension take only known ones
const eur = (s: string) => Result.getOrThrow(Quantity.refine(q(s), Dimension.make("EUR")))
const isQuantityError = (error: unknown): undefined => {
  assertTrue(Quantity.isQuantityError(error), String(error))
}
const failsWith = (input: string, text: string) => {
  const result = QuantityCodec.decode(input, V)
  assertTrue(Result.isFailure(result), input)
  assertTrue(result.failure.message.includes(text), result.failure.message)
}

describe("Quantity corner cases", () => {
  it("divides with remainder at any signs, by the convention asked: floored unless said", () => {
    const show = (x: string, y: string, convention?: Quantity.Convention) => {
      const [n, r] = defined(Quantity.divideAndRemainder(eur(x), eur(y), { convention }))
      return `${n} r ${Quantity.format(r)}`
    }
    const rows: Array<[string, string, string, string, string]> = [
      // dividend, divisor, truncated, floored, euclidean
      ["7 €", "2 €", "3 r 1 EUR", "3 r 1 EUR", "3 r 1 EUR"],
      ["-7 €", "2 €", "-3 r -1 EUR", "-4 r 1 EUR", "-4 r 1 EUR"],
      ["7 €", "-2 €", "-3 r 1 EUR", "-4 r -1 EUR", "-3 r 1 EUR"],
      ["-7 €", "-2 €", "3 r -1 EUR", "3 r -1 EUR", "4 r 1 EUR"]
    ]
    for (const [x, y, truncated, floored, euclidean] of rows) {
      strictEqual(show(x, y, "truncated"), truncated)
      strictEqual(show(x, y, "floored"), floored)
      strictEqual(show(x, y, "euclidean"), euclidean)
      strictEqual(show(x, y), floored)
      strictEqual(Quantity.format(defined(Quantity.remainder(eur(x), eur(y)))), floored.split(" r ")[1])
      strictEqual(
        Quantity.format(defined(Quantity.remainder(eur(y), { convention: "euclidean" })(eur(x)))),
        euclidean.split(" r ")[1]
      )
    }
    strictEqual(show("-7.5 €", "2 k€", "truncated"), "0 r -7.5 EUR")
    strictEqual(show("-7.5 €", "2 k€"), "-1 r 1992.5 EUR")
    throws(
      () => Quantity.remainder(eur("1 €"), eur("1 €"), { convention: "banker" as Quantity.Convention }),
      isQuantityError
    )
  })

  it("never reads a prototype property as a choice or a unit", () => {
    const W = QuantityCodec.vocabulary({ EUR: { "k€": 3 }, constructor: {}, toString: {} })
    const p = QuantityCodec.codec(W, { write: "fraction", unit: { EUR: "k€" } })
    strictEqual(
      Result.getOrThrow(QuantityCodec.encode(QuantityCodec.decodeUnsafe("2 constructor", W), p)),
      "2 constructor"
    )
    assertTrue(Result.isFailure(QuantityCodec.decode("1 hasOwnProperty", V)))
  })

  it("refuses an unknown rounding mode everywhere", () => {
    const mode = "banker" as BigDecimal.RoundingMode
    // an unknown mode is not typed: a defect
    throws(() => Quantity.round(eur("5 €"), { quantum: eur("1 €"), mode }), isQuantityError)
    throws(() => Quantity.divideRounded(eur("5 €"), eur("3 €"), { scale: 2, mode }), isQuantityError)
    throws(() => Quantity.ratioRounded(eur("5 €"), eur("3 €"), { scale: 2, mode }), isQuantityError)
    throws(
      () => Quantity.prorate(eur("5 €"), { part: 1, whole: 3, quantum: eur("1 €"), mode }),
      isQuantityError
    )
  })

  it("refuses a range whose minimum exceeds its maximum, as empty: nothing is in it, no point answers", () => {
    const range = { minimum: eur("10 €"), maximum: eur("1 €") }
    for (const x of ["0 €", "5 €", "20 €"]) {
      strictEqual<unknown>(Quantity.clamp(eur(x), range), "out-of-domain")
      strictEqual(Quantity.between(eur(x), range), false)
    }
    // Order.isBetween agrees on the amounts: the empty range holds nothing (quantity-spec I6)
    strictEqual(Order.isBetween(Order.Number)(5, { minimum: 10, maximum: 1 }), false)
  })

  it("bounds the exponents it reads, failing instead of throwing", () => {
    failsWith("1e99999999999999999999 €", "exponent")
    failsWith("1e999999999 €", "exponent")
    failsWith("1e-999999999 €", "exponent")
    failsWith("1×10^999999999 €", "exponent")
    assertTrue(Result.isSuccess(QuantityCodec.decode("1e10000 €", V)))
    assertTrue(Result.isSuccess(QuantityCodec.decode("1e-10000 €", V)))
  })

  it("says what is wrong after an amount", () => {
    failsWith("5. €", "read: { trailingPoint: true }")
    failsWith("200 000 €", "digit groups need a codec")
  })

  // A zero has no magnitude: however far its exponent, it is zero, and no operation on it fails for that exponent
  it("rounds a zero written with any number of decimals", () => {
    const far = Quantity.make(BigDecimal.make(0n, 2_000_000), QuantityUnit.make(Dimension.make("m")))
    const thirds = QuantityUnit.divide(
      QuantityUnit.make(Dimension.make("m")),
      defined(QuantityUnit.define(Quantity.make(BigDecimal.fromBigInt(3n), QuantityUnit.one)))
    )
    const r = defined(Quantity.convertRounded(far as any, thirds as any, { scale: 2, mode: "half-even" }))
    strictEqual((r as Quantity.Quantity).amount.value, 0n)
    const d = defined(Quantity.divideRounded(far, q("3 €"), { scale: 2, mode: "half-even" }))
    strictEqual(d.amount.value, 0n)
  })

  it("holds a zero whose exponent passes the bound as zero", () => {
    const m = QuantityUnit.make(Dimension.make("m"))
    const zero = Quantity.make(BigDecimal.make(0n, -(2 ** 51)), m)
    const milli = QuantityUnit.make(Dimension.make("m"), -3)
    // in millimetres its exponent would be 2^51 + 3: still zero
    const r = defined(Quantity.convert(zero, milli))
    strictEqual(r.amount.value, 0n)
    strictEqual(Quantity.sign(Quantity.multiply(zero, Quantity.make(BigDecimal.fromBigInt(3n), milli))), 0)
  })

  it("returns out-of-range for a power past the exponent bound", () => {
    strictEqual<unknown>(Quantity.pow(q("1 k€"), 562949953421312), "out-of-range")
    // trailing zeros of the amount: its exponent past the bound
    strictEqual<unknown>(Quantity.pow(q("1000 €"), 562949953421312), "out-of-range")
    strictEqual<unknown>(Quantity.pow(q("1000 €"), -562949953421312), "out-of-range")
  })
})
