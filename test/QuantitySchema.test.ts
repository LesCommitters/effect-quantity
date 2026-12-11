import { describe, it } from "@effect/vitest"
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils"
import {
  Dimension,
  Quantity,
  QuantityCodec,
  QuantitySchema,
  QuantitySI,
  QuantityUnit
} from "@lescommitters/effect-quantity"
import { Arbitrary, BigDecimal, Effect, Result, Schema, SchemaRepresentation } from "effect"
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
    const price = () => Quantity.make(BigDecimal.fromStringUnsafe("1.5"), QuantityUnit.make(EUR, 3))
    const json = new TestSchema.Asserts(Schema.toCodecJson(QuantitySchema.Quantity))
    await json.decoding().succeed({ amount: "1.5", dimension: "EUR", scale: 3 }, price())
    await json.encoding().succeed(price(), { amount: "1.5", dimension: "EUR", scale: 3 })

    const euros = new TestSchema.Asserts(QuantitySchema.Quantity.pipe(Schema.refine(Quantity.hasDimension(EUR))))
    await euros.decoding().succeed(price())
    await euros.decoding().fail(
      Quantity.make(BigDecimal.fromBigInt(1n), QuantityUnit.make(Dimension.make("m"))),
      "Expected <filter>"
    )
  })

  it("QuantityOf", async () => {
    const EUR = Dimension.make("EUR")
    const price = Quantity.make(BigDecimal.fromStringUnsafe("1.5"), QuantityUnit.make(EUR, 3))
    const metres = Quantity.make(BigDecimal.fromBigInt(1n), QuantityUnit.make(Dimension.make("m")))
    const euros = new TestSchema.Asserts(QuantitySchema.QuantityOf(EUR))
    await euros.decoding().succeed(price)
    await euros.decoding().fail(metres, "Expected a Quantity of EUR, got a Quantity of m")
    await euros.decoding().fail("1 m", "Expected Quantity")
    // through JSON: the dimension is checked after the quantity is read
    const json = new TestSchema.Asserts(Schema.toCodecJson(QuantitySchema.QuantityOf(EUR)))
    await json.decoding().succeed({ amount: "1.5", dimension: "EUR", scale: 3 }, price)
    await json.decoding().fail(
      { amount: "1", dimension: "m", scale: 0 },
      "Expected a Quantity of EUR, got a Quantity of m"
    )
    await json.encoding().succeed(price, { amount: "1.5", dimension: "EUR", scale: 3 })
  })

  it("QuantityFromString", async () => {
    // the arbitrary draws the base dimensions A, kg, m, s, and EUR
    const vocabulary = QuantityCodec.vocabulary({ A: {}, kg: {}, m: {}, s: {}, EUR: { "k€": 3 }, seat: {} })
    const asserts = new TestSchema.Asserts(
      QuantitySchema.QuantityFromString(QuantityCodec.codec(vocabulary, { write: "fraction" }))
    )
    await asserts.verifyRoundTrip()
    await asserts.decoding().succeed(
      "1.5 k€/seat",
      Quantity.make(BigDecimal.fromStringUnsafe("1.5"), QuantityUnit.parseUnsafe("k€/seat", vocabulary))
    )
    await asserts.decoding().fail("1.5 k$", `Invalid Quantity "1.5 k$": unknown unit "k$"`)
    await asserts.encoding().succeed(QuantityCodec.decodeUnsafe("2 k€", vocabulary), "2000 EUR")
    await asserts.encoding().fail(
      Quantity.make(BigDecimal.fromBigInt(1n), QuantityUnit.make(Dimension.make("l"))),
      "the vocabulary cannot write the unit l"
    )
  })

  it("revives Dimension and Quantity from their representation, with this module's revivers", () => {
    for (const schema of [QuantitySchema.Dimension, QuantitySchema.Quantity] as const) {
      const document = SchemaRepresentation.toRepresentation(schema.ast)
      const revived = SchemaRepresentation.fromRepresentation(document, { revivers: QuantitySchema.revivers })
      const value = schema === QuantitySchema.Dimension
        ? Dimension.parseUnsafe("EUR·seat^-1")
        : Quantity.make(BigDecimal.fromStringUnsafe("1.5"), QuantityUnit.make(Dimension.make("EUR"), 3))
      assertTrue(Schema.is(revived)(value))
      deepStrictEqual(
        // revived from a document: typed Top, a codec with no services here
        Schema.encodeUnknownSync(Schema.toCodecJson(revived as Schema.Codec<unknown>))(value),
        Schema.encodeUnknownSync(Schema.toCodecJson(schema))(value)
      )
    }
  })
  it("revives a schema bounded by quantities, its bounds exact", () => {
    const metres = (s: string) => Quantity.make(BigDecimal.fromStringUnsafe(s), QuantityUnit.make(Dimension.make("m")))
    for (
      const [check, inside, outside] of [
        [QuantitySchema.isGreaterThanQuantity(metres("1.5")), "1.6", "1.5"],
        [QuantitySchema.isGreaterThanOrEqualToQuantity(metres("1.5")), "1.5", "1.4"],
        [QuantitySchema.isLessThanQuantity(metres("-2")), "-2.1", "-2"],
        [QuantitySchema.isLessThanOrEqualToQuantity(metres("-2")), "-2", "-1.9"],
        [
          QuantitySchema.isBetweenQuantity({ minimum: metres("1"), maximum: metres("2"), exclusiveMaximum: true }),
          "1",
          "2"
        ]
      ] as const
    ) {
      for (
        const schema of [
          QuantitySchema.Quantity.check(check),
          QuantitySchema.Quantity.check(check).annotate({ title: "t" })
        ]
      ) {
        const document = SchemaRepresentation.toRepresentation(schema.ast)
        const revived = SchemaRepresentation.fromRepresentation(document, { revivers: QuantitySchema.revivers }) as any
        assertTrue(Schema.is(revived)(metres(inside)))
        assertTrue(!Schema.is(revived)(metres(outside)))
      }
    }
    // a bound past what the JSON form holds: the check works, its persisted form is refused when revived
    const huge = Quantity.make(BigDecimal.fromStringUnsafe("1e2000"), QuantityUnit.make(Dimension.make("m")))
    const schema = QuantitySchema.Quantity.check(QuantitySchema.isLessThanQuantity(huge))
    assertTrue(Schema.is(schema)(metres("1")))
    const document = SchemaRepresentation.toRepresentation(schema.ast)
    assertTrue(
      Result.isFailure(
        Result.try(() => SchemaRepresentation.fromRepresentation(document, { revivers: QuantitySchema.revivers }))
      )
    )
  })
  it("generates dimensions written and read back, and quantities the plain codec writes", () => {
    const sample = <A>(schema: Schema.Top, count: number): ReadonlyArray<A> =>
      Effect.runSync(Arbitrary.sampleEffect(Arbitrary.schema(schema as any), { count, seed: 7 })) as any
    for (const d of sample<Dimension.Dimension>(QuantitySchema.Dimension, 100)) {
      const back = Dimension.parse(Dimension.format(d))
      assertTrue(Result.isSuccess(back) && Dimension.equals(back.success, d))
    }
    // factors every amount of which has a finite decimal in the base unit: the plain codec writes them, exactly
    // (the names it draws: A, kg, m, s, EUR)
    const plain = Result.getOrThrow(
      QuantityCodec.make(
        Result.getOrThrow(QuantityCodec.merge(QuantitySI.vocabulary, QuantityCodec.vocabulary({ EUR: {} }))),
        {
          write: "fraction"
        }
      )
    ) as any
    for (const q of sample<Quantity.Quantity>(QuantitySchema.Quantity, 200)) {
      assertTrue(Result.isSuccess(QuantityCodec.encode(q as any, plain)))
    }
  })
})
