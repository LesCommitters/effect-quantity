import { describe, it } from "@effect/vitest"
import { assertTrue, strictEqual } from "@effect/vitest/utils"
import { Dimension, Quantity, QuantityPoint, QuantityUnit } from "@lescommitters/effect-quantity"
import { BigDecimal, Equal, Hash, pipe, Result } from "effect"
import * as fc from "fast-check"
import { defined } from "./utils/outcome.ts"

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
const add = ([a, b]: Rational, [c, d]: Rational): Rational => reduce([a * d + c * b, b * d])
const mul = ([a, b]: Rational, [c, d]: Rational): Rational => reduce([a * c, b * d])
const neg = ([a, b]: Rational): Rational => [-a, b]
const cmp = ([a, b]: Rational, [c, d]: Rational) => Math.sign(Number(a * d - c * b))
const ten = (k: number): Rational => k >= 0 ? [10n ** BigInt(k), 1n] : [1n, 10n ** BigInt(-k)]
const factor = (u: QuantityUnit.Unit): Rational => mul([u.numerator, u.denominator], ten(u.exponent))
const value = (q: Quantity.Quantity): Rational => mul(mul([q.amount.value, 1n], ten(-q.amount.scale)), factor(q.unit))
const terminates = ([, d]: Rational) => {
  let q = d < 0n ? -d : d
  while (q % 2n === 0n) q /= 2n
  while (q % 5n === 0n) q /= 5n
  return q === 1n
}
// The point's value from absolute zero, in kelvins
const absolute = (p: QuantityPoint.Point): Rational => add(value(p.offset), value(p.scale.origin))

const n = (s: string) => BigDecimal.fromStringUnsafe(s)
const K = QuantityUnit.make(Dimension.make("K"))
const define = (amount: string, unit: QuantityUnit.Unit<{ readonly K: 1 }>) =>
  defined(QuantityUnit.define(Quantity.make(n(amount), unit)))
const ninth = defined(QuantityUnit.define(Quantity.make(n("9"), QuantityUnit.one)))
const degreeF = QuantityUnit.divide(define("5", K), ninth)
const third = QuantityUnit.divide(K, defined(QuantityUnit.define(Quantity.make(n("3"), QuantityUnit.one))))
const kelvin = QuantityPoint.makeScale(K, Quantity.make(n("0"), K), "K")
const celsius = QuantityPoint.makeScale(K, Quantity.make(n("273.15"), K), "°C")
const fahrenheit = QuantityPoint.makeScale(degreeF, Quantity.make(n("459.67"), degreeF), "°F")
const rankine = QuantityPoint.makeScale(degreeF, Quantity.make(n("0"), degreeF), "°R")
const odd = QuantityPoint.makeScale(third, Quantity.make(n("-7"), K), "°X")
const scales = [kelvin, celsius, fahrenheit, rankine, odd]

const decimal = fc.tuple(fc.bigInt({ min: -(10n ** 9n), max: 10n ** 9n }), fc.integer({ min: 0, max: 3 }))
  .map(([digits, scale]) => BigDecimal.make(digits, scale))
// points on their scale: the SI scales have absolute zero as their lowest point
const point = fc.tuple(decimal, fc.constantFrom(...scales)).map(([a, s]) => QuantityPoint.make(a, s)).filter(
  Quantity.isDefined
)
const difference = fc.tuple(decimal, fc.constantFrom(K, degreeF, third)).map(([a, u]) => Quantity.make(a, u))

describe("QuantityPoint", () => {
  it("knows the fixed points of the temperature scales", () => {
    const c = (s: string) => QuantityPoint.makeUnsafe(n(s), celsius)
    const f = (s: string) => QuantityPoint.makeUnsafe(n(s), fahrenheit)
    assertTrue(Equal.equals(c("100"), f("212")))
    assertTrue(Equal.equals(c("-40"), f("-40")))
    assertTrue(Equal.equals(c("-273.15"), QuantityPoint.makeUnsafe(n("0"), kelvin)))
    strictEqual(Hash.hash(c("0")), Hash.hash(f("32")))
    // 100 °F is 340/9 °C: not held on Celsius, whose amounts are decimals, but written there exactly
    strictEqual(QuantityPoint.convert(f("100"), celsius) as unknown, "non-terminating")
    strictEqual(QuantityPoint.format(f("100"), celsius), "340/9 °C")
    strictEqual(
      QuantityPoint.format(defined(QuantityPoint.convertRounded(f("100"), celsius, { scale: 2, mode: "half-even" }))),
      "37.78 °C"
    )
    // 30 °C − 68 °F = 10 K, a quantity
    assertTrue(Quantity.equals(QuantityPoint.difference(c("30"), f("68")), Quantity.make(n("10"), K)))
    strictEqual(
      QuantityPoint.format(defined(QuantityPoint.translate(c("20"), Quantity.make(n("18"), degreeF)))),
      "30 °C"
    )
  })

  it("reads back every text it writes, on every scale", () => {
    // a writer writes only what its reader reads back (quantity-spec TW21): `p/q` coordinates included
    fc.assert(fc.property(point, fc.constantFrom(...scales), (p, scale) => {
      const read = QuantityPoint.parse(QuantityPoint.format(p, scale), scales)
      assertTrue(Result.isSuccess(read) && Equal.equals(read.success, p))
      if (Result.isSuccess(read)) strictEqual(read.success.scale, scale)
    }))
    const f = (s: string) => QuantityPoint.makeUnsafe(n(s), fahrenheit)
    assertTrue(Equal.equals(Result.getOrThrow(QuantityPoint.parse("340/9 °C", scales)), f("100")))
    // a text names one of the scales given, once, after its amount and one space; a point is above its lowest
    for (const text of ["20 °Q", "20°C", "20  °C", "°C", "20", "x °C", "1/0 °C", " 20 °C", "20 °C "]) {
      assertTrue(Result.isFailure(QuantityPoint.parse(text, scales)), text)
    }
  })

  it("differences, translations and order follow the exact points", () => {
    fc.assert(fc.property(point, point, difference, (p, q, d) => {
      strictEqual(cmp(value(QuantityPoint.difference(p, q)), add(absolute(p), neg(absolute(q)))), 0)
      strictEqual(cmp(absolute(defined(QuantityPoint.translate(p, d))), add(absolute(p), value(d))), 0)
      // q = p + (q − p)
      assertTrue(Equal.equals(defined(QuantityPoint.translate(p, QuantityPoint.difference(q, p))), q))
      strictEqual(QuantityPoint.Order(p, q), cmp(absolute(p), absolute(q)))
      strictEqual(Equal.equals(p, q), cmp(absolute(p), absolute(q)) === 0)
      if (Equal.equals(p, q)) strictEqual(Hash.hash(p), Hash.hash(q))
      // the comparisons are the order's, ties to the first
      const o = cmp(absolute(p), absolute(q))
      strictEqual(QuantityPoint.equals(p, q), o === 0)
      strictEqual(QuantityPoint.isLessThanOrEqualTo(p, q), o <= 0)
      strictEqual(QuantityPoint.isGreaterThanOrEqualTo(p, q), o >= 0)
      strictEqual(QuantityPoint.min(p, q), o <= 0 ? p : q)
      strictEqual(QuantityPoint.max(p, q), o >= 0 ? p : q)
    }))
  })

  it("between and clamp hold a point to a range, empty ranges refused", () => {
    fc.assert(fc.property(point, point, point, (p, lo, hi) => {
      const range = { minimum: lo, maximum: hi }
      const [a, l, h] = [absolute(p), absolute(lo), absolute(hi)]
      strictEqual(QuantityPoint.between(p, range), cmp(l, a) <= 0 && cmp(a, h) <= 0)
      const clamped = QuantityPoint.clamp(p, range)
      if (cmp(l, h) > 0) return strictEqual(clamped, "out-of-domain")
      strictEqual(clamped, cmp(a, l) < 0 ? lo : cmp(a, h) > 0 ? hi : p)
      strictEqual(pipe(p, QuantityPoint.clamp(range)), clamped)
    }))
  })

  it("converts exactly or not at all, and rounds only when asked", () => {
    fc.assert(fc.property(point, fc.constantFrom(...scales), (p, scale) => {
      const degrees = mul(
        add(absolute(p), neg(value(scale.origin))),
        reduce([factor(scale.unit)[1], factor(scale.unit)[0]])
      )
      const converted = QuantityPoint.convert(p, scale)
      strictEqual(Quantity.isDefined(converted), terminates(degrees))
      if (Quantity.isDefined(converted)) {
        assertTrue(Equal.equals(converted, p))
        assertTrue(converted.scale === scale)
        // written on a scale, a point is written as converted there
        strictEqual(QuantityPoint.format(p, scale), QuantityPoint.format(converted))
      }
      const rounded = defined(QuantityPoint.convertRounded(p, scale, { scale: 2, mode: "floor" }))
      const error = add(absolute(p), neg(absolute(rounded)))
      assertTrue(cmp(error, [0n, 1n]) >= 0 && cmp(error, mul(factor(scale.unit), [1n, 100n])) < 0)
    }))
  })

  it("never goes below a scale's lowest point", () => {
    const zero = { lowest: Quantity.make(n("0"), K) }
    const kelvin0 = QuantityPoint.makeScale(K, Quantity.make(n("0"), K), "K", zero)
    const celsius0 = QuantityPoint.makeScale(K, Quantity.make(n("273.15"), K), "°C", zero)
    const fahrenheit0 = QuantityPoint.makeScale(degreeF, Quantity.make(n("459.67"), degreeF), "°F", zero)
    strictEqual(QuantityPoint.make(n("-300"), celsius0) as unknown, "out-of-domain")
    strictEqual(QuantityPoint.make(n("-1"), kelvin0) as unknown, "out-of-domain")
    strictEqual(QuantityPoint.format(defined(QuantityPoint.make(n("-273.15"), celsius0))), "-273.15 °C")
    const absoluteZero = defined(QuantityPoint.make(n("0"), kelvin0))
    strictEqual(QuantityPoint.translate(absoluteZero, Quantity.make(n("-5"), K)) as unknown, "out-of-domain")
    // Into a scale with a lowest point, from one without: the point is checked there
    const unbounded = QuantityPoint.makeScale(K, Quantity.make(n("0"), K), "K")
    strictEqual(
      QuantityPoint.convert(QuantityPoint.makeUnsafe(n("-1"), unbounded), kelvin0) as unknown,
      "out-of-domain"
    )
    // Read, as made: no text names a point below the lowest
    assertTrue(Result.isFailure(QuantityPoint.parse("-273.16 °C", [celsius0])))
    assertTrue(Equal.equals(Result.getOrThrow(QuantityPoint.parse("-459.67 °F", [fahrenheit0])), absoluteZero))
    // Rounded down below absolute zero: -459.67 °F floored to whole degrees is -460 °F
    strictEqual(
      QuantityPoint.convertRounded(absoluteZero, fahrenheit0, { scale: 0, mode: "floor" }) as unknown,
      "out-of-domain"
    )
    strictEqual(
      QuantityPoint.format(
        defined(QuantityPoint.convertRounded(absoluteZero, fahrenheit0, { scale: 0, mode: "ceil" }))
      ),
      "-459 °F"
    )
    // A scale of another dimension than its origin's or lowest point's is refused (from untyped code)
    const m = QuantityUnit.make(Dimension.make("m"))
    let refused = false
    try {
      QuantityPoint.makeScale(K, Quantity.make(n("1"), m) as any, "x")
    } catch {
      refused = true
    }
    assertTrue(refused)
  })

  it("does not add, scale, or mix points with quantities", () => {
    const p = QuantityPoint.makeUnsafe(n("20"), celsius)
    const m = QuantityUnit.make(Dimension.make("m"))
    // @ts-expect-error points are not quantities: two readings do not add
    void (() => Quantity.sum(p, p))
    // @ts-expect-error nor are they multiplied
    void (() => Quantity.times(p, 2))
    // @ts-expect-error a point moves by a quantity of its dimension
    void (() => QuantityPoint.translate(p, Quantity.make(n("1"), m)))
    // @ts-expect-error a point moves by a quantity, not by another point
    void (() => QuantityPoint.translate(p, p))
    strictEqual(QuantityPoint.format(p), "20 °C")
  })
})
