import { describe, it } from "@effect/vitest"
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils"
import { Dimension, Quantity, QuantitySchema } from "@lescommitters/effect-quantity"
import { BigDecimal, Schema, SchemaRepresentation } from "effect"
import { TestSchema } from "effect/testing"

describe("QuantitySchema", () => {
  it("Dimension", async () => {
    const asserts = new TestSchema.Asserts(QuantitySchema.Dimension)
    asserts.arbitrary().verifyGeneration()
    await asserts.decoding().fail("m", "Expected Dimension")

    const json = new TestSchema.Asserts(Schema.toCodecJson(QuantitySchema.Dimension))
    await json.decoding().succeed("EUR·seat^-1", Dimension.parseUnsafe("EUR·seat^-1"))
    await json.encoding().succeed(Dimension.fromExponents({ s: -2, m: 1 }), "m·s^-2")
  })

  it("DimensionFromString", async () => {
    const asserts = new TestSchema.Asserts(QuantitySchema.DimensionFromString)
    await asserts.verifyRoundTrip()
    await asserts.decoding().succeed("m·m", Dimension.parseUnsafe("m^2"))
    await asserts.decoding().fail("m · s", `Invalid Dimension "m · s": invalid base dimension name "m "`)
    await asserts.encoding().succeed(Dimension.dimensionless, "1")
  })

  it("Quantity", async () => {
    const asserts = new TestSchema.Asserts(QuantitySchema.Quantity)
    asserts.arbitrary().verifyGeneration()
    await asserts.decoding().fail("1 m", "Expected Quantity")

    const EUR = Dimension.make("EUR")
    const price = () => Quantity.make(BigDecimal.fromStringUnsafe("1.5"), Quantity.makeUnit(EUR, 3))
    const json = new TestSchema.Asserts(Schema.toCodecJson(QuantitySchema.Quantity))
    await json.decoding().succeed({ amount: "1.5", dimension: "EUR", scale: 3 }, price())
    await json.encoding().succeed(price(), { amount: "1.5", dimension: "EUR", scale: 3 })

    const euros = new TestSchema.Asserts(QuantitySchema.Quantity.pipe(Schema.refine(Quantity.hasDimension(EUR))))
    await euros.decoding().succeed(price())
    await euros.decoding().fail(
      Quantity.make(BigDecimal.fromBigInt(1n), Quantity.makeUnit(Dimension.make("m"))),
      "Expected <filter>"
    )
  })

  it("QuantityFromString", async () => {
    // the arbitrary draws the base dimensions A, kg, m, s, and EUR
    const vocabulary = Quantity.vocabulary({ A: {}, kg: {}, m: {}, s: {}, EUR: { "k€": 3 }, seat: {} })
    const asserts = new TestSchema.Asserts(QuantitySchema.QuantityFromString(vocabulary))
    await asserts.verifyRoundTrip()
    await asserts.decoding().succeed(
      "1.5 k€/seat",
      Quantity.make(BigDecimal.fromStringUnsafe("1.5"), Quantity.parseUnitUnsafe("k€/seat", vocabulary))
    )
    await asserts.decoding().fail("1.5 k$", `Invalid Quantity "1.5 k$": unknown unit "k$"`)
    await asserts.encoding().succeed(Quantity.decodeUnsafe("2 k€", vocabulary), "2 k€")
    await asserts.encoding().fail(
      Quantity.make(BigDecimal.fromBigInt(1n), Quantity.makeUnit(Dimension.make("l"))),
      "the vocabulary cannot write the unit l"
    )
  })

  it("revives Dimension and Quantity from their representation, with this module's revivers", () => {
    for (const schema of [QuantitySchema.Dimension, QuantitySchema.Quantity] as const) {
      const document = SchemaRepresentation.toRepresentation(schema.ast)
      const revived = SchemaRepresentation.fromRepresentation(document, { revivers: QuantitySchema.revivers })
      const value = schema === QuantitySchema.Dimension
        ? Dimension.parseUnsafe("EUR·seat^-1")
        : Quantity.make(BigDecimal.fromStringUnsafe("1.5"), Quantity.makeUnit(Dimension.make("EUR"), 3))
      assertTrue(Schema.is(revived)(value))
      deepStrictEqual(
        // revived from a document: typed Top, a codec with no services here
        Schema.encodeUnknownSync(Schema.toCodecJson(revived as Schema.Codec<unknown>))(value),
        Schema.encodeUnknownSync(Schema.toCodecJson(schema))(value)
      )
    }
  })
})
