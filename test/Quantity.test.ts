import { describe, it } from "@effect/vitest"
import { assertFalse, assertTrue, deepStrictEqual, strictEqual, throws } from "@effect/vitest/utils"
import { Dimension, Quantity, QuantityCodec, QuantityUnit } from "@lescommitters/effect-quantity"
import { Array, BigDecimal, Equal, Hash, Result } from "effect"
import * as fc from "fast-check"
import { assertUndefined, defined } from "./utils/outcome.ts"

// Generated names and exponents are valid
const fromExponents = Dimension.fromExponents as (exponents: Dimension.Exponents) => Dimension.Dimension

const EUR = Dimension.make("EUR")
const finance = QuantityCodec.vocabulary({
  EUR: { "€": 0, "k€": 3 },
  m: {},
  l: {},
  s: {},
  seat: {},
  "1": { "%": -2, "bp": -4 }
})
const unit = QuantityUnit.parseUnsafe(finance)
const fmt = (input: string) => QuantityUnit.format(unit(input))
// Untyped quantities, as read from text
const q = (input: string) => QuantityCodec.decodeUnsafe(input, finance)
const euros = (amount: string, scale = 0) =>
  Quantity.make(BigDecimal.fromStringUnsafe(amount), QuantityUnit.make(EUR, defined(QuantityUnit.toExponent(scale))))
const isMismatch = (error: unknown): undefined => {
  assertTrue(Quantity.isQuantityError(error))
}

describe("Quantity", () => {
  it("reads units through the vocabulary", () => {
    strictEqual(fmt("k€"), "EUR×10^3")
    strictEqual(fmt("%"), "1×10^-2")
    // a rate keeps the amount's dimension
    strictEqual(fmt("€·bp"), "EUR×10^-4")
    strictEqual(fmt("k€/seat"), "EUR·seat^-1×10^3")
    strictEqual(fmt("l/m²"), "l·m^-2")
    strictEqual(fmt("1/s"), "s^-1")
    for (const [a, b] of [["m²", "m^2"], ["m^2", "m·m"], ["m*m", "m·m"], ["m⁻¹", "m^-1"], ["m¹⁰", "m^10"]]) {
      assertTrue(Equal.equals(unit(a), unit(b)), `${a} = ${b}`)
    }
    // `€/m²` times `m²` is `€`
    assertTrue(Equal.equals(QuantityUnit.multiply(unit("€/m²"), unit("m²")), unit("€")))
    assertTrue(Equal.equals(QuantityUnit.pow(unit("k€"), 0), QuantityUnit.one))
    assertTrue(Equal.equals(QuantityUnit.invert(unit("k€")), unit("1/k€")))
  })

  it("reads a denominator of several factors in parentheses (NIST SP 811, 6.1.6)", () => {
    assertTrue(Equal.equals(unit("€/(m·m)"), unit("€/m²")))
    assertTrue(Equal.equals(unit("k€/(m²·m)"), unit("k€·m^-3")))
    assertTrue(Equal.equals(unit("1/(m·m)"), unit("1/m²")))
    for (const input of ["€/(m·m", "€/m·m)", "€/((m·m))", "€/()", "(€·m)/m", "€/(m)·m", "€/(m·m)/m"]) {
      assertTrue(Result.isFailure(QuantityUnit.parse(input, finance)), input)
    }
  })

  it("refuses unknown tokens, ambiguous division, and invalid vocabularies", () => {
    for (
      const input of ["", "mm", "k$", "m · s", "a/b·c", "m/s/s", "m/s·s", "1·m", "m/1", "m^1_0", "m^+2", "m⁻", "m^2^2"]
    ) {
      assertTrue(Result.isFailure(QuantityUnit.parse(input, finance)), input)
    }
    const result = QuantityUnit.parse("mm", finance)
    assertTrue(Result.isFailure(result))
    assertTrue(Quantity.isQuantityError(result.failure))
    strictEqual(result.failure.input, "mm")
    strictEqual(result.failure.message, `Invalid Unit "mm": unknown unit "mm"`)
    // a scale known only at runtime is checked once, by toScale
    assertTrue(!Quantity.isDefined(QuantityUnit.toExponent(0.5)))
    // untyped code reaching makeUnit with one is a defect
    throws(() => QuantityUnit.make(EUR, 0.5 as any), isMismatch)
  })

  it("makes only consistent vocabularies", () => {
    assertTrue(QuantityCodec.isVocabulary(finance))
    assertFalse(QuantityCodec.isVocabulary({ dimensions: ["EUR"] }))
    deepStrictEqual(finance.dimensions, ["EUR", "m", "l", "s", "seat"])
    // typed units: each symbol's and each dimension's base unit
    assertTrue(Equal.equals(finance.units["k€"], QuantityUnit.make(EUR, 3)))
    assertTrue(Equal.equals(finance.units.seat, QuantityUnit.make(Dimension.make("seat"))))
    assertTrue(Equal.equals(finance.units["%"], QuantityUnit.make(Dimension.dimensionless, -2)))
    const rejects = (definition: unknown, message: string) => {
      const result = QuantityCodec.makeVocabulary(definition as QuantityCodec.VocabularyDefinition)
      assertTrue(Result.isFailure(result), message)
      assertTrue(Quantity.isQuantityError(result.failure))
      strictEqual(result.failure.message, `Invalid Vocabulary: ${message}`)
    }
    rejects({ "a b": {} }, `invalid dimension name "a b"`)
    rejects({ EUR: { "k €": 3 } }, `invalid symbol "k €"`)
    rejects({ EUR: { "x": 0 }, USD: { "x": 0 } }, `symbol "x" is defined twice`)
    rejects({ EUR: {}, seat: { "EUR": 2 } }, `symbol "EUR" is also a dimension name`)
    rejects(
      { EUR: { "k€": 1.5 } },
      `the power of ten of "k€" must be an integer within ±16384, received 1.5`
    )
    rejects({ EUR: 3 }, `dimension "EUR" must map its symbols to powers of ten or factors`)
    rejects(null, "expected a record of dimensions")
    // a symbol may name a dimension's base unit
    assertTrue(Result.isSuccess(QuantityCodec.makeVocabulary({ EUR: { "€": 0 }, "1": { "%": -2 } })))
    // a plain object, from untyped code, is refused clearly
    const plain = { EUR: {} } as unknown as QuantityCodec.Codec
    throws(() => QuantityCodec.decode("1 EUR", plain), isMismatch)
    throws(() => QuantityCodec.encode(q("1 €"), plain), isMismatch)
    throws(() => Quantity.toCompact(q("1 €"), plain), isMismatch)
  })

  it("reads and writes quantities as text", () => {
    assertTrue(Equal.equals(q("1.5 k€"), euros("1500")))
    assertTrue(Equal.equals(q("3"), Quantity.make(BigDecimal.fromBigInt(3n), QuantityUnit.one)))
    for (const input of ["", "k€", "1.5 k€ x", "x k€"]) {
      assertTrue(Result.isFailure(QuantityCodec.decode(input, finance)), input)
    }
    // written from the value alone (quantity-spec D78): the base unit by default, a codec's units otherwise
    const write = QuantityCodec.encode(QuantityCodec.codec(finance, { write: "fraction" }))
    strictEqual(Result.getOrThrow(write(q("2 k€"))), "2000 €")
    strictEqual(Result.getOrThrow(write(q("2 k€"))), Result.getOrThrow(write(q("2000 €"))))
    // a composed symbol is known at runtime only
    const named = QuantityCodec.encode(
      QuantityCodec.codec(
        finance,
        { write: "fraction", unit: { EUR: "k€", "EUR·seat^-1": "k€/seat", "1": "bp" } } as QuantityCodec.CodecOptions
      )
    )
    strictEqual(Result.getOrThrow(named(q("2 k€"))), "2 k€")
    strictEqual(Result.getOrThrow(named(q("1.5 k€/seat"))), "1.5 k€/seat")
    strictEqual(Result.getOrThrow(named(q("25 bp"))), "25 bp")
    strictEqual(
      Result.getOrThrow(write(Quantity.make(BigDecimal.fromBigInt(5n), QuantityUnit.make(EUR, 6)))),
      "5000000 €"
    )
    strictEqual(Result.getOrThrow(write(Quantity.make(BigDecimal.fromBigInt(7n), QuantityUnit.one))), "7")
    assertTrue(
      // a dimension the vocabulary lacks does not compile; untyped, it is a failure
      Result.isFailure(write(Quantity.make(BigDecimal.fromBigInt(1n), QuantityUnit.make(Dimension.make("kg"))) as any))
    )
  })

  it("writes text that reads back as an equal quantity", () => {
    const arb = fc.record({
      amount: fc.bigInt({ min: -(10n ** 12n), max: 10n ** 12n }),
      decimals: fc.integer({ min: 0, max: 4 }),
      exponents: fc.dictionary(fc.constantFrom("EUR", "m", "seat"), fc.integer({ min: -2, max: 2 })),
      scale: fc.integer({ min: -4, max: 4 })
    }).map(({ amount, decimals, exponents, scale }) =>
      Quantity.make(
        BigDecimal.make(amount, decimals),
        QuantityUnit.make(fromExponents(exponents), defined(QuantityUnit.toExponent(scale)))
      )
    )
    fc.assert(fc.property(arb, (quantity) => {
      const text = Result.getOrThrow(
        QuantityCodec.encode(quantity, QuantityCodec.codec(finance, { write: "fraction" }))
      )
      assertTrue(Equal.equals(QuantityCodec.decodeUnsafe(text, finance), quantity), text)
    }))
  })

  it("compares quantities by denoted value", () => {
    const a = euros("1.5", 3)
    const b = euros("1500")
    assertTrue(Equal.equals(a, b))
    strictEqual(Hash.hash(a), Hash.hash(b))
    assertFalse(Equal.equals(q("1 m"), q("1 l")))
    assertFalse(Quantity.equals(euros("1"), euros("2")))
    // the text depends on the value only: equal values, one text
    strictEqual(Quantity.format(a), "1500 EUR")
    strictEqual(Quantity.format(b), "1500 EUR")
  })

  it("refines quantities known only at runtime", () => {
    const price = q("12 k€")
    assertTrue(Result.isSuccess(Quantity.refine(price, EUR)))
    const failure = Quantity.refine(price, Dimension.make("m"))
    assertTrue(Result.isFailure(failure))
    strictEqual(failure.failure.message, "expected a quantity of m, got a quantity of EUR")
    assertTrue(Quantity.hasDimension(EUR)(price))
    assertFalse(Quantity.hasDimension(EUR)(q("1 m")))
  })

  it("converts exactly between units of one dimension", () => {
    strictEqual(
      BigDecimal.format(defined(Quantity.convert(euros("1.25", 3), QuantityUnit.make(EUR))).amount),
      "1250"
    )
    const percent = Result.getOrThrow(Quantity.refine(q("0.25 %"), Dimension.dimensionless))
    const bp = Result.getOrThrow(QuantityUnit.refine(unit("bp"), Dimension.dimensionless))
    strictEqual(BigDecimal.format(defined(Quantity.convert(percent, bp)).amount), "25")
    const notOne = QuantityUnit.refine(unit("m"), Dimension.dimensionless)
    strictEqual(Result.isFailure(notOne) && notOne.failure.message, "expected a unit of 1, got a unit of m")
    // unknown dimensions are refused at compile time; untyped, differing ones are a defect
    throws(() => Quantity.convert(q("1 €") as any, unit("m") as any), isMismatch)
  })

  it("adds and subtracts in the first operand's unit", () => {
    const total = Quantity.sum(euros("1", 3), euros("250"))
    strictEqual(QuantityUnit.format(total.unit), "EUR×10^3")
    strictEqual(Quantity.format(total), "1250 EUR")
    const rest = Quantity.subtract(euros("1", 3), euros("250"))
    strictEqual(QuantityUnit.format(rest.unit), "EUR×10^3")
    strictEqual(Quantity.format(rest), "750 EUR")
    throws(() => Quantity.sum(q("1 €") as any, q("1 m") as any), (error) => {
      assertTrue(Quantity.isQuantityError(error))
      strictEqual(error.message, "dimension mismatch: EUR and m")
    })
    throws(() => Quantity.subtract(q("1 €") as any, q("1 m") as any), isMismatch)
    assertTrue(Equal.equals(Quantity.negate(euros("2")), euros("-2")))
  })

  it("multiplies and divides amounts with their units", () => {
    strictEqual(Quantity.format(Quantity.multiply(q("40 €/seat"), q("12 seat"))), "480 EUR")
    const perSeat = Quantity.divide(q("480 €"), q("12 seat"))
    assertTrue(Quantity.isDefined(perSeat) && Equal.equals(perSeat, q("40 €/seat")))
    assertUndefined(Quantity.divide(q("1 €"), q("0 seat")))
  })

  it("orders quantities by dimension, then by value", () => {
    const sorted = Array.sort([q("1 k€"), q("2 m"), q("999 €"), q("1 m"), q("1000 €")], Quantity.Order)
    // as held: the sort is stable, `1 k€` before `1000 €`
    strictEqual(
      sorted.map((x) => `${BigDecimal.format(x.amount)} ${QuantityUnit.format(x.unit)}`).join(", "),
      "999 EUR, 1 EUR×10^3, 1000 EUR, 1 m, 2 m"
    )
    strictEqual(Quantity.Order(euros("1", 3), euros("1000")), 0)
    fc.assert(fc.property(fc.integer(), fc.integer(), (x, y) => {
      const a = euros(String(x), 1)
      const b = euros(String(y))
      strictEqual(Quantity.Order(a, b), Math.sign(x * 10 - y))
    }))
  })

  it("compares quantities of one dimension", () => {
    const small = euros("999")
    const large = euros("1", 3)
    assertTrue(Quantity.isLessThan(small, large))
    assertTrue(Quantity.isLessThanOrEqualTo(large, euros("1000")))
    assertTrue(Quantity.isGreaterThan(large, small))
    assertTrue(Quantity.isGreaterThanOrEqualTo(large, euros("1000")))
    assertFalse(Quantity.isGreaterThan(small, large))
    strictEqual(Quantity.min(small, large), small)
    strictEqual(Quantity.max(small, large), large)
    strictEqual(Quantity.min(large, euros("1000")), large)
    const range = { minimum: euros("10"), maximum: euros("20") }
    strictEqual(Quantity.clamp(euros("5"), range), range.minimum)
    strictEqual(Quantity.clamp(euros("25"), range), range.maximum)
    assertTrue(Equal.equals(Quantity.clamp(euros("0.015", 3), range), euros("15")))
    assertTrue(Quantity.between(euros("10"), range))
    assertFalse(Quantity.between(euros("0.021", 3), range))
    throws(() => Quantity.isLessThan(q("1 €") as any, q("1 m") as any), isMismatch)
  })

  it("computes exactly, past the safe-integer range, as BigDecimal does", () => {
    const digits = fc.oneof(
      fc.bigInt({ min: -1000n, max: 1000n }),
      fc.bigInt({ min: -(2n ** 70n), max: 2n ** 70n }),
      fc.constantFrom(2n ** 53n - 1n, 2n ** 53n, -(2n ** 53n), 10n ** 16n)
    )
    const arb = fc.record({ digits, decimals: fc.integer({ min: -3, max: 6 }), scale: fc.integer({ min: -3, max: 3 }) })
      .map(({ decimals, digits, scale }) =>
        Quantity.make(
          BigDecimal.make(digits, decimals),
          QuantityUnit.make(EUR, defined(QuantityUnit.toExponent(scale)))
        )
      )
    const base = (x: Quantity.Quantity) => BigDecimal.make(x.amount.value, x.amount.scale - x.unit.exponent)
    fc.assert(
      fc.property(arb, arb, (x, y) => {
        assertTrue(BigDecimal.equals(base(Quantity.sum(x, y)), BigDecimal.sum(base(x), base(y))))
        assertTrue(BigDecimal.equals(base(Quantity.subtract(x, y)), BigDecimal.subtract(base(x), base(y))))
        assertTrue(BigDecimal.equals(base(Quantity.multiply(x, y)), BigDecimal.multiply(base(x), base(y))))
        assertTrue(BigDecimal.equals(base(Quantity.negate(x)), BigDecimal.negate(base(x))))
        strictEqual(Quantity.Order(x, y), BigDecimal.Order(base(x), base(y)))
        strictEqual(Quantity.equals(x, y), BigDecimal.equals(base(x), base(y)))
        // the same value written with other digits, exponent, and unit hashes equally
        const z = defined(Quantity.convert(
          Quantity.make(BigDecimal.make(x.amount.value * 1000n, x.amount.scale + 3), x.unit),
          QuantityUnit.make(x.unit.dimension, -3)
        ))
        assertTrue(Equal.equals(x, z))
        strictEqual(Hash.hash(x), Hash.hash(z))
        strictEqual(Quantity.hash(x), Quantity.hash(z))
        strictEqual(Quantity.hash(x), Hash.hash(x))
      }),
      { numRuns: 200 }
    )
    const reducer = Quantity.makeReducerSum(QuantityUnit.make(EUR, 0))
    fc.assert(fc.property(fc.array(arb, { maxLength: 12 }), (xs) => {
      assertTrue(Equal.equals(reducer.combineAll(xs), xs.reduce((a, b) => Quantity.sum(a, b), reducer.initialValue)))
      const set = new Set(xs)
      assertTrue(
        Equal.equals(reducer.combineAll(set), [...set].reduce((a, b) => Quantity.sum(a, b), reducer.initialValue))
      )
    }))
  })

  it("reduces by product and by sum in a unit", () => {
    const product = Quantity.ReducerMultiply.combineAll([q("40 €/seat"), q("12 seat"), q("50 %")])
    assertTrue(Equal.equals(product, q("240 €")))
    assertTrue(Equal.equals(Quantity.ReducerMultiply.combineAll([]), q("1")))
    const total = Quantity.makeReducerSum(QuantityUnit.make(EUR, 3)).combineAll([euros("250"), euros("1", 3)])
    strictEqual(QuantityUnit.format(total.unit), "EUR×10^3")
    strictEqual(Quantity.format(total), "1250 EUR")
    strictEqual(Quantity.format(Quantity.makeReducerSum(QuantityUnit.make(EUR)).combineAll([])), "0 EUR")
  })
})
