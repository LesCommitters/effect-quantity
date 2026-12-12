import { Dimension, Quantity, QuantityCodec } from "@lescommitters/effect-quantity"
import { BigDecimal, flow, pipe, Result } from "effect"
import { deepStrictEqual, strictEqual } from "node:assert"

// The currencies you handle, and a codec writing them as a French invoice does, to the cent
const Money = QuantityCodec.vocabulary({ EUR: { "€": 0 } })
const invoice = QuantityCodec.codec(Money, { ...QuantityCodec.notations.fr, write: { scale: 2, mode: "half-even" } })
// Text read is of a dimension known at run time only: refined to euros, it is typed as euros. Helpers defined once
// are flows: their steps are built once, not on every call
const EUR = Dimension.make("EUR")
const read = flow(QuantityCodec.decode(invoice), Result.flatMap(Quantity.refine(EUR)), Result.getOrThrow)
const write = flow(QuantityCodec.encode(invoice), Result.getOrThrow)
const cent = read("0,01 €")

// Sums are exact: no rounding happens unless you ask for it
const subtotal = Quantity.sumAll([read("19,99 €"), read("5,01 €"), read("0,10 €")])
strictEqual(write(subtotal), "25,10 €")

// VAT at 5.5 %: rounded to the cent, half to even, where you say so; a computation from a value is a pipe
const vat = pipe(
  subtotal,
  Quantity.timesBigDecimal(BigDecimal.fromStringUnsafe("0.055")),
  Quantity.round({ quantum: cent, mode: "half-even" })
)
if (!Quantity.isDefined(vat)) throw new Error(vat)
strictEqual(write(vat), "1,38 €")

// Split a total in three to the cent: the parts sum to the total exactly
const parts = Quantity.allocate(Quantity.sum(subtotal, vat), { ratios: [1, 1, 1], quantum: cent })
if (!Quantity.isDefined(parts)) throw new Error(parts)
deepStrictEqual(parts.map(write), ["8,83 €", "8,83 €", "8,82 €"])
