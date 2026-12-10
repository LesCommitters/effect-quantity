import { Quantity, QuantityPoint, QuantitySI, QuantityUnit } from "@lescommitters/effect-quantity"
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

// The mean of readings: points do not add, so it is the first reading moved by the mean of the differences to it
const readings = ["20.5", "22", "19.25"].map((t) =>
  QuantityPoint.makeUnsafe(BigDecimal.fromStringUnsafe(t), QuantitySI.celsius)
)
const [first, ...rest] = readings
if (first === undefined) throw new Error("no reading")
const spread = Quantity.makeReducerSum(QuantitySI.units.K).combineAll(
  rest.map((r) => QuantityPoint.difference(r, first))
)
const shift = Quantity.divide(
  spread,
  Quantity.make(BigDecimal.fromStringUnsafe(String(readings.length)), QuantityUnit.one)
)
if (!Quantity.isDefined(shift)) throw new Error(shift)
const mean = QuantityPoint.translate(first, shift)
if (!Quantity.isDefined(mean)) throw new Error(mean)
strictEqual(QuantityPoint.format(mean), "247/12 °C")

// Shown to a tenth of a degree, in Fahrenheit
const shown = QuantityPoint.convertRounded(mean, QuantitySI.fahrenheit, { scale: 1, mode: "half-even" })
if (!Quantity.isDefined(shown)) throw new Error(shown)
strictEqual(QuantityPoint.format(shown), "69 °F")
