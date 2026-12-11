import { Dimension, Quantity, QuantityPoint, QuantitySI, QuantityUnit } from "@lescommitters/effect-quantity"
import { BigDecimal, pipe } from "effect"
import { describe, expect, it } from "tstyche"

const amount = BigDecimal.fromBigInt(20n)
const K = QuantitySI.units.K
const m = QuantityUnit.make(Dimension.make("m"))
const kelvins = Quantity.make(amount, K)
const metres = Quantity.make(amount, m)
const warm = QuantityPoint.makeUnsafe(amount, QuantitySI.celsius)
const cold = QuantityPoint.makeUnsafe(amount, QuantitySI.fahrenheit)
const height = QuantityPoint.makeScale(m, Quantity.make(BigDecimal.fromBigInt(0n), m), "m above sea")
const high = QuantityPoint.makeUnsafe(amount, height)

describe("QuantityPoint", () => {
  it("compares points of one dimension, data first or last", () => {
    expect(QuantityPoint.min(warm, cold)).type.toBe<QuantityPoint.Point<{ readonly K: 1 }>>()
    expect(pipe(warm, QuantityPoint.max(cold))).type.toBe<QuantityPoint.Point<{ readonly K: 1 }>>()
    expect(QuantityPoint.equals(warm, cold)).type.toBe<boolean>()
    expect(pipe(warm, QuantityPoint.isLessThanOrEqualTo(cold))).type.toBe<boolean>()
    expect(QuantityPoint.isGreaterThanOrEqualTo).type.not.toBeCallableWith(warm, high)
    expect(QuantityPoint.min).type.not.toBeCallableWith(warm, high)
    expect(QuantityPoint.equals(high)).type.not.toBeCallableWith(warm)
    expect(QuantityPoint.between(warm, { minimum: cold, maximum: warm })).type.toBe<boolean>()
    expect(pipe(warm, QuantityPoint.clamp({ minimum: cold, maximum: warm }))).type.toBe<
      Quantity.Outcome<QuantityPoint.Point<{ readonly K: 1 }>, "out-of-domain">
    >()
    expect(QuantityPoint.clamp).type.not.toBeCallableWith(high, { minimum: cold, maximum: warm })
  })

  it("keeps the dimension of its scale", () => {
    expect(warm).type.toBe<QuantityPoint.Point<{ readonly K: 1 }>>()
    expect(QuantityPoint.make(amount, QuantitySI.celsius)).type.toBe<
      Quantity.Outcome<QuantityPoint.Point<{ readonly K: 1 }>, "out-of-domain">
    >()
    expect(QuantityPoint.absolute(warm)).type.toBe<Quantity.Quantity<{ readonly K: 1 }>>()
  })

  it("subtracts points to a quantity, and translates a point by a quantity", () => {
    expect(QuantityPoint.difference(warm, cold)).type.toBe<Quantity.Quantity<{ readonly K: 1 }>>()
    expect(pipe(warm, QuantityPoint.difference(cold))).type.toBe<Quantity.Quantity<{ readonly K: 1 }>>()
    expect(QuantityPoint.translate(warm, kelvins)).type.toBe<
      Quantity.Outcome<QuantityPoint.Point<{ readonly K: 1 }>, "out-of-domain">
    >()
    expect(pipe(warm, QuantityPoint.translate(kelvins))).type.toBe<
      Quantity.Outcome<QuantityPoint.Point<{ readonly K: 1 }>, "out-of-domain">
    >()
    expect(QuantityPoint.convert(warm, QuantitySI.kelvin)).type.toBe<
      Quantity.Outcome<QuantityPoint.Point<{ readonly K: 1 }>, "non-terminating" | "out-of-domain">
    >()
    expect(QuantityPoint.isLessThan(warm, cold)).type.toBe<boolean>()
  })

  it("rejects a point where a quantity goes, and a quantity where a point goes", () => {
    expect(QuantityPoint.translate).type.not.toBeCallableWith(warm, cold)
    expect(QuantityPoint.translate).type.not.toBeCallableWith(cold)
    expect(QuantityPoint.translate).type.not.toBeCallableWith(kelvins, kelvins)
    expect(QuantityPoint.difference).type.not.toBeCallableWith(warm, kelvins)
    expect(QuantityPoint.difference).type.not.toBeCallableWith(kelvins)
    expect(QuantityPoint.difference).type.not.toBeCallableWith(kelvins, warm)
    expect(QuantityPoint.translate(kelvins)).type.not.toBeCallableWith(kelvins)
    expect(QuantityPoint.difference(warm)).type.not.toBeCallableWith(kelvins)
    expect(QuantityPoint.absolute).type.not.toBeCallableWith(kelvins)
    expect(QuantityPoint.convert).type.not.toBeCallableWith(warm, K)
    expect(QuantityPoint.convert).type.not.toBeCallableWith(kelvins, QuantitySI.kelvin)
    expect(QuantityPoint.isLessThan).type.not.toBeCallableWith(warm, kelvins)
    expect(QuantityPoint.make).type.not.toBeCallableWith(amount, K)
    expect(QuantityPoint.make).type.not.toBeCallableWith(20, QuantitySI.celsius)
    expect(Quantity.sum).type.not.toBeCallableWith(kelvins, warm)
    expect(Quantity.sum).type.not.toBeCallableWith(warm, kelvins)
    expect(Quantity.sum).type.not.toBeCallableWith(warm)
    expect(Quantity.subtract).type.not.toBeCallableWith(warm, cold)
    expect(Quantity.convert).type.not.toBeCallableWith(warm, K)
  })

  it("rejects points and quantities of another dimension", () => {
    expect(QuantityPoint.difference).type.not.toBeCallableWith(warm, high)
    expect(QuantityPoint.difference(high)).type.not.toBeCallableWith(warm)
    expect(QuantityPoint.translate).type.not.toBeCallableWith(warm, metres)
    expect(QuantityPoint.translate(metres)).type.not.toBeCallableWith(warm)
    expect(QuantityPoint.convert).type.not.toBeCallableWith(warm, height)
    expect(QuantityPoint.convert(height)).type.not.toBeCallableWith(warm)
    expect(QuantityPoint.convertRounded).type.not.toBeCallableWith(warm, height, { mode: "floor", scale: 0 })
    expect(QuantityPoint.isLessThan).type.not.toBeCallableWith(warm, high)
    expect(QuantityPoint.isGreaterThan).type.not.toBeCallableWith(high, warm)
  })
})
