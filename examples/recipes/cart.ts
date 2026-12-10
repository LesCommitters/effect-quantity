import { Dimension, Quantity, QuantitySI } from "@lescommitters/effect-quantity"
import { BigDecimal, Result } from "effect"
import { strictEqual } from "node:assert"

// A price is per item: euros divided by items, so a price times a count is euros, and nothing else compiles
const euro = Quantity.makeUnit(Dimension.make("EUR"))
const item = Quantity.makeUnit(Dimension.make("item"))
const price = (amount: string) => Quantity.make(BigDecimal.fromStringUnsafe(amount), Quantity.divideUnit(euro, item))
const count = (amount: string) => Quantity.make(BigDecimal.fromStringUnsafe(amount), item)

const subtotal = Quantity.sumAll([
  Quantity.multiply(price("19.99"), count("3")),
  Quantity.multiply(price("5.01"), count("2"))
])

// A percentage is a number with a unit of dimension one: euros times 20 % is euros
const vat = Quantity.multiply(subtotal, Quantity.make(BigDecimal.fromStringUnsafe("20"), QuantitySI.units["%"]))
const total = Quantity.sum(subtotal, vat)

// Rounded once, where it is shown
const Money = Quantity.vocabulary({ EUR: { "€": 0 } })
const receipt = Quantity.codec(Money, { write: { scale: 2, mode: "half-even" } })
const write = (q: Quantity.Quantity) => Result.getOrThrow(Quantity.encode(q, receipt))
strictEqual(write(subtotal), "69.99 €")
strictEqual(write(vat), "14.00 €")
strictEqual(write(total), "83.99 €")
