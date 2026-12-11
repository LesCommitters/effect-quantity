import { describe, it } from "@effect/vitest"
import { assertTrue, strictEqual } from "@effect/vitest/utils"
import { Quantity, QuantityCodec, QuantityCompiler } from "@lescommitters/effect-quantity"
import { BigDecimal, Result } from "effect"

const Billing = QuantityCodec.vocabulary({ EUR: { "€": 0, "k€": 3, "M€": 6 }, seat: {}, "1": { "%": -2 } })
const { "€": euro, "k€": kiloEuro } = Billing.units
const euros = (amount: string, scale = 0) =>
  Quantity.make(BigDecimal.fromStringUnsafe(amount), scale === 0 ? euro : kiloEuro)
const write = (q: Quantity.Quantity, encoder: QuantityCodec.Encoder) =>
  Result.getOrThrow(QuantityCodec.encode(q, encoder))
const made = (options: QuantityCodec.CodecOptions) =>
  QuantityCodec.make(Billing, { write: "fraction", ...options } as any)

describe("Quantity codec: a ladder of units (quantity-spec D73)", () => {
  it("writes each value in the largest listed unit keeping its amount at least one", () => {
    const codec = QuantityCodec.codec(Billing, { write: "fraction", unit: { EUR: ["€", "k€"] } })
    strictEqual(write(euros("250"), codec), "250 €")
    strictEqual(write(euros("2500"), codec), "2.5 k€")
    strictEqual(write(euros("-2500"), codec), "-2.5 k€")
    strictEqual(write(euros("0.25", 3), codec), "250 €")
    // past the largest: the largest; below the smallest: the smallest; the list's order does not matter
    strictEqual(write(euros("2500000"), codec), "2500 k€")
    strictEqual(
      write(euros("0.5"), QuantityCodec.codec(Billing, { write: "fraction", unit: { EUR: ["k€", "M€"] } })),
      "0.0005 k€"
    )
    // other dimensions as they are; symbols and ladders mix
    strictEqual(write(QuantityCodec.decodeUnsafe("3 seat", Billing), codec), "3 seat")
    const mixed = QuantityCodec.codec(Billing, { write: "fraction", unit: { EUR: ["€", "k€"], "1": "%" } })
    strictEqual(write(QuantityCodec.decodeUnsafe("0.5", Billing), mixed), "50 %")
  })

  it("writes zero in the base unit when listed, else in the smallest", () => {
    strictEqual(
      write(euros("0", 3), QuantityCodec.codec(Billing, { write: "fraction", unit: { EUR: ["k€", "€"] } })),
      "0 €"
    )
    strictEqual(
      write(euros("0"), QuantityCodec.codec(Billing, { write: "fraction", unit: { EUR: ["M€", "k€"] } })),
      "0 k€"
    )
  })

  it("judges the rung on the amount as written: rounded, the unit chosen again", () => {
    const codec = QuantityCodec.codec(Billing, { unit: { EUR: ["€", "k€"] }, write: { scale: 0, mode: "half-even" } })
    strictEqual(write(euros("999.6"), codec), "1 k€")
    strictEqual(write(euros("1499.6"), codec), "1 k€")
  })

  it("reads back what it writes: the value, exactly", () => {
    const codec = QuantityCodec.codec(Billing, { write: "fraction", unit: { EUR: ["€", "k€"] } })
    for (const q of [euros("250"), euros("2500"), euros("1234.567"), euros("-999.5")]) {
      const back = Result.getOrThrow(QuantityCodec.decode(write(q, codec), codec))
      assertTrue(Quantity.Equivalence(back, q))
    }
  })

  it("refuses, when the codec is made, an empty ladder, a unit listed twice, unknown or of another dimension", () => {
    for (
      const unit of [[], ["€", "€"], ["€", "X€"], ["€", "seat"], ["€", 3], ["€", "1/s"]] as ReadonlyArray<any>
    ) {
      assertTrue(Result.isFailure(made({ unit: { EUR: unit } })), JSON.stringify(unit))
    }
  })

  it("is written by the interpreter when compiled: the compiler leaves ladders alone", () => {
    const codec = QuantityCodec.codec(Billing, { write: "fraction", unit: { EUR: ["€", "k€"] } })
    QuantityCompiler.compile(codec)
    strictEqual(write(euros("2500"), codec), "2.5 k€")
    strictEqual(write(euros("250"), codec), "250 €")
  })
})
