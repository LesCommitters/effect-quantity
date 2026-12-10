import { Quantity, QuantityPoint, QuantitySI } from "@lescommitters/effect-quantity"
import { BigDecimal } from "effect"
import { strictEqual } from "node:assert"

// A temperature is a point on a scale: points subtract to a quantity, and translate by one
const room = QuantityPoint.makeUnsafe(BigDecimal.fromStringUnsafe("20"), QuantitySI.celsius)
const outside = QuantityPoint.makeUnsafe(BigDecimal.fromStringUnsafe("23"), QuantitySI.fahrenheit)

const fahrenheit = QuantityPoint.convert(room, QuantitySI.fahrenheit)
if (!Quantity.isDefined(fahrenheit)) throw new Error(fahrenheit)
strictEqual(QuantityPoint.format(fahrenheit), "68 °F")

// A difference of temperatures is a quantity in kelvins, not a temperature
const gap = QuantityPoint.difference(room, outside)
strictEqual(Quantity.format(gap), "25 K")

const warmer = QuantityPoint.translate(room, Quantity.make(BigDecimal.fromStringUnsafe("5"), QuantitySI.units.K))
if (!Quantity.isDefined(warmer)) throw new Error(warmer)
strictEqual(QuantityPoint.format(warmer), "25 °C")
