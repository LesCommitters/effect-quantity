import { Dimension, Quantity, QuantitySI } from "@lescommitters/effect-quantity"
import { Result } from "effect"
import { strictEqual } from "node:assert"

// "3 h 20 min" is one amount in several units: a codec reads it when asked to
const plain = Quantity.codec(QuantitySI.vocabulary, { write: "fraction" })
const refused = Quantity.decode("3 h 20 min", plain)
strictEqual(
  Result.isFailure(refused) && refused.failure.message,
  "Invalid Quantity \"3 h 20 min\": a compound amount (1 h 30 min): read with { read: { compound: true } }"
)

const lenient = Quantity.codec(QuantitySI.vocabulary, { write: "fraction", read: { compound: true } })
// read, then refined to a time: its dimension is known at run time only
const duration = Result.getOrThrow(Quantity.refine(Quantity.decodeUnsafe("3 h 20 min", lenient), Dimension.make("s")))
const minutes = Quantity.convert(duration, QuantitySI.units.min)
if (!Quantity.isDefined(minutes)) throw new Error(minutes)
strictEqual(Quantity.format(minutes), "12000 s")
strictEqual(
  Result.getOrThrow(
    Quantity.encode(minutes, Quantity.codec(QuantitySI.vocabulary, { write: "fraction", unit: { s: "min" } }))
  ),
  "200 min"
)
