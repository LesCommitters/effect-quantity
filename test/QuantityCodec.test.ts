import { describe, it } from "@effect/vitest"
import { assertTrue, strictEqual } from "@effect/vitest/utils"
import { Dimension, Quantity, QuantityCodec, QuantityUnit } from "@lescommitters/effect-quantity"
import { BigDecimal, Equal, Result } from "effect"
import * as fc from "fast-check"
import { defined } from "./utils/outcome.ts"

const Billing = QuantityCodec.vocabulary({ EUR: { "€": 0, "k€": 3 }, seat: {}, "1": { "%": -2 } })
const fr = QuantityCodec.codec(Billing, { write: "fraction", decimal: ",", group: " " })
const de = QuantityCodec.codec(Billing, { write: "fraction", decimal: ",", group: "." })
const en = QuantityCodec.codec(Billing, { write: "fraction", decimal: ".", group: "," })
const ch = QuantityCodec.codec(Billing, { write: "fraction", decimal: ".", group: "'" })

const EUR = Dimension.make("EUR")
const euros = (amount: string, scale = 0) =>
  Quantity.make(BigDecimal.fromStringUnsafe(amount), QuantityUnit.make(EUR, defined(QuantityUnit.toExponent(scale))))
const write = (q: Quantity.Quantity, vocabulary: QuantityCodec.Encoder) =>
  Result.getOrThrow(QuantityCodec.encode(q, vocabulary))
const reads = (input: string, vocabulary: QuantityCodec.Decoder, expected: Quantity.Quantity) => {
  const result = QuantityCodec.decode(input, vocabulary)
  assertTrue(
    Result.isSuccess(result),
    `${JSON.stringify(input)}: ${Result.isFailure(result) ? result.failure.message : ""}`
  )
  assertTrue(
    Equal.equals(result.success, expected),
    `${JSON.stringify(input)} read as ${Quantity.format(result.success)}`
  )
}
const rejects = (input: string, vocabulary: QuantityCodec.Decoder) =>
  assertTrue(Result.isFailure(QuantityCodec.decode(input, vocabulary)), JSON.stringify(input))
const failure = (result: Result.Result<unknown, Quantity.QuantityError>): string =>
  Result.isFailure(result) ? result.failure.message : "succeeded"

describe("Quantity codecs", () => {
  describe("the default codec", () => {
    it("reads signs, exponents, and loose spacing", () => {
      reads("5e10 €", Billing, euros("50000000000"))
      reads("5E-2 €", Billing, euros("0.05"))
      reads("1.5×10^3 €", Billing, euros("1500"))
      reads("1.5×10³ €", Billing, euros("1500"))
      reads("−5 €", Billing, euros("-5"))
      reads("+5 €", Billing, euros("5"))
      reads("  5   € ", Billing, euros("5"))
      reads("5€", Billing, euros("5"))
      reads(".5 €", Billing, euros("0.5"))
      reads("12.5 k€", Billing, euros("12500"))
    })

    it("rejects digit groups and decimal commas, which need a codec", () => {
      rejects("200 000 €", Billing)
      rejects("1,5 €", Billing)
      rejects("1.2.3 €", Billing)
      rejects("e5 €", Billing)
      rejects("5 € €", Billing)
      const result = QuantityCodec.decode("200 000", Billing)
      assertTrue(Result.isFailure(result))
      assertTrue(result.failure.message.includes("digit groups need a codec"), result.failure.message)
    })

    it("writes plain digits, never an exponent", () => {
      const exact = QuantityCodec.codec(Billing, { write: "fraction" })
      strictEqual(write(euros("50000000000"), exact), "50000000000 €")
      strictEqual(write(euros("0.000001"), exact), "0.000001 €")
      strictEqual(write(euros("-1.5", 3), exact), "-1500 €")
    })
  })

  describe("separators", () => {
    it("writes and reads the profile's separators", () => {
      const x = euros("1234567.5")
      strictEqual(write(x, fr), "1 234 567,5 €")
      strictEqual(write(x, de), "1.234.567,5 €")
      strictEqual(write(x, en), "1,234,567.5 €")
      strictEqual(write(x, ch), "1'234'567.5 €")
      strictEqual(write(euros("-999"), fr), "-999 €")
      strictEqual(write(euros("-1000"), fr), "-1 000 €")
      reads("1 234 567,5 €", fr, x)
      reads("1 234 567,5 €", fr, x)
      reads("1 234 567,5 €", fr, x)
      reads("1234567,5 €", fr, x)
      reads("1.234.567,5 €", de, x)
      reads("1,234,567.5 €", en, x)
      reads("1’234’567.5 €", ch, x)
      reads("1,5e3 €", fr, euros("1500"))
    })

    it("rejects groups that are not of three digits, and the other convention", () => {
      rejects("1 23 €", fr)
      rejects("1234 567,5 €", fr)
      rejects("1.5 €", fr)
      rejects("1.23 €", de)
      rejects("1,234.5 €", de)
      rejects("1.234,5 €", en)
      // with the unit already read, so that the fast scanner is the one deciding
      reads("1.234 €", de, euros("1234"))
      for (const input of ["1.23.456 €", "12.3456 €", "1.2345.678 €", "1234.567 €", "1.234. €", "-.5 €"]) {
        rejects(input, de)
      }
    })
  })

  describe("rendering choices", () => {
    it("rounds explicitly and pads to the precision", () => {
      const cents = QuantityCodec.codec(Billing, { decimal: ",", group: " ", write: { scale: 2, mode: "half-even" } })
      strictEqual(write(euros("2.345"), cents), "2,34 €")
      strictEqual(write(euros("2"), cents), "2,00 €")
      strictEqual(write(euros("1234.5"), cents), "1 234,50 €")
      strictEqual(write(euros("1.5", 3), cents), "1 500,00 €")
    })

    it("chooses the unit from the value: base by default, compact, or preferred", () => {
      const compact = QuantityCodec.codec(Billing, { write: "fraction", unit: "compact" })
      const base = QuantityCodec.codec(Billing, { write: "fraction", unit: "base" })
      const kilo = QuantityCodec.codec(Billing, { write: "fraction", unit: { EUR: "k€" } })
      strictEqual(write(euros("1500"), compact), "1.5 k€")
      strictEqual(write(euros("1.5", 3), base), "1500 €")
      strictEqual(write(euros("250"), kilo), "0.25 k€")
      // other dimensions are written in their base unit
      strictEqual(write(QuantityCodec.decodeUnsafe("3 seat", Billing), kilo), "3 seat")
    })

    it("sets the space between amount and unit", () => {
      const tight = QuantityCodec.codec(Billing, { write: "fraction", space: "", unit: { "1": "%" } })
      strictEqual(write(QuantityCodec.decodeUnsafe("5 %", Billing), tight), "5%")
      reads("5%", tight, QuantityCodec.decodeUnsafe("5 %", Billing))
      reads("5 %", tight, QuantityCodec.decodeUnsafe("5 %", Billing))
    })
  })

  describe("round trips", () => {
    const quantity = fc
      .record({
        digits: fc.oneof(
          fc.bigInt({ min: -(10n ** 9n), max: 10n ** 9n }),
          fc.bigInt({ min: -(2n ** 70n), max: 2n ** 70n })
        ),
        decimals: fc.integer({ min: -4, max: 8 }),
        scale: fc.constantFrom(0, 3)
      })
      .map(({ decimals, digits, scale }) =>
        Quantity.make(
          BigDecimal.make(digits, decimals),
          QuantityUnit.make(EUR, defined(QuantityUnit.toExponent(scale)))
        )
      )
    const profiles = [
      QuantityCodec.codec(Billing, { write: "fraction" }),
      fr,
      de,
      en,
      ch,
      QuantityCodec.codec(Billing, { write: "fraction", unit: "compact", group: " " }),
      QuantityCodec.codec(Billing, {
        ...QuantityCodec.notations.fr,
        write: "fraction",
        read: QuantityCodec.readings.strict
      }),
      QuantityCodec.codec(Billing, {
        ...QuantityCodec.notations.en,
        write: "fraction",
        space: "",
        read: QuantityCodec.readings.strict
      })
    ]

    it("reads back what it writes, exactly", () => {
      fc.assert(fc.property(quantity, fc.constantFrom(...profiles), (x, profile) => {
        const text = write(x, profile)
        const back = QuantityCodec.decode(text, profile)
        assertTrue(Result.isSuccess(back), text)
        assertTrue(Equal.equals(back.success, x), `${Quantity.format(x)} -> ${text}`)
      }))
    })

    it("format writes the value alone, in plain digits: equal values, one text", () => {
      fc.assert(fc.property(quantity, fc.integer({ min: -20, max: 20 }), (x, shift) => {
        const y = Quantity.make(BigDecimal.make(x.amount.value, x.amount.scale + shift), x.unit)
        const text = Quantity.format(y)
        strictEqual(text, Quantity.format(Quantity.normalize(y)))
        assertTrue(!/e[+-]/.test(text), text)
      }))
    })

    it("reads back the rounded value when the profile has a precision", () => {
      const rounding = { scale: 2, mode: "half-even" } as const
      const cents = QuantityCodec.codec(Billing, { decimal: ",", group: ".", write: rounding })
      fc.assert(fc.property(quantity, (x) => {
        const back = QuantityCodec.decodeUnsafe(write(x, cents), cents)
        // rounded in the unit written: the base unit, by default
        const quantum = Quantity.make(BigDecimal.make(1n, 2), Quantity.normalize(x).unit)
        assertTrue(Equal.equals(back, defined(Quantity.round(x, { quantum, mode: rounding.mode }))))
      }))
    })
  })

  describe("predefined notations", () => {
    it("read and write the usual conventions, and extend with custom options", () => {
      const x = euros("1234567.5")
      const written = (notation: QuantityCodec.CodecOptions) =>
        write(x, QuantityCodec.codec(Billing, { ...notation, write: "fraction" }))
      strictEqual(written(QuantityCodec.notations.en), "1,234,567.5 €")
      strictEqual(written(QuantityCodec.notations.fr), "1\u202F234\u202F567,5 €")
      strictEqual(written(QuantityCodec.notations.de), "1.234.567,5 €")
      strictEqual(written(QuantityCodec.notations.ch), "1'234'567.5 €")
      strictEqual(written(QuantityCodec.notations.si), "1\u2009234\u2009567.5 €")
      const invoice = QuantityCodec.codec(Billing, {
        ...QuantityCodec.notations.fr,
        write: { scale: 2, mode: "half-even" }
      })
      strictEqual(write(x, invoice), "1\u202F234\u202F567,50 €")
      reads("1 234 567,5 €", invoice, x)
      for (const notation of Object.values(QuantityCodec.notations)) {
        const p = QuantityCodec.codec(Billing, { ...notation, write: "fraction" })
        reads(write(x, p), p, x)
      }
    })
  })

  describe("reading options", () => {
    const fr = QuantityCodec.notations.fr
    // Each form, read by default and refused when its switch alone is off
    const forms: ReadonlyArray<readonly [keyof QuantityCodec.ReadOptions, string, string, typeof fr?]> = [
      ["scientific", "5e3 €", "5000"],
      ["timesTen", "5×10^3 €", "5000"],
      ["timesTen", "5×10³ €", "5000"],
      ["plus", "+5 €", "5"],
      ["plus", "5e+3 €", "5000"],
      ["unicodeMinus", "−5 €", "-5"],
      ["bareFraction", ".5 €", "0.5"],
      ["leadingZeros", "007 €", "7"],
      ["extraSpace", " 5 €", "5"],
      ["extraSpace", "5  €", "5"],
      ["extraSpace", "5\t€", "5"],
      ["attachedUnit", "5€", "5"],
      ["lookalikes", "1 234,5 €", "1234.5", fr],
      ["ungrouped", "1234,5 €", "1234.5", fr],
      ["unitless", "5", "5"]
    ]
    for (const [option, input, amount, notation] of forms) {
      it(`${option}: ${JSON.stringify(input)}`, () => {
        const unit = input.includes("€") ? QuantityUnit.make(EUR) : QuantityUnit.one
        const expected = Quantity.make(BigDecimal.fromStringUnsafe(amount), unit)
        reads(input, QuantityCodec.codec(Billing, { write: "fraction", ...notation }), expected)
        rejects(
          input,
          Result.getOrThrow(QuantityCodec.make(Billing, { write: "fraction", ...notation, read: { [option]: false } }))
        )
      })
    }

    it("trailingPoint is off by default, on when asked", () => {
      rejects("5. €", Billing)
      reads("5. €", QuantityCodec.codec(Billing, { write: "fraction", read: { trailingPoint: true } }), euros("5"))
    })

    it("bounds exponents and lengths, as set", () => {
      // by default, exponents within 10 000 and texts within 16 384 characters (quantity-spec TR20): a 10 000-digit
      // amount reads
      rejects("1e10001 €", Billing)
      reads("1e10000 €", Billing, Quantity.make(BigDecimal.make(1n, -10000), QuantityUnit.make(EUR)))
      reads(
        "9".repeat(10000) + " €",
        Billing,
        Quantity.make(BigDecimal.fromStringUnsafe("9".repeat(10000)), QuantityUnit.make(EUR))
      )
      rejects("9".repeat(16383) + " €", Billing)
      const refused = QuantityCodec.decode("9".repeat(16383) + " €", Billing)
      assertTrue(Result.isFailure(refused) && refused.failure.reason === "range")
      const tight = QuantityCodec.codec(Billing, { write: "fraction", read: { maximumExponent: 3, maximumLength: 8 } })
      reads("5e3 €", tight, euros("5000"))
      rejects("5e4 €", tight)
      rejects("5×10⁴ €", tight)
      rejects("1234567 €", tight)
    })

    it("strict reads exactly what its profile writes, and nothing looser", () => {
      const strict = QuantityCodec.codec(Billing, { write: "fraction", ...fr, read: QuantityCodec.readings.strict })
      const x = euros("-1234567.5")
      reads(write(x, strict), strict, x)
      for (const loose of ["−1 234 567,5 €", "-1234567,5 €", "-1\u202F234\u202F567,5€", " -1\u202F234\u202F567,5 €"]) {
        rejects(loose, strict)
      }
    })

    it("refuses unknown or invalid reading options", () => {
      assertTrue(
        Result.isFailure(QuantityCodec.make(Billing, { write: "fraction", read: { scientific: "yes" } } as any))
      )
      assertTrue(
        Result.isFailure(QuantityCodec.make(Billing, { write: "fraction", read: { maximumExponent: -1 } } as any))
      )
      assertTrue(
        Result.isFailure(QuantityCodec.make(Billing, { write: "fraction", read: { hexadecimal: true } } as any))
      )
      assertTrue(Result.isFailure(QuantityCodec.make(Billing, { write: "fraction", grouping: "chinese" } as any)))
    })
  })

  describe("precision", () => {
    const meters = (amount: string) =>
      Quantity.make(BigDecimal.fromStringUnsafe(amount), QuantityUnit.make(Dimension.make("m")))
    const V = QuantityCodec.vocabulary({ EUR: { "€": 0, "k€": 3 }, m: {}, "1": { "%": -2 } })

    it("sets a precision per dimension, writing the others exactly", () => {
      const p = QuantityCodec.codec(V, {
        write: { EUR: { scale: 2, mode: "half-even" }, m: { scale: 3, mode: "floor" }, "*": "fraction" },
        unit: { "1": "%" }
      })
      strictEqual(write(euros("2.345"), p), "2.34 €")
      strictEqual(write(meters("1.23456"), p), "1.234 m")
      strictEqual(write(QuantityCodec.decodeUnsafe("12.345 %", V), p), "12.345 %")
    })

    it("keeps between a minimum and a maximum of decimals", () => {
      const p = QuantityCodec.codec(V, { write: { scale: 4, minimum: 2, mode: "half-even" } })
      strictEqual(write(euros("2"), p), "2.00 €")
      strictEqual(write(euros("2.5"), p), "2.50 €")
      strictEqual(write(euros("2.125"), p), "2.125 €")
      strictEqual(write(euros("2.123456"), p), "2.1235 €")
      strictEqual(write(euros("-0.00004"), p), "0.00 €")
      strictEqual(
        write(euros("1200", 0), QuantityCodec.codec(V, { write: { scale: 2, minimum: 0, mode: "half-even" } })),
        "1200 €"
      )
    })

    it("reads excess decimals as told: keep, reject, or round", () => {
      const write = { EUR: { scale: 2, mode: "half-even" }, "*": "fraction" } as const
      const keep = QuantityCodec.codec(V, { write })
      const reject = QuantityCodec.codec(V, { write, read: { excessDecimals: "reject" } })
      const round = QuantityCodec.codec(V, { write, read: { excessDecimals: "round" } })
      reads("2.345 €", keep, euros("2.345"))
      rejects("2.345 €", reject)
      reads("2.34 €", reject, euros("2.34"))
      reads("2.345 €", round, euros("2.34"))
      reads("2.355 €", round, euros("2.36"))
      // in the unit written: k€ to the cent of a k€
      reads("1.234 k€", round, euros("1.23", 3))
      // dimensions without a precision are read exactly
      reads("1.23456 m", reject, meters("1.23456"))
    })

    it("rounds nothing when its mode is unnecessary: excess decimals asked to round are refused (D79, TR19)", () => {
      const exactly = QuantityCodec.codec(V, {
        write: { EUR: { scale: 2, mode: "unnecessary" }, "*": "fraction" },
        read: { excessDecimals: "round" }
      })
      reads("2.34 €", exactly, euros("2.34"))
      const r = QuantityCodec.decode("2.345 €", exactly)
      assertTrue(
        Result.isFailure(r) && r.failure.reason === "excessDecimals",
        String(Result.isSuccess(r) && Quantity.format(r.success))
      )
      // kept when told to keep them: reading is exact
      reads("2.345 €", QuantityCodec.codec(exactly, { read: { excessDecimals: "keep" } }), euros("2.345"))
    })

    it("refuses inconsistent writes", () => {
      const refused = (options: unknown) => Result.isFailure(QuantityCodec.make(V, options as any))
      assertTrue(refused({ write: { scale: 2, minimum: 3, mode: "half-even" } }))
      assertTrue(refused({ write: { scale: 1.5, mode: "half-even" } }))
      assertTrue(refused({ write: { "m s": { scale: 2, mode: "half-even" }, "*": "fraction" } }))
      assertTrue(refused({ write: "fraction", read: { excessDecimals: "drop" } }))
      // D79: a write states how, with no default; one per dimension states `*` for the others
      assertTrue(refused({}))
      assertTrue(refused({ write: "decimal" }))
      assertTrue(refused({ write: { EUR: { scale: 2, mode: "half-even" } } }))
      assertTrue(refused({ write: { EUR: "fraction", "*": { scale: 2, mode: "sideways" } } }))
      assertTrue(!refused({ write: { EUR: { scale: 2, mode: "half-even" }, "*": "fraction" } }))
      // the options withdrawn for it are refused, never ignored
      const withdrawn = QuantityCodec.make(V, { write: "fraction", precision: { scale: 2, mode: "half-even" } } as any)
      assertTrue(Result.isFailure(withdrawn) && withdrawn.failure.message.includes("precision is withdrawn"))
      assertTrue(refused({ write: "fraction", fractions: true }))
      // as any option there is not (D80)
      const unknown = QuantityCodec.make(V, { write: "fraction", colour: "red" } as any)
      assertTrue(Result.isFailure(unknown) && unknown.failure.message.includes(`unknown option "colour"`))
    })
  })

  describe("unit position and accounting negatives", () => {
    const dollarStyle = QuantityCodec.codec(Billing, {
      ...QuantityCodec.notations.en,
      write: "fraction",
      space: "",
      position: "before"
    })
    const accounts = QuantityCodec.codec(Billing, {
      ...QuantityCodec.notations.fr,
      write: "fraction",
      negative: "parentheses"
    })
    const both = QuantityCodec.codec(Billing, {
      ...QuantityCodec.notations.en,
      write: "fraction",
      position: "before",
      negative: "parentheses"
    })
    const strict = QuantityCodec.codec(Billing, {
      ...QuantityCodec.notations.en,
      write: "fraction",
      read: QuantityCodec.readings.strict
    })
    it("writes the unit before, the sign before the unit", () => {
      strictEqual(write(euros("1234.5"), dollarStyle), "€1,234.5")
      strictEqual(write(euros("-1234.5"), dollarStyle), "-€1,234.5")
      strictEqual(write(euros("0"), dollarStyle), "€0")
    })
    it("writes negatives in parentheses, around the whole text", () => {
      strictEqual(write(euros("-1234.5"), accounts), "(1\u202F234,5 €)")
      strictEqual(write(euros("1234.5"), accounts), "1\u202F234,5 €")
      strictEqual(write(euros("-12"), both), "(€ 12)")
    })
    it("reads what it writes, and the other places of the sign", () => {
      reads("-€1,234.5", dollarStyle, euros("-1234.5"))
      reads("€-12", dollarStyle, euros("-12"))
      reads("1,234.5 €", dollarStyle, euros("1234.5"))
      reads("(12,5) €", accounts, euros("-12.5"))
      reads("(12,5 €)", accounts, euros("-12.5"))
      reads("(€ 12)", both, euros("-12"))
      reads("€(12)", both, euros("-12"))
    })
    it("refuses parentheses that are not around an amount, or around a signed one", () => {
      for (const input of ["12 (€)", "(-12) €", "((12)) €", "(12 €", "12) €", "(12) (€)", "-(12) €"]) {
        rejects(input, accounts)
      }
      // reported as an amount, not as a strange unit
      for (const input of ["(12)) €", "(12) (€)"]) {
        assertTrue(
          failure(QuantityCodec.decode(input, accounts)).startsWith(
            `Invalid Quantity ${JSON.stringify(input)}: invalid amount: `
          )
        )
      }
      const lenient = QuantityCodec.codec(Billing, { ...QuantityCodec.notations.en, write: "fraction" })
      strictEqual(
        failure(QuantityCodec.decode("€(12)", lenient)),
        `Invalid Quantity "€(12)": an amount in parentheses: read with { read: { parentheses: true } }`
      )
    })
    it("reads a unit before only when asked, or when the profile writes one there", () => {
      reads("€12", QuantityCodec.codec(Billing, { ...QuantityCodec.notations.en, write: "fraction" }), euros("12"))
      rejects("€12", strict)
      rejects("€12", QuantityCodec.codec(Billing, { write: "fraction", read: { unitBefore: false } }))
      reads(
        "€12",
        QuantityCodec.codec(Billing, {
          write: "fraction",
          position: "before",
          space: "",
          read: QuantityCodec.readings.strict
        }),
        euros("12")
      )
      rejects("(12) €", QuantityCodec.codec(Billing, { ...QuantityCodec.notations.en, write: "fraction" }))
      reads("(12) €", QuantityCodec.codec(Billing, { write: "fraction", read: { parentheses: true } }), euros("-12"))
    })
    it("keeps the space rules before the amount", () => {
      rejects(
        "€ 12",
        QuantityCodec.codec(Billing, {
          write: "fraction",
          space: "",
          position: "before",
          read: QuantityCodec.readings.strict
        })
      )
      rejects(
        "€12",
        QuantityCodec.codec(Billing, { write: "fraction", position: "before", read: QuantityCodec.readings.strict })
      )
      reads("€  12", QuantityCodec.codec(Billing, { write: "fraction", position: "before" }), euros("12"))
    })
    it("round-trips", () => {
      fc.assert(fc.property(
        fc.bigInt({ min: -(10n ** 15n), max: 10n ** 15n }),
        fc.integer({ min: 0, max: 4 }),
        fc.constantFrom(dollarStyle, accounts, both),
        fc.constantFrom("€", "k€", "seat^2", "seat/€", "%"),
        (d, k, profile, unit) => {
          const x = Quantity.make(BigDecimal.make(d, k), QuantityUnit.parseUnsafe(unit, Billing))
          const text = QuantityCodec.encode(x, profile)
          // Its digits would run into the amount's: refused rather than written unreadable
          if (profile === dollarStyle && unit === "seat^2") return assertTrue(Result.isFailure(text))
          reads(Result.getOrThrow(text), profile, x)
        }
      ))
    })
    it("refuses invalid choices", () => {
      assertTrue(Result.isFailure(QuantityCodec.make(Billing, { write: "fraction", position: "middle" } as any)))
      assertTrue(Result.isFailure(QuantityCodec.make(Billing, { write: "fraction", negative: "red" } as any)))
    })
  })

  describe("Indian grouping", () => {
    const indian = QuantityCodec.codec(Billing, { ...QuantityCodec.notations.in, write: "fraction" })
    it("writes three digits, then groups of two", () => {
      strictEqual(write(euros("1234567.5"), indian), "12,34,567.5 €")
      strictEqual(write(euros("123"), indian), "123 €")
      strictEqual(write(euros("1234"), indian), "1,234 €")
      strictEqual(write(euros("-123456789"), indian), "-12,34,56,789 €")
    })
    it("reads its own groups, and refuses thousands", () => {
      reads("12,34,567.5 €", indian, euros("1234567.5"))
      reads("1,234 €", indian, euros("1234"))
      reads("1234567 €", indian, euros("1234567"))
      rejects("1,234,567 €", indian)
      rejects("12,3,567 €", indian)
      rejects("12,34,56 €", indian)
    })
    it("round-trips", () => {
      fc.assert(
        fc.property(fc.bigInt({ min: -(10n ** 15n), max: 10n ** 15n }), fc.integer({ min: 0, max: 4 }), (d, k) => {
          const x = Quantity.make(BigDecimal.make(d, k), QuantityUnit.make(EUR))
          reads(write(x, indian), indian, x)
        })
      )
    })
  })

  describe("consistency", () => {
    it("refuses a codec whose separators collide", () => {
      assertTrue(Result.isFailure(QuantityCodec.make(Billing, { write: "fraction", decimal: ",", group: "," } as any)))
      assertTrue(Result.isFailure(QuantityCodec.make(Billing, { write: "fraction", group: "x" } as any)))
      assertTrue(Result.isFailure(QuantityCodec.make(Billing, { write: "fraction", unit: { EUR: "M€" } } as any)))
      assertTrue(Result.isFailure(QuantityCodec.make(Billing, { write: "fraction", unit: { EUR: "seat" } } as any)))
    })

    it("refuses digit-only names, which digit groups would make ambiguous", () => {
      assertTrue(Result.isFailure(QuantityCodec.makeVocabulary({ "000": {} })))
      assertTrue(Result.isFailure(QuantityCodec.makeVocabulary({ EUR: { "100": 2 } })))
    })
  })
})

describe("unit aliases", () => {
  const Money = QuantityCodec.vocabulary({ USD: { "$": 0, "US$": 0, "¢": -2 }, EUR: { "€": 0, "EUR€": 0 } })
  const dollars = (amount: string) => Quantity.make(BigDecimal.fromStringUnsafe(amount), Money.units["$"])
  it("reads every alias as the one unit, and writes the first", () => {
    for (const text of ["12.5 $", "12.5 US$", "1250 ¢", "12.5 USD"]) reads(text, Money, dollars("12.5"))
    strictEqual(write(dollars("12.5"), QuantityCodec.codec(Money, { write: "fraction" })), "12.5 $")
    assertTrue(Money.units["$"] === Money.units["US$"])
  })
  it("writes the alias a codec chooses", () => {
    const iso = QuantityCodec.codec(Money, { write: "fraction", unit: { USD: "US$" } })
    strictEqual(write(dollars("12.5"), iso), "12.5 US$")
    // a chosen alias of another power of ten converts
    strictEqual(write(dollars("12.5"), QuantityCodec.codec(Money, { write: "fraction", unit: { USD: "¢" } })), "1250 ¢")
    strictEqual(
      write(dollars("12.5"), QuantityCodec.codec(Money, { write: "fraction", unit: { USD: "USD" } })),
      "12.5 USD"
    )
  })
  it("accepts aliases at runtime too", () => {
    const runtime = Result.getOrThrow(QuantityCodec.makeVocabulary({ EUR: { "€": 0, "eur": 0 } }))
    reads("3 eur", runtime, euros("3"))
    strictEqual(write(euros("3"), Result.getOrThrow(QuantityCodec.make(runtime, { write: "fraction" }))), "3 €")
  })
})

describe("a codec refined", () => {
  it("keeps every option it does not replace", () => {
    const fr = QuantityCodec.codec(Billing, {
      ...QuantityCodec.notations.fr,
      write: "fraction",
      position: "before",
      read: { plus: false }
    })
    const cents = QuantityCodec.codec(fr, { write: { scale: 2, mode: "half-even" } })
    strictEqual(write(euros("-1234.5"), cents), "-€ 1\u202F234,50")
    rejects("+€ 1\u202F234,50", cents)
    const back = QuantityCodec.codec(cents, { decimal: ".", group: "," })
    strictEqual(write(euros("1234.5"), back), "€ 1,234.50")
  })
})

describe("encoders and decoders", () => {
  const cents = { scale: 2, mode: "half-even" } as const
  const writer = QuantityCodec.encoder(Billing, { decimal: ",", group: ".", write: cents, unit: { EUR: "k€" } })
  const reader = QuantityCodec.decoder(Billing, { decimal: ",", group: ".", read: QuantityCodec.readings.strict })

  it("an encoder writes with its options", () => {
    strictEqual(write(euros("1234.567"), writer), "1,23 k€")
  })

  it("a decoder reads with its options", () => {
    reads("1.234,5 €", reader, euros("1234.5"))
    rejects("1234,5 €", reader)
    rejects("1.234,5€", reader)
  })

  it("a pair writes as its encoder and reads as its decoder", () => {
    const paired = QuantityCodec.codec(writer, reader)
    strictEqual(write(euros("1234.567"), paired), "1,23 k€")
    reads("1.234,5 €", paired, euros("1234.5"))
    rejects("1.234,5€", paired)
    // round trip: what it writes, it reads back (rounded)
    reads(write(euros("1234.567"), paired), paired, euros("1.23", 3))
  })

  it("a pair reads with its decoder's units, and writes with its encoder's", () => {
    const Wide = QuantityCodec.vocabulary({ EUR: { "€": 0, "k€": 3, "M€": 6 }, seat: {}, "1": { "%": -2 } })
    const paired = QuantityCodec.codec(writer, QuantityCodec.decoder(Wide, { decimal: ",", group: "." }))
    reads("2 M€", paired, euros("2", 6))
    strictEqual(write(euros("2", 6), paired), "2.000,00 k€")
  })

  it("makeCodec fails, rather than throws, on options known only at runtime", () => {
    const config: QuantityCodec.CodecOptions = JSON.parse(`{ "write": { "scale": 2, "minimum": 3, "mode": "floor" } }`)
    assertTrue(failure(QuantityCodec.make(Billing, config)).includes("minimum"))
    assertTrue(Result.isSuccess(QuantityCodec.make(Billing, JSON.parse(`{ "decimal": ",", "write": "fraction" }`))))
    // a write stated nowhere is refused, typed or not (D79)
    assertTrue(failure(QuantityCodec.make(Billing, JSON.parse(`{ "decimal": "," }`))).includes("states how it writes"))
  })
})

describe("writing plain amounts", () => {
  it("writes every safe integer at every exponent as BigDecimal does", () => {
    const plain = QuantityCodec.vocabulary({ EUR: { "€": 0 } })
    fc.assert(
      fc.property(
        fc.oneof(fc.maxSafeInteger(), fc.integer({ min: -1_000_000, max: 1_000_000 })),
        fc.integer({ min: -15, max: 0 }),
        (digits, exponent) => {
          const amount = BigDecimal.make(BigInt(digits), -exponent)
          const text = write(Quantity.make(amount, plain.units["€"]), QuantityCodec.codec(plain, { write: "fraction" }))
          strictEqual(text, `${BigDecimal.format(BigDecimal.normalize(amount))} €`)
        }
      ),
      { numRuns: 20_000 }
    )
  })
})

describe("writing grouped amounts", () => {
  it("reads back every safe integer at every exponent, in every grouping", () => {
    const plain = QuantityCodec.vocabulary({ EUR: { "€": 0 } })
    const codecs = [
      QuantityCodec.codec(plain, { ...QuantityCodec.notations.fr, write: "fraction" }),
      QuantityCodec.codec(plain, { ...QuantityCodec.notations.de, write: "fraction" }),
      QuantityCodec.codec(plain, { ...QuantityCodec.notations.in, write: "fraction" })
    ]
    fc.assert(
      fc.property(
        fc.oneof(fc.maxSafeInteger(), fc.integer({ min: -10_000_000, max: 10_000_000 })),
        fc.integer({ min: -15, max: 0 }),
        fc.constantFrom(...codecs),
        (digits, exponent, codec) => {
          const q = Quantity.make(BigDecimal.make(BigInt(digits), -exponent), plain.units["€"])
          const text = write(q, codec)
          const back = QuantityCodec.decode(text, codec)
          assertTrue(Result.isSuccess(back) && Equal.equals(back.success, q), text)
        }
      ),
      { numRuns: 20_000 }
    )
  })
})

describe("Quantity reading options anyCase and compound", () => {
  const Lengths = QuantityCodec.vocabulary({ length: { mm: -3, cm: -2, m: 0, km: 3 }, money: { EUR: 0, "k€": 3 } })
  const read = (options: QuantityCodec.ReadOptions, vocabulary: QuantityCodec.Vocabulary<any> = Lengths) =>
    Result.getOrThrow(QuantityCodec.make(vocabulary, { write: "fraction", read: options }))
  const text = (input: string, codec: QuantityCodec.Codec<any>) =>
    Result.match(Result.flatMap(QuantityCodec.decode(input, codec), (q) => QuantityCodec.encode(q, codec)), {
      onSuccess: (written) => written,
      onFailure: (e) => e.message
    })

  it("reads units in any case when asked", () => {
    const codec = read({ anyCase: true })
    strictEqual(text("12 eur", codec), "12 EUR")
    strictEqual(text("3 KM", codec), "3000 m")
    strictEqual(text("3 K€", codec), "3000 EUR")
    assertTrue(Result.isFailure(QuantityCodec.decode("12 eur", read({}))))
  })

  it("refuses any case for a vocabulary with units differing only by case", () => {
    const Prefixes = QuantityCodec.vocabulary({ length: { m: 0, M: 6 } })
    const codec = QuantityCodec.make(Prefixes, { write: "fraction", read: { anyCase: true } })
    assertTrue(Result.isFailure(codec))
    assertTrue(Result.isSuccess(QuantityCodec.make(Prefixes, { write: "fraction", read: { anyCase: false } })))
    // two symbols of one unit may differ by case
    assertTrue(
      Result.isSuccess(
        QuantityCodec.make(QuantityCodec.vocabulary({ volume: { L: -3, l: -3 } }), {
          write: "fraction",
          read: { anyCase: true }
        })
      )
    )
  })

  it("reads a compound amount as the exact sum of its parts in the last unit", () => {
    const codec = read({ compound: true })
    strictEqual(text("1 km 200 m", codec), "1200 m")
    strictEqual(text("1 km 2 m 5 cm", codec), "1002.05 m")
    strictEqual(text("-1 km 200 m", codec), "-1200 m")
    strictEqual(text("-0 km 200 m", codec), "-200 m")
    strictEqual(text("1.5 km 20 m", codec), "1520 m")
    strictEqual(text("12 km", codec), "12000 m")
    for (const bad of ["200 m 1 km", "1 m 2 m", "1 km 2 EUR", "1 km 200"]) {
      assertTrue(Result.isFailure(QuantityCodec.decode(bad, codec)), bad)
    }
    assertTrue(Result.isFailure(QuantityCodec.decode("1 km 200 m", read({}))))
  })

  it("agrees with sums of the parts", () => {
    const codec = read({ compound: true })
    const km = fc.integer({ min: -1000, max: 1000 })
    const m = fc.integer({ min: 0, max: 999 })
    fc.assert(
      fc.property(km, m, (a, b) => {
        const read = Result.getOrThrow(QuantityCodec.decode(`${a} km ${b} m`, codec))
        const sign = a < 0 ? -1 : 1
        const expected = QuantityCodec.decodeUnsafe(`${a * 1000 + sign * b} m`, Lengths)
        assertTrue(Equal.equals(read, expected))
      })
    )
  })
})
