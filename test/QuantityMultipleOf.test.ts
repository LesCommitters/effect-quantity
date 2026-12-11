import { describe, it } from "@effect/vitest"
import { assertTrue, strictEqual, throws } from "@effect/vitest/utils"
import type { Dimension } from "@lescommitters/effect-quantity"
import { Quantity, QuantitySI, QuantityUnit } from "@lescommitters/effect-quantity"
import { BigDecimal } from "effect"
import * as fc from "fast-check"

const { m, km, s, h } = QuantitySI.units
const min = QuantitySI.units.min
const at = <D extends Dimension.Exponents>(amount: string, unit: QuantityUnit.Unit<D>) =>
  Quantity.make(BigDecimal.fromStringUnsafe(amount), unit)

const decimal = fc.tuple(fc.bigInt({ min: -(10n ** 9n), max: 10n ** 9n }), fc.integer({ min: 0, max: 4 }))
  .map(([v, scale]) => BigDecimal.make(v, scale))
const positive = fc.tuple(fc.bigInt({ min: 1n, max: 10n ** 4n }), fc.integer({ min: 0, max: 3 }))
  .map(([v, scale]) => BigDecimal.make(v, scale))
const mode = fc.constantFrom<Exclude<Quantity.RoundingMode, "unnecessary">>(
  "ceil",
  "floor",
  "to-zero",
  "from-zero",
  "half-ceil",
  "half-floor",
  "half-to-zero",
  "half-from-zero",
  "half-even",
  "half-odd"
)
const length = fc.tuple(decimal, fc.constantFrom(m, km)).map(([a, u]) => Quantity.make(a, u))

describe("a multiple of a quantum (quantity-spec D85)", () => {
  it("is a whole number of it, whatever the units; zero of every quantum", () => {
    strictEqual(Quantity.isMultipleOf(at("1", km), at("250", m)), true)
    strictEqual(Quantity.isMultipleOf(at("1", h), at("20", min)), true)
    strictEqual(Quantity.isMultipleOf(at("0.5", h), at("20", min)), false)
    strictEqual(Quantity.isMultipleOf(at("0", m), at("0.4", m)), true)
    strictEqual(Quantity.isMultipleOf(at("-0.8", m), at("0.4", m)), true)
    strictEqual<unknown>(Quantity.isMultipleOf(at("1", m), at("0", m)), "out-of-domain")
    strictEqual<unknown>(Quantity.isMultipleOf(at("1", m), at("-0.5", m)), "out-of-domain")
  })

  it("is checked data-last, for a filter", () => {
    const Slot = Quantity.step("Slot", at("15", min))
    const kept = [at("30", min), at("40", min), at("1", h)].filter(Quantity.isMultipleOf(Slot))
    strictEqual(kept.map(Quantity.format).join(", "), "1800 s, 3600 s")
  })
})

describe("a step", () => {
  it("is a positive quantity, the quantity itself", () => {
    const quantum = at("0.05", m)
    strictEqual(Quantity.step("Nickel", quantum), quantum)
    throws(() => Quantity.step("Zero", at("0", m)))
    throws(() => Quantity.step("Negative", at("-0.05", m)))
  })

  it("gives multiples of it when rounded to, in every mode", () => {
    fc.assert(fc.property(length, positive, mode, (x, q, mode) => {
      const step = Quantity.step("Q", Quantity.make(q, m))
      assertTrue(Quantity.isMultipleOf(Quantity.round(x, { quantum: step, mode }), step))
      assertTrue(Quantity.isMultipleOf(Quantity.floor(x, step), step))
      assertTrue(Quantity.isMultipleOf(Quantity.ceil(x, step), step))
      assertTrue(Quantity.isMultipleOf(Quantity.truncate(x, step), step))
      const converted = Quantity.convertRounded(x, km, { quantum: step, mode })
      assertTrue(typeof converted === "string" || Quantity.isMultipleOf(converted, step))
    }))
  })

  it("has multiples kept by the operations that keep them", () => {
    fc.assert(fc.property(length, length, length, positive, fc.integer({ min: -50, max: 50 }), (x, y, z, q, n) => {
      const step = Quantity.step("Q", Quantity.make(q, m))
      const [a, b, c] = [Quantity.floor(x, step), Quantity.ceil(y, step), Quantity.floor(z, step)]
      for (
        const kept of [
          Quantity.sum(a, b),
          Quantity.sumAll([a, b, a]),
          Quantity.subtract(a, b),
          Quantity.negate(a),
          Quantity.abs(a),
          Quantity.min(a, b),
          Quantity.max(a, b),
          Quantity.timesBigInt(a, BigInt(n)),
          Quantity.times(a, 7)
        ]
      ) assertTrue(Quantity.isMultipleOf(kept, step))
      const clamped = Quantity.clamp(c, { minimum: Quantity.min(a, b), maximum: Quantity.max(a, b) })
      assertTrue(typeof clamped !== "string" && Quantity.isMultipleOf(clamped, step))
      const converted = Quantity.convert(a, km)
      assertTrue(typeof converted !== "string" && Quantity.isMultipleOf(converted, step))
    }))
  })

  it("rounds a quotient to a multiple of a step of its dimension", () => {
    const Tenth = Quantity.step("Tenth", Quantity.make(BigDecimal.fromStringUnsafe("0.1"), QuantityUnit.divide(m, s)))
    const v = Quantity.divideRounded(at("10", m), at("3", s), { quantum: Tenth, mode: "half-even" })
    assertTrue(typeof v !== "string" && Quantity.isMultipleOf(v, Tenth))
    strictEqual(typeof v === "string" ? v : Quantity.format(v), "3.3 m·s^-1")
  })
})
