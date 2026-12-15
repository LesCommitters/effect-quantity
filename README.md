# effect-quantity

[![check](https://github.com/LesCommitters/effect-quantity/actions/workflows/check.yml/badge.svg)](https://github.com/LesCommitters/effect-quantity/actions/workflows/check.yml)
[![npm](https://img.shields.io/npm/v/@lescommitters/effect-quantity)](https://www.npmjs.com/package/@lescommitters/effect-quantity)
[![quantity-spec](https://img.shields.io/badge/quantity--spec-every%20case-brightgreen)](https://github.com/LesCommitters/quantity-spec)
[![license](https://img.shields.io/npm/l/@lescommitters/effect-quantity)](LICENSE)

Exact money, measurements and temperatures for [Effect](https://effect.website): no cent lost to floating point,
no euros added to kilometres, and nothing rounded unless you name how.

An invoice, totalled and split three ways:

```ts
import { Dimension, Quantity, QuantitySI, QuantityUnit } from "@lescommitters/effect-quantity"
import { BigDecimal } from "effect"
import { deepStrictEqual, strictEqual } from "node:assert"

const euro = QuantityUnit.make(Dimension.make("EUR"))
const eur = (amount: string) => Quantity.make(BigDecimal.fromStringUnsafe(amount), euro)

// Exact: in floating point, 49.99 + 0.10 + 0.20 is 50.290000000000006
const total = Quantity.sumAll([eur("49.99"), eur("0.10"), eur("0.20")])
strictEqual(Quantity.format(total), "50.29 EUR")

// Split three ways: the parts are whole cents, and they sum back to the total exactly. allocate returns the parts,
// or the reason there are none: a value, never an exception
const parts = Quantity.allocate(total, { ratios: [1, 1, 1], quantum: eur("0.01") })
if (!Quantity.isDefined(parts)) throw new Error(parts)
deepStrictEqual(parts.map(Quantity.format), ["16.77 EUR", "16.76 EUR", "16.76 EUR"])

// Checked by the compiler: euros and kilometres do not add
const distance = Quantity.make(BigDecimal.fromStringUnsafe("12"), QuantitySI.units.km)
// @ts-expect-error: a quantity of EUR plus a quantity of m does not type-check
const _nonsense = () => Quantity.sum(total, distance)
```

## Install

With `effect` 4.1.7 or later as a peer:

```sh
pnpm add effect @lescommitters/effect-quantity
```

## Why effect-quantity

- **Exact.** Amounts are decimals, and units are exact factors (powers of ten, miles, hours, km/h). A result with no
  finite decimal stays exact (`200/9 m·s^-1`) until you round it, in the mode you name.
- **Checked by the compiler.** Metres and seconds do not add, and a length divided by a time is typed as a speed,
  `Quantity<{ m: 1; s: -1 }>`.
- **Money that adds up.** Eleven rounding modes, from half-even (banker's) to `"unnecessary"`. Allocations, splits and
  prorations whose parts always sum back to the total.
- **Failures are values.** Division by zero or an amount out of range comes back as a typed reason, never as an
  exception, and success allocates nothing.
- **Text in and out, your way.** Your locale's notation (`19,99 €`), compound amounts (`3 h 20 min`), the units you
  choose. What is written reads back as the same value.
- **The physics, not just the arithmetic.** Temperatures are points on a scale, so two of them subtract but never add.
  Kinds keep apart what shares a dimension: a torque is not an energy, a net price is not a gross price.
- **Effect-native.** `Equal`, `Hash`, `Order`, `Result`, `Duration`, and `effect/Schema` schemas for JSON and for
  boundaries.

## Built to be relied on

- **Held to a public specification.** The tests run [quantity-spec](https://github.com/LesCommitters/quantity-spec),
  an open conformance suite of over 100,000 cases derived from the mathematics and physics of quantities, and agree
  with every one. The suite alone reaches every statement and every branch of the library, and CI holds it there.
  Its Lean 4 sibling, [quantity](https://github.com/LesCommitters/quantity), proves its laws and passes the same suite.
- **Tested from every side.** Property tests against independent references, over 1,300 type-level assertions, and
  every example in the API documentation and in this README, run as a test exactly as written.
- **Fast.** A sum or a comparison takes about 50 ns, and reading or writing a text about 120 ns (Apple M4 Max,
  Node 26). Values are plain objects with no wrapper per operation, and writers can be compiled.
- **Released with care.** Every release is built and published by CI, with npm provenance. The
  [CHANGELOG](CHANGELOG.md) says what changed in each one, and how to migrate.

## Failures are values

An operation that can fail for a known reason returns an `Outcome`: the value itself, or a string literal naming the
reason (`"division-by-zero"`, `"out-of-range"`, `"non-terminating"`, …), and allocates nothing when it succeeds.
Narrow it with `Quantity.isDefined`, or turn it into a `Result` where you compose with Effect:

```ts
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
```

Data from outside comes in through a codec (`QuantityCodec.decode`) or a schema (`QuantitySchema`), which check it, and
`Quantity.isQuantity` narrows an `unknown`.

## Recipes

Every recipe is type-checked and run by the test suite, exactly as written.

### Money: exact sums, rounding where you say, a total split to the cent

```ts
import { Dimension, Quantity, QuantityCodec } from "@lescommitters/effect-quantity"
import { BigDecimal, flow, pipe, Result } from "effect"
import { deepStrictEqual, strictEqual } from "node:assert"

// The currencies you handle, and a codec writing them as a French invoice does, to the cent
const Money = QuantityCodec.vocabulary({ EUR: { "€": 0 } })
const invoice = QuantityCodec.codec(Money, { ...QuantityCodec.notations.fr, write: { scale: 2, mode: "half-even" } })
// Text read is of a dimension known at run time only: refined to euros, it is typed as euros. Helpers defined once
// are flows: their steps are built once, not on every call
const EUR = Dimension.make("EUR")
const read = flow(QuantityCodec.decode(invoice), Result.flatMap(Quantity.refine(EUR)), Result.getOrThrow)
const write = flow(QuantityCodec.encode(invoice), Result.getOrThrow)
const cent = read("0,01 €")

// Sums are exact: no rounding happens unless you ask for it
const subtotal = Quantity.sumAll([read("19,99 €"), read("5,01 €"), read("0,10 €")])
strictEqual(write(subtotal), "25,10 €")

// VAT at 5.5 %: rounded to the cent, half to even, where you say so; a computation from a value is a pipe
const vat = pipe(
  subtotal,
  Quantity.timesBigDecimal(BigDecimal.fromStringUnsafe("0.055")),
  Quantity.round({ quantum: cent, mode: "half-even" })
)
if (!Quantity.isDefined(vat)) throw new Error(vat)
strictEqual(write(vat), "1,38 €")

// Split a total in three to the cent: the parts sum to the total exactly
const parts = Quantity.allocate(Quantity.sum(subtotal, vat), { ratios: [1, 1, 1], quantum: cent })
if (!Quantity.isDefined(parts)) throw new Error(parts)
deepStrictEqual(parts.map(write), ["8,83 €", "8,83 €", "8,82 €"])
```

### Converting and displaying

```ts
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
```

### Reading what people type

```ts
import { Dimension, Quantity, QuantityCodec, QuantitySI } from "@lescommitters/effect-quantity"
import { Result } from "effect"
import { strictEqual } from "node:assert"

// People type amounts in their notation: a decoder reads the notation it is made with
const french = QuantityCodec.decoder(QuantitySI.vocabulary, { ...QuantityCodec.notations.fr })
const english = QuantityCodec.decoder(QuantitySI.vocabulary, { ...QuantityCodec.notations.en })

// A length from a form: read, then refined to a length, or refused with a message to show
const length = (text: string, decoder: QuantityCodec.Decoder) =>
  QuantityCodec.decode(text, decoder).pipe(Result.flatMap(Quantity.refine(Dimension.make("m"))))
const shown = (text: string, decoder: QuantityCodec.Decoder) =>
  Result.match(length(text, decoder), { onSuccess: Quantity.format, onFailure: (e) => e.message })

strictEqual(shown("12,5 km", french), "12500 m")
strictEqual(shown("1,234.5 m", english), "1234.5 m")
strictEqual(shown("12.5 kg", english), "expected a quantity of m, got a quantity of kg")
strictEqual(shown("12.5 kmm", english), "Invalid Quantity \"12.5 kmm\": unknown unit \"kmm\"")
strictEqual(
  shown("12.5 km", french),
  "Invalid Quantity \"12.5 km\": invalid amount: this codec reads amounts written as \"1\u202F234,5\"; for another notation, make it with one of QuantityCodec.notations (en, fr, de, ch, si, in)"
)
```

### Storing: JSON, one dimension at a boundary, text

```ts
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
```

### Temperatures: points on a scale

```ts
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
```

## Going further

### Currencies: a rate is a quantity, minor units

```ts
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
```

### Compound amounts: `3 h 20 min`

```ts
import { Dimension, Quantity, QuantityCodec, QuantitySI } from "@lescommitters/effect-quantity"
import { Result } from "effect"
import { strictEqual } from "node:assert"

// "3 h 20 min" is one amount in several units: a codec reads it when asked to
const plain = QuantityCodec.codec(QuantitySI.vocabulary, { write: "fraction" })
const refused = QuantityCodec.decode("3 h 20 min", plain)
strictEqual(
  Result.isFailure(refused) && refused.failure.message,
  "Invalid Quantity \"3 h 20 min\": a compound amount (1 h 30 min): read with { read: { compound: true } }"
)

const lenient = QuantityCodec.codec(QuantitySI.vocabulary, { write: "fraction", read: { compound: true } })
// read, then refined to a time: its dimension is known at run time only
const duration = Result.getOrThrow(
  Quantity.refine(QuantityCodec.decodeUnsafe("3 h 20 min", lenient), Dimension.make("s"))
)
const minutes = Quantity.convert(duration, QuantitySI.units.min)
if (!Quantity.isDefined(minutes)) throw new Error(minutes)
strictEqual(Quantity.format(minutes), "12000 s")
strictEqual(
  Result.getOrThrow(
    QuantityCodec.encode(minutes, QuantityCodec.codec(QuantitySI.vocabulary, { write: "fraction", unit: { s: "min" } }))
  ),
  "200 min"
)
```

### A cart: whole cents in the types

```ts
import { Dimension, Quantity, QuantityCodec, QuantitySI, QuantityUnit } from "@lescommitters/effect-quantity"
import { BigDecimal, flow, Result } from "effect"
import { deepStrictEqual, strictEqual } from "node:assert"

// A price is per item: euros divided by items, so a price times a count is euros, and nothing else compiles
const euro = QuantityUnit.make(Dimension.make("EUR"))
const item = QuantityUnit.make(Dimension.make("item"))
const price = (amount: string) => Quantity.make(BigDecimal.fromStringUnsafe(amount), QuantityUnit.divide(euro, item))
const count = (amount: string) => Quantity.make(BigDecimal.fromStringUnsafe(amount), item)

// An invoice rounds each amount it prints to the cent, then adds the rounded amounts: what it prints adds up.
// The cent is a step: rounding to it cannot fail, and its type says it is whole cents, as sums of whole cents are
const Cent = Quantity.step("Cent", Quantity.make(BigDecimal.fromStringUnsafe("0.01"), euro))
type Cents = Quantity.MultipleOf<{ readonly EUR: 1 }, "Cent">
const toCent = (amount: Quantity.Quantity<{ readonly EUR: 1 }>): Cents =>
  Quantity.round(amount, { quantum: Cent, mode: "half-even" })
const lines = [
  toCent(Quantity.multiply(price("0.333"), count("3"))),
  toCent(Quantity.multiply(price("5.01"), count("2")))
] as const
const subtotal: Cents = Quantity.sumAll(lines)

// A percentage is a number with a unit of dimension one: euros times 20 % is euros
const vat = toCent(Quantity.multiply(subtotal, Quantity.make(BigDecimal.fromStringUnsafe("20"), QuantitySI.units["%"])))
const total: Cents = Quantity.sum(subtotal, vat)

// Written with the mode "unnecessary": a codec that rounds nothing, so an amount off the cent would be refused
const Money = QuantityCodec.vocabulary({ EUR: { "€": 0 } })
const receipt = QuantityCodec.codec(Money, { write: { scale: 2, mode: "unnecessary" } })
const write = flow(QuantityCodec.encode(receipt), Result.getOrThrow)
deepStrictEqual(lines.map(write), ["1.00 €", "10.02 €"])
strictEqual(write(subtotal), "11.02 €")
strictEqual(write(vat), "2.20 €")
strictEqual(write(total), "13.22 €")
```

### Kinds: a net price is not a gross price

```ts
import { Dimension, Quantity, QuantityKind, QuantityUnit } from "@lescommitters/effect-quantity"
import { BigDecimal } from "effect"
import { strictEqual } from "node:assert"

// A net and a gross price are both euros to a dimension (as a torque and an energy are both N·m): as kinds, they
// are quantities that do not mix
const euro = QuantityUnit.make(Dimension.make("EUR"))
const Cent = Quantity.step("Cent", Quantity.make(BigDecimal.fromStringUnsafe("0.01"), euro))
const Net = QuantityKind.make("NetPrice", euro, { step: Cent })
const Gross = QuantityKind.make("GrossPrice", euro, { step: Cent })

const net = QuantityKind.sum(Net("1200"), Net("299.99"))
strictEqual(Quantity.format(net), "1499.99 EUR")
strictEqual(net.unit.kind, "NetPrice")
// QuantityKind.sum(net, Gross("1")) does not compile, nor Quantity.sum(net, Gross("1"))
// Net("0.005") throws: a net price is a whole number of cents

// Anything else is a function of the quantity: rounded to the cent, the result is a net price again
const rate = (r: string) => Quantity.make(BigDecimal.fromStringUnsafe(r), QuantityUnit.one)
const cents = { quantum: Cent, mode: "half-even" } as const
const discounted = Net.map(net, (q) => Quantity.round(Quantity.multiply(q, rate("0.9")), cents))
strictEqual(Quantity.format(discounted as Quantity.Quantity), "1349.99 EUR")

// Crossing kinds is your code, in one place: forget the kind, compute with Quantity, check the result as the other
const toGross = (price: typeof net) =>
  Gross.check(Quantity.round(Quantity.multiply(QuantityKind.forget(price), rate("1.2")), cents))
const gross = toGross(net)
strictEqual(Quantity.format(gross), "1799.99 EUR")
strictEqual(gross.unit.kind, "GrossPrice")
```

## Modules

| Module             | What it holds                                                                                  |
| ------------------ | ---------------------------------------------------------------------------------------------- |
| `Dimension`        | dimensions as exponents of base dimensions, at compile time and at run time                    |
| `Quantity`         | quantities: exact arithmetic, rounding, allocation, conversion                                 |
| `QuantityUnit`     | units: factors exact, products, quotients, powers, and units read from text                    |
| `QuantityCodec`    | vocabularies, text codecs and notations: reading and writing quantities as text                |
| `QuantityPoint`    | points on affine scales (temperatures)                                                         |
| `QuantityKind`     | kinds of quantity: one dimension, different meanings (net and gross prices, torque and energy) |
| `QuantitySI`       | the SI vocabulary (generated from the specification's), temperature scales, `Duration`         |
| `QuantitySchema`   | `effect/Schema` schemas for dimensions and quantities, checks, and representation revivers     |
| `QuantityCompiler` | compiled writers for `Quantity` encoders                                                       |

## Status

Version 0.9.1 agrees with every case of quantity-spec 0.11.2. Before 1.0 the API may still change between minor
versions. effect-quantity is developed as a standalone library
first, to be proposed to Effect once it has proven itself in use. Issues and pull requests are welcome: see
[CONTRIBUTING](CONTRIBUTING.md).

## License

MIT
