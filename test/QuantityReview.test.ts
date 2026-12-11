import { describe, it } from "@effect/vitest"
import { assertTrue, strictEqual } from "@effect/vitest/utils"
import {
  Dimension,
  Quantity,
  QuantityCodec,
  QuantityCompiler,
  QuantitySchema,
  QuantitySI,
  QuantityUnit
} from "@lescommitters/effect-quantity"
import { BigDecimal, Result, Schema } from "effect"

const written = (r: Result.Result<string, Quantity.QuantityError>) =>
  Result.match(r, { onSuccess: (s) => s, onFailure: (e) => `failure: ${e.message}` })

describe("Quantity review findings", () => {
  it("compound reading keeps the forms read without it", () => {
    const Money = QuantityCodec.vocabulary({ EUR: { "€": 0 } })
    const codec = Result.getOrThrow(
      QuantityCodec.make(Money, { write: "fraction", read: { compound: true, unitBefore: true } })
    )
    for (const text of ["€ 12.50", "-€ 12.50", "1.5 × 10^3 €"]) {
      assertTrue(Result.isSuccess(QuantityCodec.decode(text, codec)), text)
    }
  })

  it("a compiled writer writes the symbol chosen, as the interpreted one does", () => {
    const Money = QuantityCodec.vocabulary({ USD: { "$": 0, "US$": 0 } })
    const make = () => Result.getOrThrow(QuantityCodec.make(Money, { write: "fraction", unit: { USD: "US$" } }))
    const interpreted = make()
    const compiled = make()
    QuantityCompiler.compile(compiled)
    const q = Quantity.make(BigDecimal.fromStringUnsafe("12.5"), Money.units["$"])
    strictEqual(written(QuantityCodec.encode(q, compiled)), written(QuantityCodec.encode(q, interpreted)))
  })

  it("a compiled writer keeps the integer digits with a negative minimum precision", () => {
    const Money = QuantityCodec.vocabulary({ EUR: { "€": 0 } })
    const options = { group: ",", write: { scale: 2, mode: "half-even", minimum: -2 } } as const
    const interpreted = QuantityCodec.make(Money, options)
    const compiled = QuantityCodec.make(Money, options)
    if (Result.isFailure(interpreted) || Result.isFailure(compiled)) return // refused: nothing to compile
    QuantityCompiler.compile(compiled.success)
    const q = Quantity.make(BigDecimal.fromBigInt(1000n), Money.units["€"])
    strictEqual(
      written(QuantityCodec.encode(q, compiled.success)),
      written(QuantityCodec.encode(q, interpreted.success))
    )
  })

  it("a paired codec writes only what its decoder reads back", () => {
    const Wide = QuantityCodec.vocabulary({ EUR: { "€": 0, "k€": 3 } })
    const Narrow = QuantityCodec.vocabulary({ EUR: { "€": 0 } })
    const q = Quantity.make(BigDecimal.fromBigInt(5n), Wide.units["€"])
    // preferring a symbol the decoder lacks
    const prefers = QuantityCodec.codec(Wide, { write: "fraction", unit: { EUR: "k€" } })
    const pair = QuantityCodec.codec(prefers, Narrow)
    const text = QuantityCodec.encode(q, pair)
    assertTrue(Result.isFailure(text) || Result.isSuccess(QuantityCodec.decode(text.success, pair)))
    // writing a symbol the decoder lacks
    const bare = QuantityCodec.vocabulary({ EUR: {} })
    const narrow = QuantityCodec.codec(Narrow, { write: "fraction" })
    const pair2 = QuantityCodec.codec(narrow, bare)
    const text2 = QuantityCodec.encode(q, pair2)
    assertTrue(Result.isFailure(text2) || Result.isSuccess(QuantityCodec.decode(text2.success, pair2)), written(text2))
  })

  it("merges codecs whose precisions differ only in key order", () => {
    const Money = QuantityCodec.vocabulary({ EUR: { "€": 0 } })
    const a = Result.getOrThrow(QuantityCodec.make(Money, { write: { scale: 2, mode: "half-even" } }))
    const b = Result.getOrThrow(
      QuantityCodec.make(QuantityCodec.vocabulary({ m: {} }), { write: { mode: "half-even", scale: 2 } })
    )
    assertTrue(Result.isSuccess(QuantityCodec.merge(a, b)))
  })

  it("merge finds a unit written with two symbols past the interning limits", () => {
    // Past the interning limit, equal units of two vocabularies are different objects
    for (let i = 0; i < 5000; i++) Dimension.make(`filler${i}` as "filler")
    const a = Result.getOrThrow(QuantityCodec.makeVocabulary({ Xyz: { a: 0 } }))
    const b = Result.getOrThrow(QuantityCodec.makeVocabulary({ Xyz: { b: 0 } }))
    assertTrue(Result.isFailure(QuantityCodec.merge(a, b)))
  })

  it("first contact: a refusal says which reading option reads the text, and quotes it once", () => {
    const told = (text: string, codec: QuantityCodec.Decoder) =>
      Result.match(QuantityCodec.decode(text, codec), { onSuccess: () => "read", onFailure: (e) => e.message })
    const Money = QuantityCodec.vocabulary({ EUR: { "€": 0 } })
    strictEqual(
      told("3 h 20 min", Result.getOrThrow(QuantityCodec.make(QuantitySI.vocabulary, { write: "fraction" }))),
      `Invalid Quantity "3 h 20 min": a compound amount (1 h 30 min): read with { read: { compound: true } }`
    )
    strictEqual(
      told("12.50 EUR", QuantityCodec.decoder(Money, { ...QuantityCodec.notations.fr })),
      `Invalid Quantity "12.50 EUR": invalid amount: this codec reads amounts written as "1\u202F234,5"; for another notation, make it with one of QuantityCodec.notations (en, fr, de, ch, si, in)`
    )
  })

  it("a host error is never a QuantityError: only a dimension past its range is out-of-range", () => {
    const q = Quantity.make(BigDecimal.fromStringUnsafe("5"), QuantitySI.units.m)
    try {
      Quantity.multiply(q, 3 as any)
      assertTrue(false, "multiplied by a number as a quantity")
    } catch (error) {
      assertTrue(!Quantity.isQuantityError(error), String(error))
    }
  })

  it("first contact: a codec's unit key that is a unit, not a dimension, is named so", () => {
    const Volumes = QuantityCodec.vocabulary({ m: { km: 3 }, s: {}, "m·s^-1": { kmh: "5/18" } })
    const told = (key: string) => {
      const made = QuantityCodec.make(Volumes as any, { write: "fraction", unit: { [key]: "kmh" } } as any)
      return Result.isFailure(made) ? made.failure.message : "made"
    }
    const hint = "a key of unit is a dimension as Dimension.format writes it (m, m·s^-1), not a unit"
    strictEqual(told("kmh"), `Invalid Codec: "kmh" is not a unit of "kmh": ${hint}`)
    strictEqual(told("m/s"), `Invalid Codec: invalid dimension "m/s" in unit: ${hint}`)
  })

  it("second contact: a refusal names what goes there", () => {
    // An amount that is not one names what is expected, not a pattern
    const Json = Schema.toCodecJson(QuantitySchema.Quantity)
    const amount = String(Schema.decodeUnknownExit(Json)({ amount: "abc", dimension: "m", scale: 0 }))
    assertTrue(amount.includes("Expected a decimal amount, as \"12.5\""), amount)
    // A rounding mode that is not one lists those that are, in a codec and in an operation
    const modes =
      "one of \"ceil\", \"floor\", \"to-zero\", \"from-zero\", \"half-ceil\", \"half-floor\", \"half-to-zero\", \"half-from-zero\", \"half-even\", \"half-odd\", \"unnecessary\""
    const codec = QuantityCodec.make(QuantitySI.vocabulary, { write: { scale: 2, mode: "half-up" as any } })
    assertTrue(
      Result.isFailure(codec) && codec.failure.message.includes(`invalid rounding mode "half-up": ${modes}`),
      String(codec)
    )
    const m = QuantitySI.units.m
    let thrown = ""
    try {
      Quantity.round(Quantity.make(BigDecimal.fromStringUnsafe("1.5"), m), {
        quantum: Quantity.make(BigDecimal.fromStringUnsafe("1"), m),
        mode: "half-up" as any
      })
    } catch (e) {
      thrown = String(e)
    }
    assertTrue(thrown.includes(`invalid rounding mode "half-up": ${modes}`), thrown)
    // An amount in another notation points to the notations
    const read = QuantityCodec.decode("12,5 km", QuantitySI.vocabulary)
    strictEqual(
      written(read.pipe(Result.map(Quantity.format))),
      "failure: Invalid Quantity \"12,5 km\": invalid amount: this codec reads amounts written as \"1234.5\"; for another notation, make it with one of QuantityCodec.notations (en, fr, de, ch, si, in)"
    )
  })

  it("the public module exports no internal helper", () => {
    for (const module of [Quantity, QuantityCodec, QuantityUnit]) {
      for (const name of ["canonicalAmount", "compilerAccess"]) assertTrue(!(name in module), name)
    }
  })
})
