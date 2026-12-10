# effect-quantity

Money, measurements and temperatures you can trust, for [Effect](https://effect.website).

Plain numbers lose cents (`0.1 + 0.2` is `0.30000000000000004`), let you add kilometres to hours, and let you add two
temperatures. With effect-quantity none of that happens silently:

- **Exact.** Amounts are decimals, and units are exact factors (powers of ten, miles, hours, km/h). Nothing is rounded
  unless you say how.
- **Checked by the compiler.** Adding metres to seconds does not compile, and a length divided by a time is typed as
  a speed, `Quantity<{ m: 1; s: -1 }>`.
- **Temperatures done right.** A temperature is a point on a scale: two of them subtract to a difference in kelvins,
  and never add.
- **Failures you can see.** Division by zero, or an amount with no finite decimal, comes back as a typed reason
  (`"division-by-zero"`), never as an exception, and with no wrapper allocated.
- **Text in and out, your way.** Read and write quantities in your locale's notation (`19,99 €`), in compound form
  (`3 h 20 min`), in the units you choose, with your own currencies and units.
- **Effect-native.** `Equal`, `Hash`, `Order`, `Result`, `Duration`, and `effect/Schema` schemas for JSON and for
  boundaries.
- **Held to a public specification.** The tests run [quantity-spec](https://github.com/LesCommitters/quantity-spec),
  an open conformance suite for quantity libraries, and agree with every case.

```ts
import { Quantity, QuantitySI } from "@lescommitters/effect-quantity"
import { BigDecimal } from "effect"

const { km, h } = QuantitySI.units
const distance = Quantity.make(BigDecimal.fromStringUnsafe("120"), km)
const time = Quantity.make(BigDecimal.fromStringUnsafe("1.5"), h)

const speed = Quantity.divide(distance, time) // a quantity, or "division-by-zero"
if (Quantity.isDefined(speed)) {
  // a codec states how it writes what has no finite decimal: exactly, or rounded as it says
  const exactly = Quantity.codec(QuantitySI.vocabulary, { write: "fraction" })
  const inKmh = Quantity.codec(QuantitySI.vocabulary, { unit: { "m·s^-1": "km/h" }, write: "fraction" })
  const cents = Quantity.codec(QuantitySI.vocabulary, { write: { scale: 2, mode: "half-even" } })
  Quantity.encode(speed, exactly) // Result.succeed("200/9 m·s^-1"): the base unit, exactly
  Quantity.encode(speed, inKmh) // Result.succeed("80 km/h")
  Quantity.encode(speed, cents) // Result.succeed("22.22 m·s^-1")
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
may throw a `TypeError` or answer nonsense. Data from outside comes in through a codec (`Quantity.decode`) or a
schema (`QuantitySchema`), and `Quantity.isQuantity` narrows an `unknown`.

## Recipes

Every recipe below is type-checked and run by the test suite, exactly as written.

### Money: exact sums, rounding where you say, a total split to the cent

```ts
import { Dimension, Quantity } from "@lescommitters/effect-quantity"
import { BigDecimal, Result } from "effect"
import { deepStrictEqual, strictEqual } from "node:assert"

// The currencies you handle, and a codec writing them as a French invoice does, to the cent
const Money = Quantity.vocabulary({ EUR: { "€": 0 } })
const invoice = Quantity.codec(Money, { ...Quantity.notations.fr, write: { scale: 2, mode: "half-even" } })
// Text read is of a dimension known at run time only: refined to euros, it is typed as euros
const EUR = Dimension.make("EUR")
const read = (text: string) => Result.getOrThrow(Quantity.refine(Quantity.decodeUnsafe(text, invoice), EUR))
const write = (q: Quantity.Quantity) => Result.getOrThrow(Quantity.encode(q, invoice))
const cent = read("0,01 €")

// Sums are exact: no rounding happens unless you ask for it
const subtotal = Quantity.sumAll([read("19,99 €"), read("5,01 €"), read("0,10 €")])
strictEqual(write(subtotal), "25,10 €")

// VAT at 5.5 %: rounded to the cent, half to even, where you say so
const vat = Quantity.round(Quantity.timesBigDecimal(subtotal, BigDecimal.fromStringUnsafe("0.055")), {
  quantum: cent,
  mode: "half-even"
})
if (!Quantity.isDefined(vat)) throw new Error(vat)
strictEqual(write(vat), "1,38 €")

// Split a total in three to the cent: the parts sum to the total exactly
const parts = Quantity.allocate(Quantity.sum(subtotal, vat), { ratios: [1, 1, 1], quantum: cent })
if (!Quantity.isDefined(parts)) throw new Error(parts)
deepStrictEqual(parts.map(write), ["8,83 €", "8,83 €", "8,82 €"])
```

### Converting and displaying

```ts
import { Quantity, QuantitySI } from "@lescommitters/effect-quantity"
import { BigDecimal, Result } from "effect"
import { strictEqual } from "node:assert"

const { m, s, km, h } = QuantitySI.units
const distance = Quantity.make(BigDecimal.fromStringUnsafe("42195"), m)
const time = Quantity.make(BigDecimal.fromStringUnsafe("7200"), s)

// Exact arithmetic: the speed is held in m/s, whatever you display it in
const speed = Quantity.divide(distance, time)
if (!Quantity.isDefined(speed)) throw new Error(speed)

// Convert to a unit: exact, or "non-terminating" when no finite decimal exists in it
const kmh = Quantity.convert(speed, Quantity.divideUnit(km, h))
if (!Quantity.isDefined(kmh)) throw new Error(kmh)

// Display: a codec chooses the unit (keys are dimensions) and how to write what has no finite decimal
const display = Quantity.codec(QuantitySI.vocabulary, {
  write: { scale: 1, mode: "half-even", minimum: 0 },
  unit: { "m·s^-1": "km/h", m: ["m", "km"] }
})
const write = (q: Quantity.Quantity) => Result.getOrThrow(Quantity.encode(q, display))
strictEqual(write(speed), "21.1 km/h")
strictEqual(write(distance), "42.2 km")
strictEqual(write(Quantity.make(BigDecimal.fromStringUnsafe("800"), m)), "800 m")
```

### Storing: JSON, one dimension at a boundary, text

```ts
import { Dimension, Quantity, QuantitySchema, QuantitySI } from "@lescommitters/effect-quantity"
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
const text = Quantity.codec(QuantitySI.vocabulary, { write: "fraction" })
const written = Result.getOrThrow(Quantity.encode(mass, text))
strictEqual(written, "1.25 kg")
strictEqual(Quantity.equals(Quantity.decodeUnsafe(written, text), mass), true)
```

### Compound amounts: `3 h 20 min`

```ts
import { Dimension, Quantity, QuantitySI } from "@lescommitters/effect-quantity"
import { Result } from "effect"
import { strictEqual } from "node:assert"

// "3 h 20 min" is one amount in several units: a codec reads it when asked to
const plain = Quantity.codec(QuantitySI.vocabulary, { write: "fraction" })
const refused = Quantity.decode("3 h 20 min", plain)
strictEqual(
  Result.isFailure(refused) && refused.failure.message,
  "Invalid Quantity \"3 h 20 min\": a compound amount (1 h 30 min): read with { read: { compound: true } }"
)

const lenient = Quantity.codec(QuantitySI.vocabulary, { write: "fraction", read: { compound: true } })
// read, then refined to a time: its dimension is known at run time only
const duration = Result.getOrThrow(Quantity.refine(Quantity.decodeUnsafe("3 h 20 min", lenient), Dimension.make("s")))
const minutes = Quantity.convert(duration, QuantitySI.units.min)
if (!Quantity.isDefined(minutes)) throw new Error(minutes)
strictEqual(Quantity.format(minutes), "12000 s")
strictEqual(
  Result.getOrThrow(
    Quantity.encode(minutes, Quantity.codec(QuantitySI.vocabulary, { write: "fraction", unit: { s: "min" } }))
  ),
  "200 min"
)
```

### Temperatures: points on a scale

```ts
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
```

## Modules

| Module             | What it holds                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------ |
| `Dimension`        | dimensions as exponents of base dimensions, at compile time and at run time                |
| `Quantity`         | quantities, units, vocabularies, text codecs, exact arithmetic, rounding, allocation       |
| `QuantityPoint`    | points on affine scales (temperatures)                                                     |
| `QuantitySI`       | the SI vocabulary (generated from the specification's), temperature scales, `Duration`     |
| `QuantitySchema`   | `effect/Schema` schemas for dimensions and quantities, checks, and representation revivers |
| `QuantityCompiler` | compiled writers for `Quantity` encoders                                                   |

## Status

Before 1.0 the API may still change between minor versions; the [CHANGELOG](CHANGELOG.md) says what changed and how to
migrate. effect-quantity is developed as a standalone library first, to be proposed to Effect once it has proven itself
in use. To work on it, see [CONTRIBUTING](CONTRIBUTING.md).

## License

MIT
