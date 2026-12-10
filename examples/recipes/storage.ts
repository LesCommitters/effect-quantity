import { Dimension, Quantity, QuantityCodec, QuantitySchema, QuantitySI } from "@lescommitters/effect-quantity"
import { BigDecimal, Result, Schema } from "effect"
import { deepStrictEqual, strictEqual } from "node:assert"

const mass = Quantity.make(BigDecimal.fromStringUnsafe("1.25"), QuantitySI.units.kg)

// JSON: the amount, the dimension and the unit, no vocabulary needed to read it back
const Json = Schema.toCodecJson(QuantitySchema.Quantity)
const stored = Schema.encodeSync(Json)(mass)
deepStrictEqual(stored, { amount: "1.25", dimension: "kg", scale: 0 })
strictEqual(Quantity.equals(Schema.decodeUnknownSync(Json)(stored), mass), true)

// At a boundary, accept one dimension only: the refusal names what came instead
const Mass = Schema.toCodecJson(QuantitySchema.QuantityOf(Dimension.make("kg")))
const refused = Schema.decodeUnknownExit(Mass)({ amount: "3", dimension: "m", scale: 0 })
strictEqual(String(refused).includes("Expected a Quantity of kg, got a Quantity of m"), true)

// Text, for a column or a form: a codec reads back exactly what it writes
const text = QuantityCodec.codec(QuantitySI.vocabulary, { write: "fraction" })
const written = Result.getOrThrow(QuantityCodec.encode(mass, text))
strictEqual(written, "1.25 kg")
strictEqual(Quantity.equals(QuantityCodec.decodeUnsafe(written, text), mass), true)
