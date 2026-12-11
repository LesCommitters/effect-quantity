import type { Quantity } from "@lescommitters/effect-quantity"
import { Dimension, QuantityCodec, QuantityUnit } from "@lescommitters/effect-quantity"
import { describe, expect, it } from "tstyche"

const EUR = QuantityUnit.make(Dimension.make("EUR"))
const seat = QuantityUnit.make(Dimension.make("seat"))

describe("QuantityUnit", () => {
  it("computes the dimension of products and quotients", () => {
    expect(EUR).type.toBe<QuantityUnit.Unit<{ readonly EUR: 1 }>>()
    expect(QuantityUnit.divide(EUR, seat)).type.toBe<QuantityUnit.Unit<{ readonly EUR: 1; readonly seat: -1 }>>()
    expect(QuantityUnit.multiply(EUR, seat)).type.toBe<QuantityUnit.Unit<{ readonly EUR: 1; readonly seat: 1 }>>()
    expect(QuantityUnit.pow(EUR, 2)).type.toBe<QuantityUnit.Unit<{ readonly EUR: 2 }>>()
    expect(QuantityUnit.invert(EUR)).type.toBe<QuantityUnit.Unit<{ readonly EUR: -1 }>>()
    expect(QuantityUnit.one).type.toBe<QuantityUnit.Unit<{}>>()
  })

  it("names a unit's power of ten an exponent", () => {
    expect(EUR.exponent).type.toBe<QuantityUnit.Exponent>()
    expect(QuantityUnit.toExponent(3)).type.toBe<
      Quantity.Outcome<QuantityUnit.Exponent, "out-of-domain" | "out-of-range">
    >()
    expect(QuantityUnit.make(Dimension.make("m"), 3)).type.toBe<QuantityUnit.Unit<{ readonly m: 1 }>>()
  })

  it("is the same type as the deprecated Quantity names", () => {
    expect<QuantityUnit.Unit<{ readonly EUR: 1 }>>().type.toBe<QuantityUnit.Unit<{ readonly EUR: 1 }>>()
    expect<QuantityUnit.Exponent>().type.toBe<QuantityUnit.Exponent>()
    expect(QuantityUnit.make(Dimension.make("EUR"))).type.toBe<QuantityUnit.Unit<{ readonly EUR: 1 }>>()
    expect(QuantityUnit.divide(EUR, seat)).type.toBe<QuantityUnit.Unit<{ readonly EUR: 1; readonly seat: -1 }>>()
    expect(QuantityUnit.pow(EUR, 2)).type.toBe<QuantityUnit.Unit<{ readonly EUR: 2 }>>()
    expect(QuantityUnit.one).type.toBe<QuantityUnit.Unit<{}>>()
    expect(QuantityUnit.toExponent(3)).type.toBe<ReturnType<typeof QuantityUnit.toExponent>>()
    expect(EUR.exponent).type.toBe<QuantityUnit.Exponent>()
    expect(EUR).type.not.toHaveProperty("scale")
  })
})

describe("QuantityCodec", () => {
  const Money = QuantityCodec.vocabulary({ EUR: { "€": 0 } })

  it("holds vocabularies, codecs and notations", () => {
    expect(Money).type.toBeAssignableTo<QuantityCodec.Vocabulary>()
    expect(QuantityCodec.codec(Money, { write: "fraction" })).type.toBeAssignableTo<QuantityCodec.Codec>()
    expect(QuantityCodec.decodeUnsafe("1 €", Money)).type.toBeAssignableTo<Quantity.Quantity>()
    expect(QuantityCodec.make).type.toBe<typeof QuantityCodec.make>()
  })

  it("is the same as the deprecated Quantity names", () => {
    expect(QuantityCodec.vocabulary({ EUR: { "€": 0 } })).type.toBe<typeof Money>()
    expect(QuantityCodec.decodeUnsafe).type.toBe<typeof QuantityCodec.decodeUnsafe>()
    expect(QuantityCodec.encode).type.toBe<typeof QuantityCodec.encode>()
    expect<QuantityCodec.Codec>().type.toBe<QuantityCodec.Codec>()
    expect<QuantityCodec.Vocabulary>().type.toBe<QuantityCodec.Vocabulary>()
    expect<QuantityCodec.Precision>().type.toBe<QuantityCodec.Precision>()
  })
})
