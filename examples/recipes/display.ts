import { Quantity, QuantityCodec, QuantitySI, QuantityUnit } from "@lescommitters/effect-quantity"
import { BigDecimal, flow, Result } from "effect"
import { strictEqual } from "node:assert"

const { m, s, km, h } = QuantitySI.units
const distance = Quantity.make(BigDecimal.fromStringUnsafe("42195"), m)
const time = Quantity.make(BigDecimal.fromStringUnsafe("7200"), s)

// A length divided by a time is a speed, held exactly
const speed = Quantity.divide(distance, time)
if (!Quantity.isDefined(speed)) throw new Error(speed)

// Display: a codec says, per dimension, the unit to write in (a list is a ladder: the best fit wins),
// and how to round (here to a tenth, trailing zeros dropped)
const display = QuantityCodec.codec(QuantitySI.vocabulary, {
  write: { scale: 1, mode: "half-even", minimum: 0 },
  unit: { "m·s^-1": "km/h", m: ["m", "km"] }
})
const write = flow(QuantityCodec.encode(display), Result.getOrThrow)
strictEqual(write(speed), "21.1 km/h")
strictEqual(write(distance), "42.2 km")
strictEqual(write(Quantity.make(BigDecimal.fromStringUnsafe("800"), m)), "800 m")

// Convert to a unit: exact, or "non-terminating" when no finite decimal exists in it. A conversion changes the
// unit, never the value: format, which writes the value itself for logs and keys, writes it exactly in base units
const kmh = Quantity.convert(speed, QuantityUnit.divide(km, h))
if (!Quantity.isDefined(kmh)) throw new Error(kmh)
strictEqual(Quantity.equals(kmh, speed), true)
strictEqual(Quantity.format(kmh), "2813/480 m·s^-1")
