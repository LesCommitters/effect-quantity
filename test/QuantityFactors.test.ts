import { describe, it } from "@effect/vitest"
import { assertFalse, assertTrue, strictEqual } from "@effect/vitest/utils"
import {
  Dimension,
  Quantity,
  QuantityCodec,
  QuantitySchema,
  QuantitySI,
  QuantityUnit
} from "@lescommitters/effect-quantity"
import { BigDecimal, Equal, Option, Result, Schema } from "effect"
import * as fc from "fast-check"
import { assertUndefined, defined } from "./utils/outcome.ts"

// Exact rationals: the oracle
type Rational = readonly [bigint, bigint]
const gcd = (a: bigint, b: bigint): bigint => {
  a = a < 0n ? -a : a
  b = b < 0n ? -b : b
  while (b !== 0n) [a, b] = [b, a % b]
  return a
}
const reduce = ([n, d]: Rational): Rational => {
  const g = gcd(n, d) || 1n
  return [n / g, d / g]
}
const cmp = ([a, b]: Rational, [c, d]: Rational) => Math.sign(Number(a * d - c * b))
const ten = (k: number): Rational => k >= 0 ? [10n ** BigInt(k), 1n] : [1n, 10n ** BigInt(-k)]
const mul = ([a, b]: Rational, [c, d]: Rational): Rational => reduce([a * c, b * d])
const factor = (u: QuantityUnit.Unit): Rational => mul([u.numerator, u.denominator], ten(u.exponent))
// The value of a quantity in its dimension's base unit
const value = (q: Quantity.Quantity): Rational => mul(mul([q.amount.value, 1n], ten(-q.amount.scale)), factor(q.unit))
// Whether a rational has a finite decimal
const terminates = ([, d]: Rational) => {
  let q = reduce([1n, d])[1]
  while (q % 2n === 0n) q /= 2n
  while (q % 5n === 0n) q /= 5n
  return q === 1n
}

const define = <D extends Dimension.Exponents>(amount: string, unit: QuantityUnit.Unit<D>) =>
  defined(QuantityUnit.define(Quantity.make(BigDecimal.fromStringUnsafe(amount), unit)))
const m = QuantityUnit.make(Dimension.make("m"))
const s = QuantityUnit.make(Dimension.make("s"))
const km = QuantityUnit.make(Dimension.make("m"), 3)
const mi = define("1609.344", m)
const ft = define("0.3048", m)
const inch = define("0.0254", m)
// a third of a metre: the inverse of 3 per metre
const third = QuantityUnit.invert(define("3", QuantityUnit.invert(m)))
const minute = define("60", s)
const hour = define("3600", s)
const kmh = QuantityUnit.divide(km, hour)
const ms = QuantityUnit.divide(m, s)

const lengthUnits = [m, km, mi, ft, inch, third, QuantityUnit.invert(QuantityUnit.invert(define("1", m)))]
const decimal = fc.tuple(fc.bigInt({ min: -(10n ** 9n), max: 10n ** 9n }), fc.integer({ min: 0, max: 4 }))
  .map(([digits, scale]) => BigDecimal.make(digits, scale))
const length = fc.tuple(decimal, fc.constantFrom(...lengthUnits)).map(([a, u]) => Quantity.make(a, u))
const positiveLength = fc.tuple(
  fc.bigInt({ min: 1n, max: 10n ** 9n }),
  fc.integer({ min: 0, max: 4 }),
  fc.constantFrom(...lengthUnits)
)
  .map(([digits, scale, u]) => Quantity.make(BigDecimal.make(digits, scale), u))
// Any factor: a positive rational times a power of ten, on metres
const unit = fc.tuple(
  fc.bigInt({ min: 1n, max: 10n ** 6n }),
  fc.bigInt({ min: 1n, max: 10n ** 4n }),
  fc.integer({ min: -4, max: 4 })
)
  .map(([n, d, scale]) =>
    QuantityUnit.divide(
      defined(QuantityUnit.define(Quantity.make(BigDecimal.make(n, -scale), m))),
      defined(QuantityUnit.define(Quantity.make(BigDecimal.fromBigInt(d), QuantityUnit.one)))
    )
  )
const mode = fc.constantFrom<BigDecimal.RoundingMode>("floor", "ceil", "half-even", "half-ceil", "to-zero", "from-zero")

describe("Quantity units with factors", () => {
  it("defines units by positive quantities only", () => {
    assertUndefined(QuantityUnit.define(Quantity.make(BigDecimal.fromBigInt(0n), m)))
    assertUndefined(QuantityUnit.define(Quantity.make(BigDecimal.fromBigInt(-1n), m)))
    // the same factor is the same unit, however it was reached
    assertTrue(QuantityUnit.Equivalence(define("1000", m), km))
    assertTrue(QuantityUnit.Equivalence(define("1", m), m))
    assertTrue(QuantityUnit.Equivalence(QuantityUnit.divide(define("1000", m), define("3600", s)), kmh))
    strictEqual(QuantityUnit.format(mi), "m×1609.344")
    strictEqual(QuantityUnit.format(kmh), "m·s^-1×5/18")
  })

  it("equality, hash and order follow the exact value", () => {
    fc.assert(fc.property(length, length, (x, y) => {
      const c = cmp(value(x), value(y))
      strictEqual(Quantity.equals(x, y), c === 0)
      strictEqual(Quantity.Order(x, y), c)
      if (c === 0) strictEqual(Quantity.hash(x), Quantity.hash(y))
    }))
    // equal values in different units
    const oneMile = Quantity.make(BigDecimal.fromBigInt(1n), mi)
    const inMetres = Quantity.make(BigDecimal.fromStringUnsafe("1609.344"), m)
    const inInches = Quantity.make(BigDecimal.fromBigInt(63360n), inch)
    assertTrue(Equal.equals(oneMile, inMetres) && Equal.equals(oneMile, inInches))
    strictEqual(Quantity.hash(oneMile), Quantity.hash(inInches))
    const speed = Quantity.make(BigDecimal.fromBigInt(36n), kmh)
    assertTrue(Equal.equals(speed, Quantity.make(BigDecimal.fromBigInt(10n), ms)))
  })

  it("sums exactly, in the first unit when the other converts into it exactly", () => {
    fc.assert(fc.property(length, length, (x, y) => {
      const sum = Quantity.sum(x, y)
      strictEqual(cmp(value(sum), reduce([...addR(value(x), value(y))])), 0)
      const difference = Quantity.subtract(x, y)
      strictEqual(cmp(value(difference), addR(value(x), mul(value(y), [-1n, 1n]))), 0)
      // the first operand's unit whenever every amount of the second's converts into it exactly
      if (terminates(reduce([factor(y.unit)[0] * factor(x.unit)[1], factor(y.unit)[1] * factor(x.unit)[0]]))) {
        assertTrue(QuantityUnit.Equivalence(sum.unit, x.unit))
      }
      // the unit depends on the units only, not on the amounts
      const ones = Quantity.sum(
        Quantity.make(BigDecimal.fromBigInt(1n), x.unit),
        Quantity.make(BigDecimal.fromBigInt(1n), y.unit)
      )
      assertTrue(QuantityUnit.Equivalence(sum.unit, ones.unit))
    }))
    const sum = Quantity.sum(
      Quantity.make(BigDecimal.fromBigInt(1n), mi),
      Quantity.make(BigDecimal.fromBigInt(1n), third)
    )
    // neither converts into the other for every amount: a unit dividing both
    strictEqual(cmp(value(sum), addR([1609344n, 1000n], [1n, 3n])), 0)
  })

  it("converts exactly or not at all", () => {
    fc.assert(fc.property(length, fc.constantFrom(...lengthUnits), (x, unit) => {
      const converted = Quantity.convert(x, unit)
      const amount = mul(value(x), reduce([factor(unit)[1], factor(unit)[0]]))
      strictEqual(Quantity.isDefined(converted), terminates(amount))
      if (Quantity.isDefined(converted)) {
        assertTrue(QuantityUnit.Equivalence(converted.unit, unit))
        strictEqual(cmp(value(converted), value(x)), 0)
      }
    }))
    const one = Quantity.make(BigDecimal.fromBigInt(1n), minute)
    assertUndefined(Quantity.convert(one, hour))
    assertTrue(Quantity.isDefined(Quantity.convert(Quantity.make(BigDecimal.fromBigInt(90n), minute), hour)))
  })

  it("converts with explicit rounding, within one step", () => {
    fc.assert(fc.property(length, fc.constantFrom(...lengthUnits), mode, (x, unit, mode) => {
      const rounded = Quantity.convertRounded(x, unit, { scale: 2, mode }) as Quantity.Quantity<any>
      strictEqual(rounded.amount.scale, 2)
      const error = addR(value(rounded), mul(value(x), [-1n, 1n]))
      const step = mul(factor(unit), [1n, 100n])
      assertTrue(cmp(abs(error), step) < 0)
      if (mode === "floor") assertTrue(cmp(value(rounded), value(x)) <= 0)
      if (mode === "ceil") assertTrue(cmp(value(rounded), value(x)) >= 0)
      const exact = Quantity.convert(x, unit)
      if (Quantity.isDefined(exact) && exact.amount.scale <= 2) assertTrue(Quantity.equals(rounded, exact))
    }))
  })

  it("normalizes to one canonical form per value", () => {
    fc.assert(fc.property(length, length, (x, y) => {
      const nx = Quantity.normalize(x)
      assertTrue(Quantity.equals(nx, x))
      if (Quantity.equals(x, y)) {
        const ny = Quantity.normalize(y)
        assertTrue(QuantityUnit.Equivalence(nx.unit, ny.unit))
        assertTrue(BigDecimal.equals(nx.amount, ny.amount) && nx.amount.scale === ny.amount.scale)
      }
    }))
    // a value with a finite decimal in the base unit is normalized to the base unit
    const n = Quantity.normalize(Quantity.make(BigDecimal.fromBigInt(2n), mi))
    assertTrue(QuantityUnit.Equivalence(n.unit, m))
    strictEqual(Quantity.format(n), "3218.688 m")
  })

  it("defines a unit whose one is the defining quantity", () => {
    fc.assert(fc.property(positiveLength, (q) => {
      const unit = defined(QuantityUnit.define(q))
      assertTrue(Quantity.equals(Quantity.make(BigDecimal.fromBigInt(1n), unit), q))
      strictEqual(cmp(factor(unit), value(q)), 0)
    }))
    fc.assert(fc.property(length, (q) => {
      strictEqual(Quantity.isDefined(QuantityUnit.define(q)), q.amount.value > 0n)
    }))
  })

  it("unit algebra is the algebra of the factors, and equal factors are one unit", () => {
    fc.assert(fc.property(unit, unit, fc.integer({ min: -3, max: 3 }), (x, y, n) => {
      strictEqual(cmp(factor(QuantityUnit.multiply(x, y)), mul(factor(x), factor(y))), 0)
      strictEqual(cmp(factor(QuantityUnit.divide(x, y)), mul(factor(x), reduce([factor(y)[1], factor(y)[0]]))), 0)
      const power = QuantityUnit.pow(x, n as 0)
      const expected = n >= 0
        ? reduce([factor(x)[0] ** BigInt(n), factor(x)[1] ** BigInt(n)])
        : reduce([factor(x)[1] ** BigInt(-n), factor(x)[0] ** BigInt(-n)])
      strictEqual(cmp(factor(power), expected), 0)
      // the same factor reached two ways: the same unit, with the same text
      const a = QuantityUnit.multiply(x, y)
      const b = QuantityUnit.invert(QuantityUnit.multiply(QuantityUnit.invert(y), QuantityUnit.invert(x)))
      assertTrue(QuantityUnit.Equivalence(a, b))
      strictEqual(QuantityUnit.format(a), QuantityUnit.format(b))
      strictEqual(QuantityUnit.Equivalence(x, y), cmp(factor(x), factor(y)) === 0)
    }))
  })

  it("round-trips any unit with a factor through JSON", () => {
    const codec = Schema.toCodecJson(QuantitySchema.Quantity)
    fc.assert(fc.property(decimal, unit, (amount, unit) => {
      const q = Quantity.make(amount, unit)
      const back = Schema.decodeUnknownSync(codec)(JSON.parse(JSON.stringify(Schema.encodeSync(codec)(q))))
      assertTrue(QuantityUnit.Equivalence(back.unit, unit))
      assertTrue(Quantity.equals(back, q))
    }))
    const json = Schema.encodeSync(codec)(Quantity.make(BigDecimal.fromBigInt(1n), kmh)) as { readonly factor: string }
    strictEqual(json.factor, "5/18")
    assertFalse("factor" in (Schema.encodeSync(codec)(Quantity.make(BigDecimal.fromBigInt(1n), km)) as object))
    assertFalse(
      Option.isSome(Schema.decodeUnknownOption(codec)({ amount: "1", dimension: "m", scale: 0, factor: "0" }))
    )
  })

  it("multiplies and divides units with their factors", () => {
    const distance = Quantity.make(BigDecimal.fromBigInt(90n), km)
    const time = Quantity.make(BigDecimal.fromStringUnsafe("1.5"), hour)
    const speed = Quantity.divide(distance, time)
    assertTrue(Quantity.isDefined(speed))
    if (Quantity.isDefined(speed)) {
      assertTrue(Quantity.equals(speed, Quantity.make(BigDecimal.fromBigInt(60n), kmh)))
      assertFalse(Quantity.isDefined(Quantity.convert(speed, ms)))
    }
  })
})

const addR = ([a, b]: Rational, [c, d]: Rational): Rational => reduce([a * d + c * b, b * d])
const abs = ([a, b]: Rational): Rational => [a < 0n ? -a : a, b]

describe("Quantity vocabularies with factors", () => {
  const Travel = QuantityCodec.vocabulary({
    m: { km: 3, mi: "1609.344", ft: "0.3048" },
    s: { min: "60", h: "3600" },
    "1": { third: "1/3" }
  })

  it("reads and writes units with factors exactly", () => {
    const exactly = QuantityCodec.codec(Travel, { write: "fraction" })
    fc.assert(fc.property(decimal, fc.constantFrom("m", "km", "mi", "ft", "min", "h", "third"), (amount, token) => {
      const text = `${BigDecimal.format(amount)} ${token}`
      const q = QuantityCodec.decodeUnsafe(text, Travel)
      // written from its value (an exact fraction when it has no finite decimal), read back to an equal value
      const written = QuantityCodec.encode(q, exactly)
      assertTrue(written._tag === "Success")
      if (written._tag === "Success") {
        assertTrue(Quantity.equals(QuantityCodec.decodeUnsafe(written.success, exactly), q))
      }
    }))
    assertTrue(
      Quantity.equals(QuantityCodec.decodeUnsafe("1 mi", Travel), QuantityCodec.decodeUnsafe("5280 ft", Travel))
    )
  })

  it("writes exactly, or rounds as the codec states (D79)", () => {
    const minute = QuantityCodec.decodeUnsafe("1 min", Travel)
    const inHours = QuantityCodec.codec(Travel, { write: "fraction", unit: { s: "h" } })
    strictEqual(Result.getOrThrow(QuantityCodec.encode(minute, inHours)), "1/60 h")
    strictEqual(Result.getOrThrow(QuantityCodec.encode(QuantityCodec.decodeUnsafe("90 min", Travel), inHours)), "1.5 h")
    const rounded = QuantityCodec.codec(Travel, { unit: { s: "h" }, write: { scale: 3, mode: "half-even" } })
    strictEqual(Result.getOrThrow(QuantityCodec.encode(minute, rounded)), "0.017 h")
    // "unnecessary" rounds nothing: what a precision would round is refused
    const exactly = QuantityCodec.codec(Travel, { unit: { s: "h" }, write: { scale: 3, mode: "unnecessary" } })
    const refused = QuantityCodec.encode(minute, exactly)
    assertTrue(Result.isFailure(refused) && refused.failure.reason === "inexact")
    strictEqual(
      Result.getOrThrow(QuantityCodec.encode(QuantityCodec.decodeUnsafe("90 min", Travel), exactly)),
      "1.500 h"
    )
  })

  it("refuses factors that are not positive decimals or fractions", () => {
    for (const factor of ["0", "-1", "1e3", "1/0", "0/3", "1.", ".5", "abc"]) {
      assertTrue(Result.isFailure(QuantityCodec.makeVocabulary({ m: { x: factor } })))
    }
    // @ts-expect-error a factor that is not a positive decimal or fraction
    void (() => QuantityCodec.vocabulary({ m: { x: "-1" } }))
    // @ts-expect-error a factor that is not a positive decimal or fraction
    void (() => QuantityCodec.vocabulary({ m: { x: "1e3" } }))
  })
})

describe("Quantity fractions in text", () => {
  const Travel = QuantityCodec.vocabulary({ m: { km: 3, mi: "1609.344" }, s: { min: "60", h: "3600" } })
  const inHours = QuantityCodec.codec(Travel, { unit: { s: "h", m: "mi" }, write: "fraction" })
  const token = fc.constantFrom("m", "km", "mi", "s", "min", "h")
  const read = (text: string) => QuantityCodec.decodeUnsafe(text, Travel)

  it("writes any value exactly, as a fraction when it has no finite decimal, and reads it back", () => {
    fc.assert(fc.property(decimal, token, (amount, symbol) => {
      const q = read(`${BigDecimal.format(amount)} ${symbol}`)
      const written = QuantityCodec.encode(q, inHours)
      assertTrue(Result.isSuccess(written))
      if (Result.isSuccess(written)) {
        assertTrue(Quantity.equals(QuantityCodec.decodeUnsafe(written.success, inHours), q))
        // a fraction exactly when the unit written holds no finite decimal of the value
        const unit = Travel.units[["s", "min", "h"].includes(symbol) ? "h" : "mi"]
        strictEqual(written.success.includes("/"), Quantity.convert(q, unit as never) === "non-terminating")
      }
    }))
    strictEqual(Result.getOrThrow(QuantityCodec.encode(read("1 min"), inHours)), "1/60 h")
    strictEqual(Result.getOrThrow(QuantityCodec.encode(read("-10 min"), inHours)), "-1/6 h")
    strictEqual(Result.getOrThrow(QuantityCodec.encode(read("90 min"), inHours)), "1.5 h")
  })

  it("reads fractions only when asked, and exactly", () => {
    assertTrue(Quantity.equals(QuantityCodec.decodeUnsafe("1/60 h", inHours), read("1 min")))
    assertTrue(Quantity.equals(QuantityCodec.decodeUnsafe("5/2 km", inHours), read("2500 m")))
    const reader = QuantityCodec.decoder(Travel, { read: { fractions: true } })
    assertTrue(Quantity.equals(QuantityCodec.decodeUnsafe("1/3 h", reader), read("20 min")))
    assertTrue(Result.isFailure(QuantityCodec.decode("1/60 h", QuantityCodec.decoder(Travel, {}))))
    // a codec reads the fractions it writes, and only then: one rounding every dimension does not
    const rounding = QuantityCodec.codec(Travel, { write: { scale: 3, mode: "half-even" } })
    assertTrue(Result.isFailure(QuantityCodec.decode("1/60 h", rounding)))
    assertTrue(Result.isFailure(QuantityCodec.decode("1/0 h", inHours)))
    assertTrue(Result.isFailure(QuantityCodec.decode("1/2/3 h", inHours)))
  })
})

describe("Quantity vocabularies with derived dimensions", () => {
  const Physics = QuantityCodec.vocabulary({
    m: { km: 3 },
    kg: { g: -3 },
    s: { h: "3600" },
    "m^3": { L: -3, mL: -6 },
    "kg·m·s^-2": { N: 0, kN: 3 },
    "m·s^-1": { kmh: "5/18" }
  })
  const read = (text: string) => QuantityCodec.decodeUnsafe(text, Physics)

  it("reads symbols of derived dimensions as units of those dimensions", () => {
    assertTrue(Quantity.equals(read("2 L"), read("0.002 m^3")))
    assertTrue(Quantity.equals(read("1.5 kN"), read("1500 kg·m/s^2")))
    assertTrue(Quantity.equals(read("36 kmh"), read("10 m/s")))
    assertTrue(Quantity.equals(read("90 km/h"), read("25 m/s")))
    strictEqual(
      Result.getOrThrow(QuantityCodec.encode(read("2.5 L"), QuantityCodec.codec(Physics, { write: "fraction" }))),
      "0.0025 m^3"
    )
    strictEqual(
      Result.getOrThrow(
        QuantityCodec.encode(read("2.5 L"), QuantityCodec.codec(Physics, { write: "fraction", unit: { "m^3": "L" } }))
      ),
      "2.5 L"
    )
    // typed by the dimension parsed from the key
    const force: QuantityUnit.Unit<Dimension.Divide<{ readonly kg: 1; readonly m: 1 }, { readonly s: 2 }>> =
      Physics.units.N
    const volume: QuantityUnit.Unit<{ readonly m: 3 }> = Physics.units.L
    assertTrue(
      QuantityUnit.Equivalence(
        force,
        QuantityUnit.divide(
          QuantityUnit.multiply(Physics.units.kg, Physics.units.m),
          QuantityUnit.pow(Physics.units.s, 2)
        )
      )
    )
    assertTrue(QuantityUnit.Equivalence(volume, QuantityUnit.make(Dimension.pow(Dimension.make("m"), 3), -3)))
  })

  it("refuses derived keys not in normal form or with undeclared names", () => {
    assertTrue(Result.isFailure(QuantityCodec.makeVocabulary({ m: {}, kg: {}, "m·kg": { x: 0 } })))
    assertTrue(Result.isFailure(QuantityCodec.makeVocabulary({ m: {}, "m·s^-1": { x: 0 } })))
    // @ts-expect-error a derived dimension using an undeclared dimension
    void (() => QuantityCodec.vocabulary({ m: {}, "m·s^-1": { x: 0 } }))
  })
})

describe("Quantity compound amounts with factors", () => {
  const Imperial = QuantityCodec.vocabulary({
    m: { km: 3, yd: "0.9144", ft: "0.3048", in: "0.0254" },
    s: { h: "3600", min: "60" }
  })
  const compound = QuantityCodec.codec(Imperial, { write: "fraction", read: { compound: true } })
  const read = (text: string) => QuantityCodec.decodeUnsafe(text, Imperial)
  const units = ["km", "m", "yd", "ft", "in"] as const
  const value: Record<string, number> = { km: 1000, m: 1, yd: 0.9144, ft: 0.3048, in: 0.0254 }

  it("reads parts in decreasing units, ordered by their factors, as their exact sum", () => {
    fc.assert(
      fc.property(fc.constantFrom(...units), fc.constantFrom(...units), fc.nat(1000), fc.nat(1000), (a, b, x, y) => {
        const result = QuantityCodec.decode(`${x} ${a} ${y} ${b}`, compound)
        // decreasing units, and a later part less than one of the unit before (`1 h 70 min` is refused)
        strictEqual(Result.isSuccess(result), value[a] > value[b] && y * value[b] < value[a] - 1e-9)
        if (Result.isSuccess(result)) {
          const length = (text: string) => Result.getOrThrow(Quantity.refine(read(text), Dimension.make("m")))
          assertTrue(Quantity.equals(result.success, Quantity.sum(length(`${x} ${a}`), length(`${y} ${b}`))))
        }
      })
    )
    assertTrue(Quantity.equals(QuantityCodec.decodeUnsafe("5 ft 10 in", compound), read("70 in")))
    strictEqual(
      QuantityUnit.format(QuantityCodec.decodeUnsafe("5 ft 10 in", compound).unit),
      QuantityUnit.format(Imperial.units.in)
    )
    assertTrue(Quantity.equals(QuantityCodec.decodeUnsafe("-1 h 30 min", compound), read("-90 min")))
  })
})

describe("Quantity reads what people write, and nothing ambiguous", () => {
  const V = QuantityCodec.vocabulary({
    m: { km: 3, "µm": -6 },
    s: { min: "60", h: "3600" },
    kg: {},
    "kg·m^2·s^-3": { W: 0, kW: 3 }
  })
  // reading only: a codec writing fractions reads them, a decoder reads as it is told
  const lenient = QuantityCodec.decoder(V, {})
  const strict = QuantityCodec.decoder(V, { read: QuantityCodec.readings.strict })
  const fractions = QuantityCodec.codec(V, { write: "fraction" })
  const products = QuantityCodec.decoder(V, { read: { spaceProduct: true } })
  const ok = (text: string, codec: QuantityCodec.Decoder) => Result.isSuccess(QuantityCodec.decode(text, codec))
  const same = (a: string, b: string, codec: QuantityCodec.Decoder = fractions) =>
    assertTrue(Quantity.equals(QuantityCodec.decodeUnsafe(a, codec), QuantityCodec.decodeUnsafe(b, codec)))

  it("reads mixed numbers and fraction characters as exact fractions", () => {
    const characters: ReadonlyArray<readonly [string, number, number]> = [["½", 1, 2], ["⅓", 1, 3], ["¾", 3, 4], [
      "⅛",
      1,
      8
    ]]
    fc.assert(
      fc.property(
        fc.nat(1000),
        fc.integer({ min: 1, max: 99 }),
        fc.integer({ min: 2, max: 99 }),
        fc.constantFrom(...characters),
        (w, n, d, [c, cn, cd]) => {
          // a whole part before a proper fraction only (`10 000/3` grouped by spaces is no mixed number)
          if (n < d) same(`${w} ${n}/${d} h`, `${w * d + n}/${d} h`)
          else assertFalse(ok(`${w} ${n}/${d} h`, fractions), `${w} ${n}/${d} h`)
          same(`${w}${c} h`, `${w * cd + cn}/${cd} h`)
          same(`-${w}${c} h`, `-${w * cd + cn}/${cd} h`)
        }
      )
    )
    same("½ h", "30 min")
    // not read unless fractions are
    assertFalse(ok("1 1/2 h", lenient))
    assertFalse(ok("½ h", lenient))
    // `5 1/m` stays five per metre, not a mixed number
    same("5 1/m", "5 m^-1")
  })

  it("reads a space between units as their product, when asked", () => {
    const units = ["m", "km", "s", "h", "kg", "kW"] as const
    fc.assert(fc.property(fc.constantFrom(...units), fc.constantFrom(...units), fc.nat(1000), (a, b, x) => {
      fc.pre(a !== b)
      same(`${x} ${a} ${b}`, `${x} ${a}·${b}`, products)
      assertFalse(ok(`${x} ${a} ${b}`, lenient))
      assertFalse(ok(`${x} ${a} ${b}`, strict))
    }))
    same("9.81 m s^-2", "9.81 m/s^2", products)
    same("5 kW h", "18000 kW·s", products)
    // never a compound amount, nor a prefix apart from its unit
    assertFalse(ok("1 km 200 m", products))
    assertFalse(ok("1.5 k m", products))
  })

  it("reads the micro sign and the Greek mu alike, and an en dash as a minus", () => {
    same("5 μm", "5 µm", lenient)
    const micro = QuantityCodec.codec(V, { write: "fraction", unit: { m: "µm" } })
    strictEqual(Result.getOrThrow(QuantityCodec.encode(QuantityCodec.decodeUnsafe("5 μm", lenient), micro)), "5 µm")
    same("–5 m", "-5 m", lenient)
    assertFalse(ok("–5 m", strict))
  })

  it("reads a whole part only before a proper fraction: digits grouped by spaces are no mixed number", () => {
    const fr = QuantityCodec.codec(QuantitySI.vocabulary, { ...QuantityCodec.notations.fr, write: "fraction" })
    for (const input of ["10 000/3 m", "2 500/3 m", "1 5/3 m", "1 0/3 m"]) {
      assertTrue(Result.isFailure(QuantityCodec.decode(input, fr)), input)
    }
    assertTrue(
      Equal.equals(
        QuantityCodec.decodeUnsafe("1 1/2 m", fr),
        QuantityCodec.decodeUnsafe("1.5 m", QuantitySI.vocabulary)
      )
    )
    strictEqual(Quantity.format(QuantityCodec.decodeUnsafe("10000/3 m", fr)), "10000/3 m")
  })

  it("reads one fraction, its denominator alone: never decimals, groups, an exponent or a second fraction after it", () => {
    for (const notation of [QuantityCodec.notations.en, QuantityCodec.notations.fr, QuantityCodec.notations.de]) {
      const codec = QuantityCodec.codec(QuantitySI.vocabulary, { ...notation, write: "fraction" })
      for (
        const input of ["1/3.5 m", "1/3,5 m", "1/3 000 m", "1/3e2 m", "3 4/5 6/7 m", "1 2/3 4/5", "1/3¾ m", "1/3½ m"]
      ) {
        assertTrue(Result.isFailure(QuantityCodec.decode(input, codec)), input)
      }
      // a whole part before a fraction character, with or without a space
      for (const input of ["1 ½ m", "1½ m"]) {
        strictEqual(Quantity.format(QuantityCodec.decodeUnsafe(input, codec)), "1.5 m", input)
      }
    }
    const before = QuantityCodec.codec(QuantitySI.vocabulary, {
      write: "fraction",
      position: "before",
      read: { spaceProduct: true }
    })
    strictEqual(Quantity.format(QuantityCodec.decodeUnsafe("m 1 ⅓", before)), "4/3 m")
    // a unit on each side of the amount is refused, not read as a product
    for (const input of ["m 5 km", "m 3/4 km"]) assertTrue(Result.isFailure(QuantityCodec.decode(input, before)), input)
  })
})
