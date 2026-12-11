import { describe, it } from "@effect/vitest"
import { assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils"
import {
  Dimension,
  Quantity,
  QuantityCodec,
  QuantityCompiler,
  QuantityPoint,
  QuantitySI,
  QuantityUnit
} from "@lescommitters/effect-quantity"
import { BigDecimal, Duration, Equal, Result } from "effect"
import * as fc from "fast-check"
import { assertUndefined, defined } from "./utils/outcome.ts"

const u = QuantitySI.units
const { divide: div, multiply: mul, pow } = QuantityUnit
const read = (text: string) => QuantityCodec.decodeUnsafe(text, QuantitySI.vocabulary)
// The same factor of one dimension, whatever kind each names (a product names none)
const equal = (a: QuantityUnit.Unit, b: QuantityUnit.Unit) =>
  assertTrue(
    QuantityUnit.Equivalence(QuantityUnit.withKind(a, undefined), QuantityUnit.withKind(b, undefined)),
    `${QuantityUnit.format(a)} ≠ ${QuantityUnit.format(b)}`
  )

describe("QuantitySI", () => {
  it("names derived units consistently with their definitions", () => {
    equal(u.N, div(mul(u.kg, u.m), pow(u.s, 2)))
    equal(u.J, mul(u.N, u.m))
    equal(u.W, div(u.J, u.s))
    equal(u.Pa, div(u.N, pow(u.m, 2)))
    equal(u.C, mul(u.A, u.s))
    equal(u.V, div(u.W, u.A))
    equal(u["Ω"], div(u.V, u.A))
    equal(u.Hz, QuantityUnit.invert(u.s))
    equal(u.L, pow(QuantityUnit.make(u.m.dimension, -1), 3))
    equal(u.ha, pow(QuantityUnit.make(u.m.dimension, 2), 2))
    equal(u.kWh, mul(u.kW, u.h))
    equal(u.Wh, mul(u.W, u.h))
    equal(u.bar, QuantityUnit.make(u.Pa.dimension, 5))
    equal(u.F, div(u.C, u.V))
    equal(u.S, QuantityUnit.invert(u["Ω"]))
    equal(u.Wb, mul(u.V, u.s))
    equal(u.T, div(u.Wb, pow(u.m, 2)))
    equal(u.H, div(u.Wb, u.A))
    equal(u.lx, div(u.lm, pow(u.m, 2)))
    equal(u.Gy, div(u.J, u.kg))
    // one unit each, of two kinds (VIM 1.2): never added, subtracted or compared
    equal(u.Sv, u.Gy)
    equal(u.Bq, u.Hz)
    assertTrue(!QuantityUnit.Equivalence(u.Sv, u.Gy) && !QuantityUnit.Equivalence(u.Bq, u.Hz))
    assertTrue(u.Gy.kind === "absorbed dose" && u.Sv.kind === "dose equivalent" && u.J.kind === "energy")
    assertTrue(read("1 N·m").unit.kind === "moment of force" && div(u.J, u.kg).kind === undefined)
    equal(u.kat, div(QuantityUnit.make(u.mmol.dimension), u.s))
  })

  it("does not name the number 1: plain numbers are written without a unit", () => {
    strictEqual(
      Result.getOrThrow(
        QuantityCodec.encode(read("0.5"), QuantityCodec.codec(QuantitySI.vocabulary, { write: "fraction" }))
      ),
      "0.5"
    )
    assertTrue(Result.isFailure(QuantityCodec.decode("1 rad", QuantitySI.vocabulary)))
  })

  it("defines the non-SI units by their exact legal values", () => {
    const exactly = (symbol: string, text: string) => assertTrue(Equal.equals(read(`1 ${symbol}`), read(text)), symbol)
    exactly("in", "2.54 cm")
    exactly("ft", "12 in")
    exactly("yd", "3 ft")
    exactly("mi", "1760 yd")
    exactly("nmi", "1852 m")
    exactly("lb", "0.45359237 kg")
    exactly("lb", "16 oz")
    exactly("d", "24 h")
    exactly("h", "60 min")
    exactly("kWh", "3.6 MJ")
    exactly("L", "1000 mL")
    exactly("t", "1000 kg")
  })

  it("reads back every symbol it writes", () => {
    const symbols = Object.keys(u)
    const decimal = fc.tuple(fc.bigInt({ min: -(10n ** 9n), max: 10n ** 9n }), fc.integer({ min: 0, max: 4 }))
      .map(([digits, scale]) => BigDecimal.make(digits, scale))
    fc.assert(fc.property(decimal, fc.constantFrom(...symbols), (amount, symbol) => {
      const q = read(`${BigDecimal.format(amount)} ${symbol}`)
      strictEqual(QuantityUnit.format(q.unit), QuantityUnit.format((u as Record<string, QuantityUnit.Unit>)[symbol]))
      assertTrue(
        Equal.equals(
          QuantityCodec.decodeUnsafe(
            Result.getOrThrow(
              QuantityCodec.encode(q, QuantityCodec.codec(QuantitySI.vocabulary, { write: "fraction" }))
            ),
            QuantitySI.vocabulary
          ),
          q
        )
      )
    }))
  })

  it("converts Durations exactly, both ways", () => {
    fc.assert(fc.property(fc.bigInt({ min: -(10n ** 18n), max: 10n ** 18n }), (nanos) => {
      const duration = Duration.nanos(nanos)
      const time = defined(QuantitySI.fromDuration(duration))
      assertTrue(Equal.equals(time, Quantity.make(BigDecimal.make(nanos, 9), u.s)))
      assertTrue(Duration.equals(defined(QuantitySI.toDuration(time)), duration))
    }))
    assertUndefined(QuantitySI.fromDuration(Duration.infinity))
    // a third of a second is no whole number of nanoseconds
    assertUndefined(
      QuantitySI.toDuration(
        Quantity.make(
          BigDecimal.fromBigInt(1n),
          div(u.s, defined(QuantityUnit.define(Quantity.make(BigDecimal.fromBigInt(3n), QuantityUnit.one))))
        )
      )
    )
    assertUndefined(QuantitySI.toDuration(Quantity.make(BigDecimal.fromStringUnsafe("0.5"), u.ns)))
    assertTrue(
      Duration.equals(
        defined(QuantitySI.toDuration(Quantity.make(BigDecimal.fromBigInt(2n), u.h))),
        Duration.hours(2)
      )
    )
  })

  it("puts the temperature scales at their fixed points", () => {
    const c = (s: string) => QuantityPoint.makeUnsafe(BigDecimal.fromStringUnsafe(s), QuantitySI.celsius)
    const f = (s: string) => QuantityPoint.makeUnsafe(BigDecimal.fromStringUnsafe(s), QuantitySI.fahrenheit)
    assertTrue(Equal.equals(c("0"), f("32")))
    assertTrue(Equal.equals(c("100"), f("212")))
    assertTrue(Equal.equals(c("-40"), f("-40")))
    assertTrue(Equal.equals(c("-273.15"), QuantityPoint.makeUnsafe(BigDecimal.fromBigInt(0n), QuantitySI.kelvin)))
    assertTrue(
      Quantity.equals(QuantityPoint.difference(c("30"), f("68")), read("10 K") as Quantity.Quantity<{ readonly K: 1 }>)
    )
  })

  it("bounds every temperature scale below by absolute zero (quantity-spec D52, D61)", () => {
    // thermodynamic temperature is never negative: a point below 0 K is none of these scales
    const below = (amount: string, scale: QuantityPoint.Scale<{ readonly K: 1 }>) =>
      QuantityPoint.make(BigDecimal.fromStringUnsafe(amount), scale) as unknown
    strictEqual(below("-300", QuantitySI.celsius), "out-of-domain")
    strictEqual(below("-1", QuantitySI.kelvin), "out-of-domain")
    strictEqual(below("-500", QuantitySI.fahrenheit), "out-of-domain")
    // absolute zero itself is a point of each
    for (
      const [amount, scale] of [["-273.15", QuantitySI.celsius], ["0", QuantitySI.kelvin], [
        "-459.67",
        QuantitySI.fahrenheit
      ]] as const
    ) {
      assertTrue(QuantityPoint.isPoint(below(amount, scale)))
    }
  })
})

describe("QuantitySI compacting", () => {
  it("chooses by the value only, a power of ten of the base unit, and never changes the value", () => {
    const symbols = Object.keys(u)
    const decimal = fc.tuple(fc.bigInt({ min: 1n, max: 10n ** 12n }), fc.integer({ min: 0, max: 6 }))
      .map(([digits, scale]) => BigDecimal.make(digits, scale))
    fc.assert(fc.property(decimal, fc.constantFrom(...symbols), (amount, symbol) => {
      const q = read(`${BigDecimal.format(amount)} ${symbol}`)
      const compact = Quantity.toCompact(q, QuantitySI.vocabulary)
      assertTrue(Equal.equals(compact, q))
      // the value only (quantity-spec D65): the same unit from the value held in its base unit
      strictEqual(
        QuantityUnit.format(Quantity.toCompact(Quantity.normalize(q), QuantitySI.vocabulary).unit),
        QuantityUnit.format(compact.unit)
      )
      assertTrue(
        Result.isSuccess(
          QuantityCodec.encode(compact, QuantityCodec.codec(QuantitySI.vocabulary, { write: "fraction" }))
        )
      )
    }))
    for (const text of ["1609.344 m", "5280 ft"]) {
      const compact = Quantity.toCompact(read(text), QuantitySI.vocabulary)
      assertTrue(QuantityUnit.Equivalence(compact.unit, u.km), text)
      strictEqual(BigDecimal.format(compact.amount), "1.609344")
    }
  })
})

describe("Quantity.decompose", () => {
  const { h, min, s, ft } = u
  const inch = u.in
  it("splits into whole parts and an exact rest that sum back to the quantity, each with its sign", () => {
    const decimal = fc.tuple(fc.bigInt({ min: -(10n ** 9n), max: 10n ** 9n }), fc.integer({ min: 0, max: 4 }))
      .map(([digits, scale]) => BigDecimal.make(digits, scale))
    fc.assert(fc.property(decimal, (amount) => {
      const q = Quantity.make(amount, s)
      const parts = defined(Quantity.decompose(q, [h, min, s]))
      assertTrue(Equal.equals(Quantity.sumAll(parts), q))
      for (const [i, part] of parts.entries()) {
        const sign = Quantity.sign(part)
        assertTrue(sign === 0 || sign === Quantity.sign(q))
        if (i < parts.length - 1) assertTrue(BigDecimal.isInteger(part.amount))
      }
    }))
  })
  it("reads feet and inches, refuses units that do not decrease or an inexact rest", () => {
    const parts = defined(Quantity.decompose(Quantity.make(BigDecimal.fromBigInt(70n), inch), [ft, inch]))
    // each part written in its unit, named by a codec (a codec writes values: quantity-spec D78)
    const inFeet = QuantityCodec.codec(QuantitySI.vocabulary, { write: "fraction", unit: { m: "ft" } })
    const inInches = QuantityCodec.codec(QuantitySI.vocabulary, { write: "fraction", unit: { m: "in" } })
    deepStrictEqual(
      [
        Result.getOrThrow(QuantityCodec.encode(parts[0], inFeet)),
        Result.getOrThrow(QuantityCodec.encode(parts[1], inInches))
      ],
      ["5 ft", "10 in"]
    )
    assertTrue(!Quantity.isDefined(Quantity.decompose(Quantity.make(BigDecimal.fromBigInt(70n), inch), [inch, ft])))
    assertTrue(!Quantity.isDefined(Quantity.decompose(Quantity.make(BigDecimal.fromBigInt(1n), u.m), [ft, inch]))) // 1 m is 3 ft and 428/127 in
  })

  it("writes a unit read as powers, products or quotients of symbols in that unit, in every layout", () => {
    const codecs = {
      plain: {},
      fr: QuantityCodec.notations.fr,
      before: { ...QuantityCodec.notations.en, position: "before" },
      parentheses: { negative: "parentheses" },
      tight: { space: "" },
      fractionsBefore: { ...QuantityCodec.notations.de, position: "before", negative: "parentheses" },
      fractionsBase: {
        ...QuantityCodec.notations.de,
        position: "before",
        negative: "parentheses",
        unit: "base"
      },
      base: { unit: "base" },
      kmh: { unit: { "m·s^-1": "km/h" } },
      cents: { write: { scale: 2, mode: "half-even" } }
    } as const
    // input, then the text each codec writes; exactly (D79): a fraction where the unit chosen has no finite decimal
    const cases: ReadonlyArray<readonly [string, { readonly [K in keyof typeof codecs]?: string }]> = [
      ["5 km/h^2", {
        plain: "5 km/h^2",
        before: "km/h^2 5",
        tight: "5km/h^2",
        fractionsBefore: "km/h^2 5",
        base: "1/2592 m·s^-2",
        cents: "5.00 km/h^2"
      }],
      ["5 km/h²", { plain: "5 km/h^2" }],
      ["-5 km/h^2", {
        plain: "-5 km/h^2",
        before: "-km/h^2 5",
        parentheses: "(5 km/h^2)",
        fractionsBefore: "(km/h^2 5)"
      }],
      ["1234567.5 km/h", {
        plain: "1234567.5 km/h",
        fr: "1\u202F234\u202F567,5 km/h",
        before: "km/h 1,234,567.5",
        fractionsBefore: "km/h 1.234.567,5",
        base: "4115225/12 m·s^-1"
      }],
      ["0.5 mi/h", { plain: "0.5 mi/h", base: "0.22352 m·s^-1", kmh: "0.804672 km/h" }],
      ["60 km/min", { plain: "60 km/min", base: "1000 m·s^-1", kmh: "3600 km/h" }],
      ["3 km^2", { plain: "3 km^2", base: "3000000 m^2" }],
      ["1 km^3", { plain: "1 km^3", base: "1000000000 m^3" }],
      ["2.5 mol/L", { plain: "2.5 mol/L", fr: "2,5 mol/L", base: "2500 m^-3·mol" }],
      ["1 ft/s^2", { plain: "1 ft/s^2", base: "0.3048 m·s^-2" }],
      ["1 ft^3/min", { plain: "1 ft^3/min", base: "0.0004719474432 m^3·s^-1" }],
      ["1 ha/h", { plain: "1 ha/h", base: "25/9 m^2·s^-1" }],
      // a value of no kind in a text naming none (quantity-spec D88): not `Hz`, which names frequency
      ["1 h^-1", { plain: "1 h^-1", base: "1/3600 s^-1" }],
      // a unit preferred is written as the codec names it; the base unit by its plainest name: a symbol of the unit
      // itself first, never two symbols of one dimension (`4 m`, not `4 J/N`)
      ["7 N/mm^2", { plain: "7 N/mm^2", base: "7000000 Pa" }],
      ["9.81 kg·m/s^2", { plain: "9.81 kg·m/s^2", base: "9.81 N" }],
      ["4 J/N", { plain: "4 J/N", base: "4 m" }],
      // the base unit named by a symbol of its own (quantity-spec TW23, D65): `43200 N`
      ["12 kWh/km", { plain: "12 kWh/km", base: "43200 N" }],
      // a coherent base unit with no symbol keeps its normal form
      ["1 m/s^2", { plain: "1 m/s^2", base: "1 m·s^-2" }],
      ["2 W/m^2", { plain: "2 W/m^2", base: "2 kg·s^-3" }],
      ["25 m·s^-1", { plain: "25 m·s^-1", kmh: "90 km/h" }],
      ["5 km/L", { plain: "5 km/L", base: "5000000 m^-2" }],
      ["5 hPa/kg", { plain: "5 hPa/kg" }],
      ["5 kV/µF", { plain: "5 kV/µF", base: "5000000000 A^-3·kg^2·m^4·s^-7" }],
      ["5 g/cm^3", { plain: "5 g/cm^3", base: "5000 kg·m^-3" }],
      // no finite decimal and two symbols of one dimension: an exact fraction, after the unit too
      ["1 yd^-1·m^-2", { plain: "1 yd^-1·m^-2", base: "1250/1143 m^-3", fractionsBase: "m^-3 1250/1143" }],
      ["-1 yd^-1·m^-2", { fractionsBase: "(m^-3 1250/1143)" }]
    ]
    for (const [name, options] of Object.entries(codecs)) {
      for (const [input, expected] of cases) {
        if (!Object.hasOwn(expected, name)) continue
        const written = expected[name as keyof typeof codecs]!
        const x = read(input)
        // a codec writes values (quantity-spec D78): one choosing no unit prefers the unit read, named its plainest
        const unit = "unit" in options
          ? {}
          : {
            unit: {
              [Dimension.format(x.unit.dimension) || "1"]: input.slice(input.indexOf(" ") + 1).replace("²", "^2")
            }
          }
        const plain = QuantityCodec.codec(
          QuantitySI.vocabulary,
          { write: "fraction", ...options, ...unit } as QuantityCodec.CodecOptions
        )
        const compiled = QuantityCodec.codec(
          QuantitySI.vocabulary,
          { write: "fraction", ...options, ...unit } as QuantityCodec.CodecOptions
        )
        QuantityCompiler.compile(compiled)
        for (const codec of [plain, compiled]) {
          const result = QuantityCodec.encode(x, codec)
          strictEqual(Result.getOrThrow(result), written, `${input} (${name})`)
          assertTrue(Equal.equals(QuantityCodec.decodeUnsafe(written, codec), x), `${written} (${name}) reads back`)
        }
      }
    }
  })
})
