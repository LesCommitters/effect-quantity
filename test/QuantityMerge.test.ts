import { describe, it } from "@effect/vitest"
import { assertTrue, strictEqual } from "@effect/vitest/utils"
import { Quantity, QuantityCodec } from "@lescommitters/effect-quantity"
import { Equal, pipe, Result } from "effect"
import * as fc from "fast-check"

const Finance = QuantityCodec.vocabulary({ EUR: { "€": 0, "k€": 3 }, "1": { "%": -2 } })
const Physics = QuantityCodec.vocabulary({ m: { km: 3 }, s: {} })
const Rates = QuantityCodec.vocabulary({ "1": { "%": -2, bp: -4 } })

const merged = (self: QuantityCodec.CodecBase, that: QuantityCodec.CodecBase) =>
  Result.getOrThrow(QuantityCodec.merge(self, that))
const failure = (result: Result.Result<unknown, Quantity.QuantityError>) => {
  assertTrue(Result.isFailure(result))
  return result.failure.message
}
// Two vocabularies are the same when they read and write the same tokens
const same = (a: QuantityCodec.CodecBase, b: QuantityCodec.CodecBase) =>
  JSON.stringify([...a.dimensions].sort()) === JSON.stringify([...b.dimensions].sort()) &&
  Object.keys(a.units).length === Object.keys(b.units).length &&
  Object.entries(a.units).every(([token, unit]) => b.units[token] !== undefined && Equal.equals(unit, b.units[token]))

describe("QuantityCodec.merge", () => {
  it("unites units, in either style", () => {
    const both = merged(Finance, Physics)
    strictEqual(Quantity.format(QuantityCodec.decodeUnsafe("2 k€/km", both)), "2 EUR·m^-1")
    assertTrue(same(Result.getOrThrow(pipe(Finance, QuantityCodec.merge(Physics))), both))
    // typed units from both sides
    strictEqual(both.units["k€"], Finance.units["k€"])
    strictEqual(both.units.km, Physics.units.km)
  })

  it("accepts the same definition twice", () => {
    assertTrue(
      same(merged(Finance, Rates), QuantityCodec.vocabulary({ EUR: { "€": 0, "k€": 3 }, "1": { "%": -2, bp: -4 } }))
    )
  })

  it("never swallows a conflict", () => {
    const Other = QuantityCodec.makeVocabulary({ EUR: { "k€": 6 } }).pipe(Result.getOrThrow)
    strictEqual(
      failure(QuantityCodec.merge(Finance, Other)),
      "Invalid Vocabulary: symbol \"k€\" names EUR×10^3 and EUR×10^6"
    )
    // each side would write euros its own way: the result would depend on the order
    const Alias = QuantityCodec.vocabulary({ EUR: { eur: 0 } })
    strictEqual(failure(QuantityCodec.merge(Finance, Alias)), "Invalid Vocabulary: \"€\" and \"eur\" both write EUR")
    strictEqual(failure(QuantityCodec.merge(Alias, Finance)), "Invalid Vocabulary: \"eur\" and \"€\" both write EUR")
    // an alias that does not change how euros are written merges
    const Extra = QuantityCodec.vocabulary({ EUR: { "€": 0, eur: 0 } })
    assertTrue(Result.isSuccess(QuantityCodec.merge(Finance, Extra)))
    const Clash = QuantityCodec.makeVocabulary({ GBP: { EUR: 0 } }).pipe(Result.getOrThrow)
    strictEqual(failure(QuantityCodec.merge(Finance, Clash)), "Invalid Vocabulary: symbol \"EUR\" names EUR and GBP")
  })

  it("keeps a codec's notation, and refuses two different notations", () => {
    const fr = QuantityCodec.codec(Finance, { ...QuantityCodec.notations.fr, write: "fraction" })
    const both = Result.getOrThrow(QuantityCodec.merge(fr, Physics))
    strictEqual(
      Result.getOrThrow(QuantityCodec.encode(QuantityCodec.decodeUnsafe("1234.5 km", Physics), both)),
      "1 234 500 m"
    )
    assertTrue(same(merged(Physics, fr), both))
    // with marks known at compile time this does not compile; built at runtime, it fails
    const en = Result.getOrThrow(QuantityCodec.make(Physics, { ...QuantityCodec.notations.en, write: "fraction" }))
    strictEqual(failure(QuantityCodec.merge(fr, en)), "Invalid Vocabulary: the two codecs write numbers differently")
    assertTrue(
      Result.isSuccess(
        QuantityCodec.merge(fr, QuantityCodec.codec(Physics, { ...QuantityCodec.notations.fr, write: "fraction" }))
      )
    )
    // the same separators, grouped differently
    const indian = Result.getOrThrow(QuantityCodec.make(Physics, { ...QuantityCodec.notations.in, write: "fraction" }))
    strictEqual(
      failure(
        QuantityCodec.merge(
          indian,
          Result.getOrThrow(QuantityCodec.make(Finance, { ...QuantityCodec.notations.en, write: "fraction" }))
        )
      ),
      "Invalid Vocabulary: the two codecs write numbers differently"
    )
  })

  describe("laws", () => {
    const pool = [
      Finance,
      Physics,
      Rates,
      QuantityCodec.vocabulary({}),
      QuantityCodec.vocabulary({ m: {}, seat: {} }),
      QuantityCodec.vocabulary({ EUR: { "k€": 3, "M€": 6 } }),
      QuantityCodec.makeVocabulary({ EUR: { "k€": 6 } }).pipe(Result.getOrThrow)
    ]
    const vocabulary = fc.constantFrom(...pool)
    const both = (a: QuantityCodec.CodecBase, b: QuantityCodec.CodecBase) => QuantityCodec.merge(a, b)
    const agree = (
      x: Result.Result<QuantityCodec.CodecBase, Quantity.QuantityError>,
      y: Result.Result<QuantityCodec.CodecBase, Quantity.QuantityError>
    ) => Result.isSuccess(x) ? Result.isSuccess(y) && same(x.success, y.success) : Result.isFailure(y)

    it("is commutative, idempotent, with the empty vocabulary as identity", () => {
      fc.assert(fc.property(vocabulary, vocabulary, (a, b) => {
        assertTrue(agree(both(a, b), both(b, a)))
        assertTrue(same(merged(a, a), a))
        assertTrue(same(merged(a, QuantityCodec.vocabulary({})), a))
      }))
    })

    it("is associative, failures included", () => {
      fc.assert(fc.property(vocabulary, vocabulary, vocabulary, (a, b, c) => {
        const left = Result.flatMap(both(a, b), (ab) => both(ab, c))
        const right = Result.flatMap(both(b, c), (bc) => both(a, bc))
        assertTrue(agree(left, right))
      }))
    })
  })
})
