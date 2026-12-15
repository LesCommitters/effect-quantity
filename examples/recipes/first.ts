import { Dimension, Quantity, QuantitySI, QuantityUnit } from "@lescommitters/effect-quantity"
import { BigDecimal } from "effect"
import { deepStrictEqual, strictEqual } from "node:assert"

const euro = QuantityUnit.make(Dimension.make("EUR"))
const eur = (amount: string) => Quantity.make(BigDecimal.fromStringUnsafe(amount), euro)

// Exact: in floating point, 49.99 + 0.10 + 0.20 is 50.290000000000006
const total = Quantity.sumAll([eur("49.99"), eur("0.10"), eur("0.20")])
strictEqual(Quantity.format(total), "50.29 EUR")

// Split three ways: the parts are whole cents, and they sum back to the total exactly. allocate returns the parts
// or a reason such as "division-by-zero", never an exception: isDefined tells them apart
const parts = Quantity.allocate(total, { ratios: [1, 1, 1], quantum: eur("0.01") })
if (!Quantity.isDefined(parts)) throw new Error(parts)
deepStrictEqual(parts.map(Quantity.format), ["16.77 EUR", "16.76 EUR", "16.76 EUR"])

// Checked by the compiler: euros and kilometres do not add
const distance = Quantity.make(BigDecimal.fromStringUnsafe("12"), QuantitySI.units.km)
// @ts-expect-error: a quantity of EUR plus a quantity of m does not type-check
const _nonsense = () => Quantity.sum(total, distance)
