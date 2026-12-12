import { Dimension, Quantity, QuantityCodec, QuantityUnit } from "@lescommitters/effect-quantity"
import { BigDecimal, flow, Result } from "effect"
import { strictEqual } from "node:assert"

// Each currency is a dimension: euros and dollars do not add. A rate is dollars per euro, a quantity like any other
const EUR = QuantityUnit.make(Dimension.make("EUR"))
const USD = QuantityUnit.make(Dimension.make("USD"))
const amount = BigDecimal.fromStringUnsafe
const rate = Quantity.make(amount("1.0832"), QuantityUnit.divide(USD, EUR))

// Euros times dollars per euro is dollars: exact, then rounded once, to the dollar cent
const price = Quantity.make(amount("19.99"), EUR)
const charged = Quantity.round(Quantity.multiply(price, rate), {
  quantum: Quantity.make(amount("0.01"), USD),
  mode: "half-even"
})
if (!Quantity.isDefined(charged)) throw new Error(charged)

// Back to euros: the inverse of a rate rarely has a finite decimal, so the division rounds, in the unit asked
const refunded = Quantity.divideRounded(charged, rate, { scale: 2, mode: "half-even", unit: EUR })
if (!Quantity.isDefined(refunded)) throw new Error(refunded)

const Money = QuantityCodec.vocabulary({ EUR: { "€": 0 }, USD: { $: 0 } })
const twoDecimals = QuantityCodec.codec(Money, { write: { scale: 2, mode: "unnecessary" } })
const write = flow(QuantityCodec.encode(twoDecimals), Result.getOrThrow)
strictEqual(write(charged), "21.65 $")
strictEqual(write(refunded), "19.99 €")

// Minor units, as payment APIs and integer columns take them: the amount counted in cents, and back
const usCent = Quantity.make(amount("0.01"), USD)
const cents = Quantity.ratio(charged, usCent)
if (!Quantity.isDefined(cents)) throw new Error(cents)
strictEqual(Quantity.format(cents), "2165")
strictEqual(write(Quantity.timesBigInt(usCent, 2165n)), "21.65 $")
