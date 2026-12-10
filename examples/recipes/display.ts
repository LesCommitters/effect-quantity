import { Quantity, QuantityCodec, QuantitySI, QuantityUnit } from "@lescommitters/effect-quantity"
import { BigDecimal, Result } from "effect"
import { strictEqual } from "node:assert"

const { m, s, km, h } = QuantitySI.units
const distance = Quantity.make(BigDecimal.fromStringUnsafe("42195"), m)
const time = Quantity.make(BigDecimal.fromStringUnsafe("7200"), s)

// Exact arithmetic: the speed is held in m/s, whatever you display it in
const speed = Quantity.divide(distance, time)
if (!Quantity.isDefined(speed)) throw new Error(speed)

// Convert to a unit: exact, or "non-terminating" when no finite decimal exists in it
const kmh = Quantity.convert(speed, QuantityUnit.divide(km, h))
if (!Quantity.isDefined(kmh)) throw new Error(kmh)

// format writes the value itself, in base units, for logs and keys: the unit it was made in is not part of it
strictEqual(Quantity.format(kmh), "2813/480 m·s^-1")

// Display: a codec chooses the unit (keys are dimensions) and how to write what has no finite decimal
const display = QuantityCodec.codec(QuantitySI.vocabulary, {
  write: { scale: 1, mode: "half-even", minimum: 0 },
  unit: { "m·s^-1": "km/h", m: ["m", "km"] }
})
const write = (q: Quantity.Quantity) => Result.getOrThrow(QuantityCodec.encode(q, display))
strictEqual(write(speed), "21.1 km/h")
strictEqual(write(distance), "42.2 km")
strictEqual(write(Quantity.make(BigDecimal.fromStringUnsafe("800"), m)), "800 m")
