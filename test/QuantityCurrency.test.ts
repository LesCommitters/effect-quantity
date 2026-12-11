/**
 * An example: money as quantities. Currencies are dimensions of a
 * vocabulary, exchange rates are quantities of a quotient dimension, and
 * each market's way of writing amounts is a codec. Nothing here is specific
 * to money in `Quantity`: the same enablers serve any domain.
 */
import { describe, it } from "@effect/vitest"
import { assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils"
import { type Dimension, Quantity, QuantityCodec, QuantityUnit } from "@lescommitters/effect-quantity"
import { BigDecimal, pipe, Result } from "effect"
import { defined } from "./utils/outcome.ts"

// Currencies: ISO codes are the dimensions; symbols and their aliases read the same unit
const Money = QuantityCodec.vocabulary({
  EUR: { "€": 0, "k€": 3 },
  USD: { "$": 0, "US$": 0 },
  JPY: { "¥": 0, "円": 0 }
})
const { "€": eur, "$": usd, "¥": jpy } = Money.units

// Each market writes as it writes; precision is per currency, as minor units are, other dimensions exactly
const minorUnits = {
  EUR: { scale: 2, mode: "half-even" },
  USD: { scale: 2, mode: "half-even" },
  JPY: { scale: 0, mode: "half-even" },
  "*": "fraction"
} as const
const france = QuantityCodec.codec(Money, { ...QuantityCodec.notations.fr, write: minorUnits })
const us = QuantityCodec.codec(Money, { group: ",", space: "", position: "before", write: minorUnits })
const japan = QuantityCodec.codec(Money, { group: ",", space: "", position: "before", write: minorUnits })
// What people type, read strictly: no exponents, no stray signs
const typed = QuantityCodec.decoder(Money, { ...QuantityCodec.notations.fr, read: QuantityCodec.readings.strict })

const amount = <D extends Dimension.Exponents>(text: string, unit: QuantityUnit.Unit<D>) =>
  Quantity.make(BigDecimal.fromStringUnsafe(text), unit)
const written = (q: Quantity.Quantity, encoder: QuantityCodec.Encoder) =>
  Result.getOrThrow(QuantityCodec.encode(q, encoder))

describe("money, as an example of Quantity", () => {
  it("writes each currency with its minor units, in each market's notation", () => {
    strictEqual(written(amount("1234.5", eur), france), "1 234,50 €")
    strictEqual(written(amount("-1234.5", usd), us), "-$1,234.50")
    strictEqual(written(amount("1234.5", jpy), japan), "¥1,234")
  })

  it("reads aliases as the same unit, and writes the first symbol", () => {
    const read = QuantityCodec.decodeUnsafe("US$12.5", us)
    assertTrue(Quantity.equals(read, amount("12.5", usd)))
    strictEqual(written(read, us), "$12.50")
    assertTrue(Quantity.equals(QuantityCodec.decodeUnsafe("¥500", japan), QuantityCodec.decodeUnsafe("円500", japan)))
  })

  it("reads what people type strictly", () => {
    assertTrue(Result.isSuccess(QuantityCodec.decode("1 234,50 €", typed)))
    assertTrue(Result.isFailure(QuantityCodec.decode("1,2345e3 €", typed)))
  })

  it("never adds two currencies: that does not compile", () => {
    const total = Quantity.sum(amount("10", eur), amount("2.5", eur))
    strictEqual(written(total, france), "12,50 €")
    // @ts-expect-error euros and dollars are different dimensions
    void (() => Quantity.sum(amount("10", eur), amount("1", usd)))
  })

  it("converts with an exchange rate, a quantity of USD per EUR", () => {
    const rate = Quantity.make(BigDecimal.fromStringUnsafe("1.0825"), QuantityUnit.divide(usd, eur))
    const price = amount("199.99", eur)
    // EUR × USD/EUR is USD, by the types and at runtime
    const inDollars: Quantity.Quantity<{ readonly USD: 1 }> = Quantity.multiply(price, rate)
    strictEqual(written(inDollars, us), "$216.49")
    // rounding to the cent explicitly, rather than when writing
    const cents = amount("0.01", usd)
    const rounded = defined(Quantity.round(inDollars, { quantum: cents, mode: "half-even" }))
    strictEqual(BigDecimal.format(rounded.amount), "216.49")
  })

  it("splits a bill to the cent, losing nothing", () => {
    const bill = amount("100", eur)
    const shares = defined(Quantity.allocate(bill, { ratios: [1, 1, 1], quantum: amount("0.01", eur) }))
    deepStrictEqual(shares.map((share) => written(share, france)), ["33,34 €", "33,33 €", "33,33 €"])
    assertTrue(Quantity.equals(Quantity.makeReducerSum(eur).combineAll(shares), bill))
  })

  it("reads an amount whose currency is known only at runtime, then refines it", () => {
    const read = QuantityCodec.decodeUnsafe("12,50 €", france)
    const euros = pipe(read, Quantity.refine(eur.dimension))
    assertTrue(Result.isSuccess(euros))
    assertTrue(Result.isFailure(pipe(read, Quantity.refine(usd.dimension))))
  })
})
