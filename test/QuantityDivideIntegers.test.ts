import { describe, it } from "@effect/vitest"
import { strictEqual } from "@effect/vitest/utils"
import { Quantity } from "@lescommitters/effect-quantity"
import * as fc from "fast-check"

const modes = [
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
] as const

// An independent reading of round(x / y, mode): the floor of the rational and its fraction, compared with one half
const floorDiv = (x: bigint, y: bigint): bigint => {
  const q = x / y
  return (x % y !== 0n) && ((x < 0n) !== (y < 0n)) ? q - 1n : q
}
const reference = (x: bigint, y: bigint, mode: (typeof modes)[number]): bigint | "inexact" => {
  // x / y = f + r / d with 0 ≤ r < d, d > 0
  const [n, d] = y < 0n ? [-x, -y] : [x, y]
  const f = floorDiv(n, d)
  const r = n - f * d
  if (r === 0n) return f
  const c = f + 1n
  const half = 2n * r === d ? 0 : 2n * r < d ? -1 : 1
  const negative = n < 0n
  switch (mode) {
    case "unnecessary":
      return "inexact"
    case "floor":
      return f
    case "ceil":
      return c
    case "to-zero":
      return negative ? c : f
    case "from-zero":
      return negative ? f : c
    default:
      if (half !== 0) return half < 0 ? f : c
      switch (mode) {
        case "half-floor":
          return f
        case "half-ceil":
          return c
        case "half-to-zero":
          return negative ? c : f
        case "half-from-zero":
          return negative ? f : c
        case "half-even":
          return f % 2n === 0n ? f : c
        case "half-odd":
          return f % 2n === 0n ? c : f
      }
  }
}

describe("Quantity.divideIntegers", () => {
  it("rounds the rational quotient by the mode, whatever the signs and sizes", () => {
    const big = fc.bigInt({ min: -(10n ** 40n), max: 10n ** 40n })
    const small = fc.bigInt({ min: -12n, max: 12n })
    fc.assert(
      fc.property(fc.oneof(big, small), fc.oneof(big, small), fc.constantFrom(...modes), (x, y, mode) => {
        strictEqual(Quantity.divideIntegers(x, y, mode), y === 0n ? "division-by-zero" : reference(x, y, mode))
        strictEqual(Quantity.divideIntegers(y, mode)(x), Quantity.divideIntegers(x, y, mode))
      }),
      { numRuns: 20_000 }
    )
  })
  it("rounds the true quotient's sign, past 2^53 exactly, and refuses a zero divisor", () => {
    strictEqual(Quantity.divideIntegers(7n, -2n, "to-zero"), -3n)
    strictEqual(Quantity.divideIntegers(7n, -2n, "half-from-zero"), -4n)
    strictEqual(Quantity.divideIntegers(7n, -2n, "floor"), -4n)
    strictEqual(Quantity.divideIntegers(-5n, 2n, "half-even"), -2n)
    strictEqual(Quantity.divideIntegers(9007199254740993n, 2n, "half-even"), 4503599627370496n)
    strictEqual(Quantity.divideIntegers(9007199254740993n, 2n, "half-odd"), 4503599627370497n)
    strictEqual(Quantity.divideIntegers(6n, 3n, "unnecessary"), 2n)
    strictEqual<unknown>(Quantity.divideIntegers(7n, 2n, "unnecessary"), "inexact")
    strictEqual<unknown>(Quantity.divideIntegers(0n, 0n, "unnecessary"), "division-by-zero")
  })
})
