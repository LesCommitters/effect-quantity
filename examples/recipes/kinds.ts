import { Dimension, Quantity, QuantityKind, QuantityUnit } from "@lescommitters/effect-quantity"
import { BigDecimal, Equal } from "effect"
import { strictEqual } from "node:assert"

// A net and a gross price are both euros to a dimension (as a torque and an energy are both N·m): as kinds, they
// are values that do not mix
const euro = QuantityUnit.make(Dimension.make("EUR"))
const Cent = Quantity.step("Cent", Quantity.make(BigDecimal.fromStringUnsafe("0.01"), euro))
const Net = QuantityKind.make("NetPrice", euro, { step: Cent })
const Gross = QuantityKind.make("GrossPrice", euro, { step: Cent })

const net = QuantityKind.sum(Net("1200"), Net("299.99"))
strictEqual(String(net), "NetPrice(1499.99 EUR)")
strictEqual(Equal.equals(Net("1"), Gross("1")), false)
// QuantityKind.sum(net, Gross("1")) does not compile, and throws if forced
// Net("0.005") throws: a net price is a whole number of cents

// Anything else is a function of the quantity: rounded to the cent, the result is a net price again
const rate = (r: string) => Quantity.make(BigDecimal.fromStringUnsafe(r), QuantityUnit.one)
const cents = { quantum: Cent, mode: "half-even" } as const
const discounted = Net.map(net, (q) => Quantity.round(Quantity.multiply(q, rate("0.9")), cents))
strictEqual(String(discounted), "NetPrice(1349.99 EUR)")

// Crossing kinds is your code, in one place: forget the kind, compute with Quantity, check the result as the other
const toGross = (price: typeof net) =>
  Gross.check(Quantity.round(Quantity.multiply(QuantityKind.forget(price), rate("1.2")), cents))
strictEqual(String(toGross(net)), "GrossPrice(1799.99 EUR)")
