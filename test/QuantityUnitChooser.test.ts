import { describe, it } from "@effect/vitest"
import { assertTrue, strictEqual } from "@effect/vitest/utils"
import { Quantity, QuantityCompiler } from "@lescommitters/effect-quantity"
import { BigDecimal, Result } from "effect"

const Billing = Quantity.vocabulary({ EUR: { "€": 0, "k€": 3 }, seat: {}, "1": { "%": -2 } })
const { "€": euro, "k€": kiloEuro } = Billing.units
const euros = (amount: string, scale = 0) =>
  Quantity.make(BigDecimal.fromStringUnsafe(amount), scale === 0 ? euro : kiloEuro)
const write = (q: Quantity.Quantity, encoder: Quantity.Encoder) => Result.getOrThrow(Quantity.encode(q, encoder))
const thousand = Quantity.make(BigDecimal.fromStringUnsafe("1000"), euro)

// A preference given where the codec is made, adapting to the value written
const bySize = (q: Quantity.Quantity): "€" | "k€" => Quantity.Order(Quantity.abs(q), thousand) >= 0 ? "k€" : "€"

describe("Quantity codec: a unit chosen per value", () => {
  it("writes each value in the unit its dimension's chooser names", () => {
    const codec = Quantity.codec(Billing, { unit: { EUR: bySize } })
    strictEqual(write(euros("250"), codec), "250 €")
    strictEqual(write(euros("2500"), codec), "2.5 k€")
    strictEqual(write(euros("-2500"), codec), "-2.5 k€")
    strictEqual(write(euros("0.25", 3), codec), "250 €")
    // other dimensions as they are; symbols and choosers mix
    strictEqual(write(Quantity.decodeUnsafe("3 seat", Billing), codec), "3 seat")
    const mixed = Quantity.codec(Billing, { unit: { EUR: bySize, "1": "%" } })
    strictEqual(write(Quantity.decodeUnsafe("0.5", Billing), mixed), "50 %")
  })

  it("reads back what it writes: the value, exactly", () => {
    const codec = Quantity.codec(Billing, { unit: { EUR: bySize } })
    for (const q of [euros("250"), euros("2500"), euros("1234.567"), euros("-999.5")]) {
      const back = Result.getOrThrow(Quantity.decode(write(q, codec), codec))
      assertTrue(Quantity.Equivalence(back, q))
    }
  })

  it("writes the value exactly in the chosen unit: rounded only by the codec's precision", () => {
    // a chooser names a unit; precision still comes from the codec's options
    const codec = Quantity.codec(Billing, { unit: { EUR: () => "k€" } })
    strictEqual(write(euros("0.0005", 0), codec), "0.0000005 k€")
  })

  it("refuses a chooser naming an unknown unit or a unit of another dimension", () => {
    const unknown = Quantity.codec(Billing, { unit: { EUR: () => "M€" } })
    assertTrue(Result.isFailure(Quantity.encode(euros("1"), unknown)))
    const other = Quantity.codec(Billing, { unit: { EUR: () => "seat" } })
    assertTrue(Result.isFailure(Quantity.encode(euros("1"), other)))
    const notText = Quantity.codec(Billing, { unit: { EUR: (() => 3) as any } })
    assertTrue(Result.isFailure(Quantity.encode(euros("1"), notText)))
  })

  it("refuses a chooser that throws as a failed encoding, with its error", () => {
    const codec = Quantity.codec(Billing, {
      unit: {
        EUR: () => {
          throw new Error("no preference")
        }
      }
    })
    assertTrue(Result.isFailure(Quantity.encode(euros("1"), codec)))
  })

  it("is written by the interpreter when compiled: the compiler leaves choosers alone", () => {
    const codec = Quantity.codec(Billing, { unit: { EUR: bySize } })
    QuantityCompiler.compile(codec)
    strictEqual(write(euros("2500"), codec), "2.5 k€")
    strictEqual(write(euros("250"), codec), "250 €")
  })
})
