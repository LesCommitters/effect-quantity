import { Quantity, QuantitySI } from "@lescommitters/effect-quantity"
import { BigDecimal, Effect } from "effect"
import { strictEqual } from "node:assert"

const { km, h } = QuantitySI.units
const distance = Quantity.make(BigDecimal.fromStringUnsafe("120"), km)
const none = Quantity.make(BigDecimal.fromStringUnsafe("0"), h)

// The reason is a value of the result's type: Quantity | "division-by-zero" | "out-of-range"
const speed = Quantity.divide(distance, none)
strictEqual(speed, "division-by-zero")
if (Quantity.isDefined(speed)) {
  // here, speed is a Quantity
}

// In Effect, the reason becomes the error channel
const program = Effect.fromResult(Quantity.toResult(Quantity.divide(distance, none)))
strictEqual(Effect.runSync(Effect.flip(program)), "division-by-zero")
