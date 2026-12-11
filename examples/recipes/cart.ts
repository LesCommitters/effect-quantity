import { Dimension, Quantity, QuantityCodec, QuantitySI, QuantityUnit } from "@lescommitters/effect-quantity"
import { BigDecimal, Result } from "effect"
import { deepStrictEqual, strictEqual } from "node:assert"

// A price is per item: euros divided by items, so a price times a count is euros, and nothing else compiles
const euro = QuantityUnit.make(Dimension.make("EUR"))
const item = QuantityUnit.make(Dimension.make("item"))
const price = (amount: string) => Quantity.make(BigDecimal.fromStringUnsafe(amount), QuantityUnit.divide(euro, item))
const count = (amount: string) => Quantity.make(BigDecimal.fromStringUnsafe(amount), item)

// An invoice rounds each amount it prints to the cent, then adds the rounded amounts: what it prints adds up.
// The cent is a step: rounding to it cannot fail, and its type says it is whole cents, as sums of whole cents are
const Cent = Quantity.step("Cent", Quantity.make(BigDecimal.fromStringUnsafe("0.01"), euro))
type Cents = Quantity.MultipleOf<{ readonly EUR: 1 }, "Cent">
const toCent = (amount: Quantity.Quantity<{ readonly EUR: 1 }>): Cents =>
  Quantity.round(amount, { quantum: Cent, mode: "half-even" })
const lines = [
  toCent(Quantity.multiply(price("0.333"), count("3"))),
  toCent(Quantity.multiply(price("5.01"), count("2")))
] as const
const subtotal: Cents = Quantity.sum(lines[0], lines[1])

// A percentage is a number with a unit of dimension one: euros times 20 % is euros
const vat = toCent(Quantity.multiply(subtotal, Quantity.make(BigDecimal.fromStringUnsafe("20"), QuantitySI.units["%"])))
const total: Cents = Quantity.sum(subtotal, vat)

// Written with the mode "unnecessary": a codec that rounds nothing, so an amount off the cent would be refused
const Money = QuantityCodec.vocabulary({ EUR: { "€": 0 } })
const receipt = QuantityCodec.codec(Money, { write: { scale: 2, mode: "unnecessary" } })
const write = (q: Quantity.Quantity) => Result.getOrThrow(QuantityCodec.encode(q, receipt))
deepStrictEqual(lines.map(write), ["1.00 €", "10.02 €"])
strictEqual(write(subtotal), "11.02 €")
strictEqual(write(vat), "2.20 €")
strictEqual(write(total), "13.22 €")
