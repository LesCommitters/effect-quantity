# effect-quantity

Money, measurements and temperatures you can trust, for [Effect](https://effect.website).

Plain numbers lose cents (`0.1 + 0.2` is `0.30000000000000004`), let you add kilometres to hours, and let you add two
temperatures. With effect-quantity none of that happens silently:

- **Exact.** Amounts are decimals, and units are exact factors (powers of ten, miles, hours, km/h). Nothing is rounded
  unless you say how.
- **Checked by the compiler.** Adding metres to seconds does not compile, and a length divided by a time is typed as
  a speed, `Quantity<{ m: 1; s: -1 }>`.
- **Money that adds up.** Round to the cent in any of eleven modes, from half-even (banker's) to `"unnecessary"`
  (refused if it would change the value). Split a total by ratios, into equal parts or into bands (`allocate`,
  `split`, `partition`), and the parts always sum back to it; prorate a price with a single rounding. A value rounded
  to the cent is typed as a multiple of the cent, and sums of such values stay multiples.
- **Kinds that do not mix.** A gray and a sievert, a hertz and a becquerel, a net and a gross price share a dimension
  but not a meaning. Their units name their kinds, which never add or compare, at run time and, with `QuantityKind`,
  in the types. A value keeps its kind through conversions, and is written in its kind's units: `1000 N·m` is never
  printed as `1 kJ`.
- **Temperatures done right.** A temperature is a point on a scale: two of them subtract to a difference in kelvins,
  and never add.
- **Failures you can see.** Division by zero, or an amount with no finite decimal, comes back as a typed reason
  (`"division-by-zero"`), never as an exception, and with no wrapper allocated.
- **Text in and out, your way.** Read and write quantities in your locale's notation (`19,99 €`), in compound form
  (`3 h 20 min`), in the units you choose or by a ladder (`mm`, `m`, `km`), with your own currencies and units. What
  is written reads back as the same value.
- **Fast.** A sum or a comparison takes about 50 ns, and reading or writing a text about 120 ns (Apple M4 Max,
  Node 26). Values are plain objects with no wrapper per operation, and writers can be compiled.
- **Effect-native.** `Equal`, `Hash`, `Order`, `Result`, `Duration`, and `effect/Schema` schemas for JSON and for
  boundaries.
- **Held to a public specification.** The tests run [quantity-spec](https://github.com/LesCommitters/quantity-spec),
  an open conformance suite of over 100,000 cases derived from the mathematics and physics of quantities, and agree
  with every one. Its Lean 4 sibling, [lean-quantity](https://github.com/LesCommitters/lean-quantity), is held to the same
  suite.

```ts
import { Quantity, QuantityCodec, QuantitySI } from "@lescommitters/effect-quantity"
import { BigDecimal } from "effect"

const { km, h } = QuantitySI.units
const distance = Quantity.make(BigDecimal.fromStringUnsafe("120"), km)
const time = Quantity.make(BigDecimal.fromStringUnsafe("1.5"), h)

const speed = Quantity.divide(distance, time) // a quantity, or "division-by-zero"
if (Quantity.isDefined(speed)) {
  // a codec states how it writes what has no finite decimal: exactly, or rounded as it says
  const exactly = QuantityCodec.codec(QuantitySI.vocabulary, { write: "fraction" })
  const inKmh = QuantityCodec.codec(QuantitySI.vocabulary, { unit: { "m·s^-1": "km/h" }, write: "fraction" })
  const cents = QuantityCodec.codec(QuantitySI.vocabulary, { write: { scale: 2, mode: "half-even" } })
  QuantityCodec.encode(speed, exactly) // Result.succeed("200/9 m·s^-1"): the base unit, exactly
  QuantityCodec.encode(speed, inKmh) // Result.succeed("80 km/h")
  QuantityCodec.encode(speed, cents) // Result.succeed("22.22 m·s^-1")
}
```

## Install

With `effect` 4.2 or later as a peer:

```sh
pnpm add effect @lescommitters/effect-quantity
```

Every release is built and published by CI, with npm provenance.

## Failures are values

Operations that can fail for a known reason return an `Outcome`: the value itself, or a string literal naming the
reason (`"division-by-zero"`, `"out-of-range"`, `"non-terminating"`, …). Arithmetic is the hot path, and an `Outcome`
allocates nothing when the operation succeeds. Narrow it with `Quantity.isDefined`, or turn it into a `Result` or an
`Option` where you compose with Effect:

```ts
import { Quantity } from "@lescommitters/effect-quantity"
import { Effect, Result } from "effect"

const speed = Quantity.divide(distance, time) // Quantity | "division-by-zero" | "out-of-range"
if (Quantity.isDefined(speed)) {
  // speed is a Quantity
}

Quantity.toResult(Quantity.divide(distance, time)).pipe(
  Result.match({ onFailure: (reason) => reason, onSuccess: (speed) => speed })
)

Effect.gen(function*() {
  // the reason becomes the error channel
  const speed = yield* Effect.fromResult(Quantity.toResult(Quantity.divide(distance, time)))
})
```

A reason is the answer for values of the right kinds. The types are the contract, as in Effect: functions do not check
at run time that their arguments are quantities, units or points, so a value typed away (`as any`, plain JavaScript)
may throw a `TypeError` or answer nonsense. Data from outside comes in through a codec (`QuantityCodec.decode`) or a
schema (`QuantitySchema`), and `Quantity.isQuantity` narrows an `unknown`.

## Recipes

Every recipe below is type-checked and run by the test suite, exactly as written.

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

### A cart: prices per item, a percentage, an invoice that adds up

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

### Converting and displaying

```ts
import { Quantity, QuantityCodec, QuantitySI, QuantityUnit } from "@lescommitters/effect-quantity"
import { BigDecimal, flow, Result } from "effect"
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
const write = flow(QuantityCodec.encode(display), Result.getOrThrow)
strictEqual(write(speed), "21.1 km/h")
strictEqual(write(distance), "42.2 km")
strictEqual(write(Quantity.make(BigDecimal.fromStringUnsafe("800"), m)), "800 m")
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
versions; the [CHANGELOG](CHANGELOG.md) says what changed and how to migrate. effect-quantity is developed as a standalone library first, to be proposed to Effect once it has proven itself
in use. To work on it, see [CONTRIBUTING](CONTRIBUTING.md).

## License

MIT
