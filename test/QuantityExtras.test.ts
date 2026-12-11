import { describe, it } from "@effect/vitest"
import { assertFalse, assertTrue, strictEqual } from "@effect/vitest/utils"
import { Dimension, Quantity, QuantitySchema, QuantityUnit } from "@lescommitters/effect-quantity"
import { BigDecimal, Result, Schema } from "effect"
import { TestSchema } from "effect/testing"
import * as fc from "fast-check"
import { defined } from "./utils/outcome.ts"

const m = Dimension.make("m")
const units = [-3, -2, 0, 3].map((scale) => QuantityUnit.make(m, scale as 0))
const decimal = fc.tuple(fc.bigInt({ min: -(10n ** 12n), max: 10n ** 12n }), fc.integer({ min: 0, max: 6 }))
  .map(([digits, scale]) => BigDecimal.make(digits, scale))
const length = fc.tuple(decimal, fc.constantFrom(...units)).map(([amount, unit]) => Quantity.make(amount, unit))
const inMetres = (q: Quantity.Quantity) => BigDecimal.multiply(q.amount, BigDecimal.make(1n, -q.unit.exponent))
const percent = QuantityUnit.make(Dimension.dimensionless, -2)

describe("Quantity tolerances", () => {
  it("equalsWithin is |a - b| <= t, exactly, and out-of-domain for a negative t", () => {
    fc.assert(fc.property(length, length, length, (a, b, t) => {
      const expected = BigDecimal.sign(inMetres(t)) < 0 ? "out-of-domain" : BigDecimal.isLessThanOrEqualTo(
        BigDecimal.abs(BigDecimal.subtract(inMetres(a), inMetres(b))),
        inMetres(t)
      )
      strictEqual<unknown>(Quantity.equalsWithin(a, b, t), expected)
      strictEqual<unknown>(Quantity.equalsWithin(b, t)(a), expected)
    }))
  })

  it("equalsWithinRelative is Knuth's: |a - b| <= r max(|a|, |b|), or r min with `essentially`", () => {
    fc.assert(fc.property(length, length, decimal, (a, b, r) => {
      const x = BigDecimal.abs(inMetres(a))
      const y = BigDecimal.abs(inMetres(b))
      const difference = BigDecimal.abs(BigDecimal.subtract(inMetres(a), inMetres(b)))
      const rate = BigDecimal.multiply(r, BigDecimal.make(1n, 2))
      const within = (reference: BigDecimal.BigDecimal) =>
        BigDecimal.sign(r) < 0
          ? "out-of-domain"
          : BigDecimal.isLessThanOrEqualTo(difference, BigDecimal.multiply(rate, reference))
      const rated = Quantity.make(r, percent)
      strictEqual<unknown>(Quantity.equalsWithinRelative(a, b, rated), within(BigDecimal.max(x, y)))
      strictEqual<unknown>(Quantity.equalsWithinRelative(b, rated)(a), within(BigDecimal.max(x, y)))
      strictEqual<unknown>(Quantity.equalsWithinRelative(a, b, rated, "approximately"), within(BigDecimal.max(x, y)))
      strictEqual<unknown>(Quantity.equalsWithinRelative(a, b, rated, "essentially"), within(BigDecimal.min(x, y)))
      strictEqual<unknown>(Quantity.equalsWithinRelative(b, rated, "essentially")(a), within(BigDecimal.min(x, y)))
    }))
  })
})

describe("Quantity schema extras", () => {
  const EUR = QuantityUnit.make(Dimension.make("EUR"))
  const euros = (amount: string) => Quantity.make(BigDecimal.fromStringUnsafe(amount), EUR)
  const valid = (schema: Schema.Codec<Quantity.Quantity, Quantity.Quantity>, value: Quantity.Quantity) =>
    Result.isSuccess(Schema.decodeUnknownResult(schema)(value))

  it("checks bounds and signs", () => {
    const Price = QuantitySchema.Quantity.check(
      QuantitySchema.isPositiveQuantity(),
      QuantitySchema.isLessThanOrEqualToQuantity(euros("100"))
    )
    assertTrue(valid(Price, euros("12.5")))
    assertFalse(valid(Price, euros("0")))
    assertFalse(valid(Price, euros("100.01")))
    assertTrue(valid(QuantitySchema.Quantity.check(QuantitySchema.isNonNegativeQuantity()), euros("0")))
    const Range = QuantitySchema.Quantity.check(
      QuantitySchema.isBetweenQuantity({ minimum: euros("1"), maximum: euros("2") })
    )
    assertTrue(valid(Range, euros("1.5")))
    assertFalse(valid(Range, euros("2.5")))
  })

  it("reads and writes an amount whose unit the schema fixes", () => {
    const kEUR = QuantityUnit.make(Dimension.make("EUR"), 3)
    const Price = QuantitySchema.QuantityFromAmount(EUR)
    const read = Schema.decodeUnknownSync(Price)("12.50")
    assertTrue(Quantity.equals(read, euros("12.5")))
    strictEqual(Schema.encodeSync(Price)(Quantity.make(BigDecimal.fromStringUnsafe("1.5"), kEUR)), "1500")
    assertFalse(Result.isSuccess(Schema.decodeUnknownResult(Price)("12,50")))
  })

  it("generates values for every schema, within the bounds of its checks", async () => {
    const m = QuantityUnit.make(Dimension.make("m"))
    const ft = defined(QuantityUnit.define(Quantity.make(BigDecimal.fromStringUnsafe("0.3048"), m)))
    const metres = (amount: string) => Quantity.make(BigDecimal.fromStringUnsafe(amount), m)
    await new TestSchema.Asserts(QuantitySchema.QuantityFromAmount(EUR)).arbitrary().verifyGeneration()
    await new TestSchema.Asserts(QuantitySchema.QuantityFromAmount(EUR).check(QuantitySchema.isPositiveQuantity()))
      .arbitrary()
      .verifyGeneration()
    await new TestSchema.Asserts(QuantitySchema.Quantity.check(QuantitySchema.isPositiveQuantity())).arbitrary()
      .verifyGeneration()
    // bounds in two units, one of them inexact in the other: generated in feet, rounded inwards
    await new TestSchema.Asserts(
      QuantitySchema.Quantity.check(
        QuantitySchema.isBetweenQuantity({
          minimum: Quantity.make(BigDecimal.fromBigInt(1n), ft),
          maximum: metres("1")
        })
      )
    ).arbitrary().verifyGeneration()
    await new TestSchema.Asserts(
      QuantitySchema.Quantity.check(
        QuantitySchema.isGreaterThanQuantity(metres("5")),
        QuantitySchema.isLessThanQuantity(metres("5.001"))
      )
    ).arbitrary().verifyGeneration()
  })
})
