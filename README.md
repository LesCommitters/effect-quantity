# effect-quantity

Exact decimal quantities with units and compile-time dimension checks, for [Effect](https://effect.website).

- **Exact**: a quantity is a decimal amount in a unit whose factor is an exact rational (powers of ten, miles, hours,
  km/h). Nothing is rounded unless you ask; an operation that cannot be exact says why, as a value
  (`"division-by-zero"`, `"out-of-range"`), never by throwing.
- **Dimensions in the types**: adding metres to seconds does not compile; `Quantity<{ m: 1; s: -1 }>` is a speed.
- **Affine scales**: temperatures are points (`QuantityPoint`): a point plus a difference is a point, two points do not
  add.
- **Effect-native**: `Equal`, `Hash`, `Order`, `Result`, `Duration`, and schemas (`QuantitySchema`) for decoding and
  encoding quantities with `effect/Schema`.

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

Each release is built and published by CI, with npm provenance (`npm audit signatures` verifies it); the tarball is
also attached to the GitHub release.

## Outcome and Result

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

## Modules

| Module             | What it holds                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------ |
| `Dimension`        | dimensions as exponents of base dimensions, at compile time and at run time                |
| `Quantity`         | quantities, units, vocabularies, text codecs, exact arithmetic, rounding, allocation       |
| `QuantityPoint`    | points on affine scales (temperatures)                                                     |
| `QuantitySI`       | the SI vocabulary (generated from the specification's), temperature scales, `Duration`     |
| `QuantitySchema`   | `effect/Schema` schemas for dimensions and quantities, checks, and representation revivers |
| `QuantityCompiler` | compiled writers for `Quantity` encoders                                                   |

## Conformance

The library runs the public [quantity-spec](https://github.com/LesCommitters/quantity-spec) conformance suite under its
own profile (`quantity-ts`), vendored in `test/fixtures/quantity-spec` and pinned by release and SHA-256
(`pin.json`). Every case must agree; known disagreements, if any, are listed in `disagreements.txt` and the run must
find exactly those.

- `pnpm quantity-vendor <version>`: vendor a release of the suite (checked against its `SHA256SUMS`)
- `pnpm quantity-codegen`: regenerate `QuantitySI`'s vocabulary from the vendored specification; a test fails while it
  is stale

## Development

```sh
pnpm install
pnpm check        # types (effect-tsgo)
pnpm lint         # oxlint and dprint
pnpm vitest run   # tests, the conformance suite included
pnpm test-types   # type tests (tstyche)
pnpm doctest      # documentation examples
```

Releases are made by CI from a tag: push `v<version>` matching `package.json`, and the release workflow runs every
check, builds and packs the package, installs it in an empty project, and attaches it to a GitHub release and publishes it to npm by trusted
publishing (no npm token is stored), with provenance.

## Status

Unstable: the API may change between minor versions until 1.0. Developed as a standalone library first, to be proposed
for integration into Effect once it has proven itself in use.

### Migrating to 0.3.0: a codec states how it writes

Some values have no finite decimal in the unit written (80 km/h is 200/9 m/s). Writing them is a choice, so a codec
states it, with no default: `write: "fraction"` writes every value exactly (a decimal where one is finite, else a
reduced fraction that the codec reads back), a precision rounds every value as it says, and one per dimension needs
`"*"` for the dimensions it does not name. A vocabulary reads, and writes nothing.

| 0.2                                                       | 0.3                                                                    |
| --------------------------------------------------------- | ---------------------------------------------------------------------- |
| `encode(q, vocabulary)`                                   | `encode(q, codec(vocabulary, { write: "fraction" }))`                  |
| `codec(vocabulary, {})`, refusing what has no decimal     | `{ write: "fraction" }`, or a precision with the mode `"unnecessary"`  |
| `{ fractions: true }`                                     | `{ write: "fraction" }`                                                |
| `{ precision: { scale: 2, mode: "half-even" } }`          | `{ write: { scale: 2, mode: "half-even" } }`                           |
| `{ precision: { EUR: { scale: 2, mode: "half-even" } } }` | `{ write: { EUR: { scale: 2, mode: "half-even" }, "*": "fraction" } }` |
| `codec(vocabulary, notations.fr)`                         | `codec(vocabulary, { ...notations.fr, write: "fraction" })`            |
| a codec only for reading                                  | `decoder(vocabulary, { read: … })`, or `decode` with the vocabulary    |

`fractions` and `precision` are refused when given at runtime, rather than ignored. The rounding mode `"unnecessary"`
rounds nothing: `round`, `prorate`, `convertRounded`, `divideRounded`, `ratioRounded` and a codec's precision give
`"inexact"` where rounding would change the value.

### Migrating to 0.2.0: a codec writes the value, never the unit it was held in

A quantity is a value: `1 km` and `1000 m` are equal, so they are written alike. The unit option `"as-is"` is gone,
and the default is now `"base"`:

| Before                                                                 | Now                                                                              |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `encode(decode("2 k€"))` gives `2 k€`                                  | gives `2000 €`: the base unit, whatever unit the value was read or computed in   |
| `{ unit: "as-is" }`                                                    | an invalid codec: choose `"base"`, `"compact"`, or units per dimension           |
| `{ fractions: true }` writes `1/60 h` back as `1/60 h`                 | writes its value, `60 s`; with `{ fractions: true, unit: { s: "h" } }`, `1/60 h` |
| a dimension missing from `{ unit: { … } }` is written in its held unit | it is written in its base unit                                                   |

To display a value in a unit, name the unit (`{ unit: { EUR: "k€" } }`, a ladder `{ m: ["mm", "m", "km"] }`, or
`"compact"`). To give back exactly what someone typed, keep the text they typed beside the value: what was typed is
part of the input, not of the quantity.

## License

MIT
