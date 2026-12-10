import { describe, it } from "@effect/vitest"
import { assertTrue, strictEqual } from "@effect/vitest/utils"
import type { Dimension } from "@lescommitters/effect-quantity"
import { Quantity, QuantitySI, QuantityUnit } from "@lescommitters/effect-quantity"
import { BigDecimal } from "effect"
import * as fc from "fast-check"
import { defined } from "./utils/outcome.ts"

const { m, s, km, h } = QuantitySI.units
const mps = QuantityUnit.divide(m, s)
const at = <D extends Dimension.Exponents>(amount: string, unit: QuantityUnit.Unit<D>) =>
  Quantity.make(BigDecimal.fromStringUnsafe(amount), unit)
type Result = Quantity.Outcome<Quantity.Quantity, Quantity.Undefined>
const text = (r: Result) => typeof r === "string" ? r : Quantity.format(r)
const same = (a: Result, b: Result) =>
  typeof a === "string" || typeof b === "string" ? a === b : Quantity.Order(a, b) === 0

const decimal = fc.tuple(fc.bigInt({ min: -(10n ** 9n), max: 10n ** 9n }), fc.integer({ min: 0, max: 4 }))
  .map(([v, scale]) => BigDecimal.make(v, scale))
const positive = fc.tuple(fc.bigInt({ min: 1n, max: 10n ** 4n }), fc.integer({ min: 0, max: 3 }))
  .map(([v, scale]) => BigDecimal.make(v, scale))
const mode = fc.constantFrom<Quantity.RoundingMode>(
  "ceil",
  "floor",
  "to-zero",
  "from-zero",
  "half-ceil",
  "half-floor",
  "half-to-zero",
  "half-from-zero",
  "half-even",
  "half-odd",
  "unnecessary"
)

describe("a rounding to a quantum (quantity-spec D84)", () => {
  it("rounds a conversion, a quotient and a ratio to a step that is no power of ten", () => {
    const speed = Quantity.convertRounded(at("12.5", QuantityUnit.divide(km, h)), mps, {
      quantum: at("0.05", mps),
      mode: "half-even"
    })
    strictEqual(text(speed), "3.45 m·s^-1")
    strictEqual(
      text(Quantity.divideRounded(at("10", m), at("3", s), { quantum: at("0.05", mps), mode: "half-even" })),
      "3.35 m·s^-1"
    )
    const r = Quantity.ratioRounded(at("1", km), at("3", m), {
      quantum: BigDecimal.fromStringUnsafe("0.25"),
      mode: "floor"
    })
    assertTrue(BigDecimal.isBigDecimal(r) && BigDecimal.equals(r, BigDecimal.fromStringUnsafe("333.25")))
  })

  it("is out of the domain for a quantum that is not positive, and inexact when it must not round", () => {
    strictEqual<unknown>(
      Quantity.ratioRounded(at("1", km), at("3", m), { quantum: BigDecimal.fromBigInt(0n), mode: "floor" }),
      "out-of-domain"
    )
    // a step outside the domain before a zero divisor, as for a scale
    strictEqual<unknown>(
      Quantity.divideRounded(at("10", m), at("0", s), { quantum: at("0", mps), mode: "floor" }),
      "out-of-domain"
    )
    strictEqual<unknown>(
      Quantity.divideRounded(at("10", m), at("0", s), { quantum: at("0.05", mps), mode: "floor" }),
      "division-by-zero"
    )
    strictEqual(
      text(Quantity.divideRounded(at("10", m), at("4", s), { quantum: at("0.5", mps), mode: "unnecessary" })),
      "2.5 m·s^-1"
    )
    strictEqual<unknown>(
      Quantity.divideRounded(at("10", m), at("3", s), { quantum: at("0.5", mps), mode: "unnecessary" }),
      "inexact"
    )
  })

  it("is round of the exact result, in every mode", () => {
    fc.assert(fc.property(decimal, positive, positive, positive, mode, (x, y, q, step, md) => {
      const a = Quantity.make(x, m)
      const b = Quantity.make(y, s)
      const quantum = Quantity.make(q, km)
      assertTrue(same(
        Quantity.convertRounded(a, m, { quantum, mode: md }),
        Quantity.round(a, { quantum, mode: md })
      ))
      const exact = defined(Quantity.divide(a, b))
      const perSecond = Quantity.make(q, mps)
      assertTrue(same(
        Quantity.divideRounded(a, b, { quantum: perSecond, mode: md }),
        Quantity.round(exact, { quantum: perSecond, mode: md })
      ))
      const ratio = Quantity.ratioRounded(a, Quantity.make(y, km), { quantum: step, mode: md })
      const expected = Quantity.round(defined(Quantity.ratio(a, Quantity.make(y, km))), {
        quantum: Quantity.make(step, QuantityUnit.one),
        mode: md
      })
      if (typeof ratio === "string" || typeof expected === "string") return strictEqual<unknown>(ratio, expected)
      assertTrue(Quantity.Order(Quantity.make(ratio, QuantityUnit.one), expected) === 0)
    }))
  })
})
