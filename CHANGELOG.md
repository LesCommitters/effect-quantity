# Changelog

The library follows [quantity-spec](https://github.com/LesCommitters/quantity-spec): each release names the version whose
whole suite it agrees with. Until 1.0, a minor version may change behaviour; each such change is listed here.

## 0.9.2

Agrees with every case and property of quantity-spec 0.11.2.

### Performance

- Fast unboxed `Number` arithmetic paths for `sum`, `subtract`, `multiply`, `divide`, `convert`, `round`, `ratio`,
  `allocate`, and `QuantityPoint.convert` (fused `convertAndSubtract$` eliminating intermediate allocations).
- Compiled codec hot paths: inline 1–4 char unit lookup in `readSimple`, compact grouped decimal writer in
  `QuantityCompiler`, and fast zero-allocation formatting.

## 0.9.1

### Changed

- The peer range of `effect` is `^4.1.7` (was `^4.2.0`): the library needs nothing of 4.2, and CI runs every check
  but lint on the lowest Effect of the range as well.

## 0.9.0

Agrees with every case and property of quantity-spec 0.11.2.

### Added

- `Quantity.divideIntegers(x, y, mode)`: an integer divided by an integer, rounded to a whole number by the mode,
  `round(x / y, mode)` over the rationals, exactly at any size, on `bigint`s with no quantity built (for generated
  code, such as a compiler's runtime). It gives the integer, `"division-by-zero"`, or `"inexact"` when the mode may be
  `"unnecessary"`; it never throws. The suite's family `integer-quotients` (quantity-spec D92) holds it, case by case.

## 0.8.0

Agrees with every case and property of quantity-spec 0.10.0.

### Changed

- **Two kinds do not compile together in `Quantity` either.** Where the types name two kinds (values of
  `QuantityKind`), `Quantity.sum`, `subtract`, the comparisons, `min`, `max`, `ratio`, `ratioRounded`, `remainder`,
  `round`, `allocate`, `split`, `between`, `clamp`, `equalsWithin`, `equalsWithinRelative`, `isMultipleOf` and `equals` refuse
  them at compile time, as `QuantityKind`'s operations do; they used to compile and throw. A value of no kind beside
  one of a kind still compiles, and takes its kind. Values whose kinds the types do not see (read, or of a unit naming
  a kind) are still refused at run time. `Equal` and `Quantity.Order` still compare values only.

## 0.7.0

Agrees with every case and property of quantity-spec 0.10.0.

### Changed

Kinds are the core's: a unit may name a kind of quantity (VIM 1.2), and `Quantity` tells kinds apart.

- **Two kinds are refused.** `Quantity.sum`, `subtract`, comparisons, `min`, `max`, `clamp`, `sumAll`, `round` and
  `allocate` throw `QuantityError` on two kinds of one dimension: `1 Gy + 1 Sv`, `1 Hz + 1 Bq`, `1 N·m + 1 J`. A value
  of no kind takes the other's kind (`1 Gy + 1 m^2·s^-2` is an absorbed dose). Products and quotients have no kind;
  conversions, scaling and roundings keep it. `QuantitySI.vocabulary` names the SI's kinds (Hz, Bq, Gy, Sv, N·m…).
- **`Equal` is unchanged**: equality, hashing and `Quantity.Order` (the total order for sorting) compare values only, so `1 Gy` equals `1 Sv` as a
  value; the operations above are where kinds are refused.
- **Writing keeps the kind** (quantity-spec D88). A value is written in a text of its kind, else of none, never of
  another's: `1000 N·m` is written `1000 N·m` (not `1 kJ`), `3000000 Bq` `3000000 Bq` (not `3 MHz`), `5000 Hz` `5 kHz`. A value of no kind is
  written in texts naming none: `1 s^-1`, not `1 Hz`; `kg·m^2·s^-2`, not `J`. Read `1 Hz` to get a frequency. A
  codec preference or ladder naming another kind is skipped for that value.
- **`QuantityKind` is the typed layer over the core.** A value of a kind is the `Quantity` itself, its unit naming
  the kind, with the kind in its type: no wrapper, so every `Quantity` function takes it. The operations are the
  core's, typed to one kind.

| 0.6.0 | 0.7.0 |
| --- | --- |
| `x.quantity` | `x` (a value of a kind is a `Quantity`) |
| `x.kind` | `x.unit.kind` |
| `String(x)`, `"NetPrice(12.5 EUR)"` | `Quantity.format(x)`, `"12.5 EUR"` |
| `Equal.equals(Net("1"), Gross("1"))`, `false` | `true` (the values); `QuantityKind.sum(net, gross)` does not compile, `Quantity.sum` throws |
| `Gross.check(net)` | refused: `Gross.check(QuantityKind.forget(net))` crosses kinds explicitly |
| `QuantitySchema.Kinded` encodes `x.quantity` | encodes `x`; `QuantityOf`'s JSON form carries `kind` |

### Added

- `QuantityUnit.withKind(unit, kind)`: the unit naming a kind, or none (`undefined`).
- `QuantityCodec.withKinds(vocabulary, { Gy: "absorbed dose", Sv: "dose equivalent" })`: a vocabulary whose texts
  name kinds; a text named again names its new kind. A ratio of one dimension written as one (`m/m`) reads as
  `ratio of m`.
- `QuantityCodec.declare` and codec vocabularies take `[symbol, factor, kind]` (quantity-spec D89); merging two
  vocabularies refuses a text naming two kinds.

## 0.6.0

Agrees with every case and property of quantity-spec 0.9.6.

### Changed

`QuantityKind` is simpler: a kind makes, checks and maps its values, and the operations are the same for every kind,
written once in the module. The module is `@stability unstable`; 0.5.1 is its only earlier release.

| 0.5.1 | 0.6.0 |
| --- | --- |
| `Net.sum(a, b)`, `Net.subtract`, `Net.min`, `Net.max` | `QuantityKind.sum(a, b)`, `subtract`, `min`, `max` (dual: `pipe(a, QuantityKind.sum(b))`) |
| `Net.negate`, `Net.times`, `Net.convert` | `QuantityKind.negate`, `times`, `convert` |
| `Net.Order`, `Net.Equivalence` | `QuantityKind.Order`, `QuantityKind.Equivalence`, for any one kind |
| `Net.make(amount)` | `Net(amount)` |
| `Net.from(q)` | `Net.check(q)`: `"inexact"` off the kind's step, the value itself when the type proves the step |
| `Net.read(text)`, a `Result` | `Net.check` on a quantity read with `QuantityCodec` or `QuantitySchema` |
| `QuantityKind.Binary<A>` | `QuantityKind.Binary`, generic over the kind |

### Added

- `Net.map(x, f)`: a value of the kind whose quantity `f` gives, a function within the dimension, checked again: the
  function's reason, or `"inexact"` off the step unless `f`'s type proves it (a rounding to the step). A discount, a
  rounding, any computation that stays a net price.
- `QuantitySchema.Kinded(Net, from)`: a schema for the values of a kind, from a schema of its quantities, whose wire
  format it keeps (`QuantityFromAmount(euro)` stores `"12.50"`); decoding fails off the kind's step, encoding a value of
  another kind fails.

## 0.5.1

Agrees with every case and property of quantity-spec 0.9.6.

### Added

- `QuantityKind`: kinds of quantity, quantities of one dimension that mean different things (a net and a gross price,
  a torque and an energy; VIM 1.2). `QuantityKind.make("NetPrice", euro, { step: Cent })` declares a kind: `Net("1200")`
  is a value of it (amounts as text, `bigint` or `BigDecimal`, never `number`), `Net.read` returns a `Result` for
  text from outside, `Net.from` and `Net.check` give a quantity the kind. Its values are values of their own, equal
  only to the same kind and quantity; `Net.sum`, `subtract`, `min`, `max`, `negate`, `times`, `convert`, `Order` and
  `Equivalence` keep the kind and refuse another, by the types and at run time. A product has no kind:
  `QuantityKind.forget` gives the quantity. The `Quantity` core is unchanged and still tells no kinds apart
  (`dimensions-only`).

## 0.5.0

Agrees with every case and property of quantity-spec 0.9.6.

### Removed

The names 0.4.0 moved out of `Quantity` and kept there as deprecated aliases are gone, as 0.4.0 announced. Each is
the same binding in its new home, so a rename is the whole migration.

| Removed | Use |
| --- | --- |
| `Quantity.makeUnit` | `QuantityUnit.make` |
| `Quantity.defineUnit` | `QuantityUnit.define` |
| `Quantity.multiplyUnit` | `QuantityUnit.multiply` |
| `Quantity.divideUnit` | `QuantityUnit.divide` |
| `Quantity.powUnit` | `QuantityUnit.pow` |
| `Quantity.invertUnit` | `QuantityUnit.invert` |
| `Quantity.formatUnit` | `QuantityUnit.format` |
| `Quantity.refineUnit` | `QuantityUnit.refine` |
| `Quantity.parseUnit` | `QuantityUnit.parse` |
| `Quantity.parseUnitUnsafe` | `QuantityUnit.parseUnsafe` |
| `Quantity.UnitEquivalence` | `QuantityUnit.Equivalence` |
| `Quantity.isUnit` | `QuantityUnit.isUnit` |
| `Quantity.one` | `QuantityUnit.one` |
| `Quantity.toScale` | `QuantityUnit.toExponent` |
| `Quantity.Unit` | `QuantityUnit.Unit` |
| `Quantity.Exponent` | `QuantityUnit.Exponent` |
| `Quantity.makeCodec` | `QuantityCodec.make` |
| `Quantity.codec`, `decoder`, `encoder`, `notations`, `readings`, `decode`, `decodeUnsafe`, `encode`, `isVocabulary`, `makeVocabulary`, `merge`, `vocabulary` | the same name in `QuantityCodec` |
| the types `Quantity.Codec`, `CodecBase`, `CodecCheck`, `CodecOptions`, `Decimals`, `Decoded`, `Decoder`, `DecoderOptions`, `DimensionsOf`, `Encoder`, `EncoderOptions`, `Marks`, `Merged`, `PlainMarks`, `Precision`, `ReadOptions`, `SignificantDigits`, `UnitChoice`, `UnitTable`, `UnitText`, `Vocabulary`, `VocabularyCheck`, `VocabularyDefinition`, `VocabularyUnits`, `Write` | the same name in `QuantityCodec` |
| a unit's `scale` | its `exponent` |

## 0.4.2

Agrees with every case and property of quantity-spec 0.9.6.

### Added

- Multiples of a step in types (quantity-spec D85). `Quantity.step("Nickel", chf("0.05"))` names a positive quantity, a
  `Quantity.Step<D, "Nickel">`; rounding to it (`round`, `floor`, `ceil`, `truncate`, `convertRounded`,
  `divideRounded`) gives a `Quantity.MultipleOf<D, "Nickel">`, with no `"out-of-domain"` for the quantum since a step is
  positive. `sum`, `sumAll`, `subtract`, `min`, `max` and `clamp` of multiples of one step, and `negate`, `abs`, `times`,
  `timesBigInt` and `convert` of one, keep the mark; other operations give a plain quantity. The mark is in the type
  only: a multiple is the quantity itself, accepted wherever a quantity is.
- `Quantity.isMultipleOf(x, quantum)`: whether a quantity is a whole number of a quantum, whatever their units; with a
  step, a guard for values from outside, data-last for a filter.

## 0.4.1

Agrees with every case and property of quantity-spec 0.9.4.

### Added

- A rounding to a step that is no power of ten (quantity-spec D84): `convertRounded`, `divideRounded` and
  `ratioRounded` take `{ quantum, mode }` in place of `{ scale, mode }`, the result the multiple of the quantum the mode
  chooses (cash rounding to `0.05 CHF`, a ratio to the quarter). `Quantity.QuantumRounding` and
  `Quantity.NumberRounding` (a ratio's step, a number) name the shapes; a step named by both a scale and a quantum is a
  type error.

## 0.4.0

Agrees with every case and property of quantity-spec 0.9.2.

`Quantity` was one flat module of some 130 names, quantities, units, vocabularies and codecs together. It is now three,
and nothing is removed yet: every moved or renamed name stays in `Quantity`, marked `@deprecated`, as the same binding,
until 0.5.0.

### Added

- `QuantityUnit`: units, with the bare verbs `Dimension` has: `make`, `define`, `multiply`, `divide`, `pow`, `invert`,
  `format`, `refine`, `parse`, `parseUnsafe`, `Equivalence`, `isUnit`, `one`, and the types `Unit` and `Exponent`.
- `QuantityCodec`: vocabularies, codecs and notations, and reading and writing text: `vocabulary`, `makeVocabulary`,
  `isVocabulary`, `merge`, `codec`, `decoder`, `encoder`, `make`, `notations`, `readings`, `decode`, `decodeUnsafe`,
  `encode`, and their types.
- `Unit.exponent`: the power of ten of a unit's factor.
- `QuantityPoint.between` and `QuantityPoint.clamp`, as `Quantity` has them: a point within a range of points of its
  dimension, on any scales, the bounds included; clamping to an empty range is `"out-of-domain"` (quantity-spec D82).

### Changed

- A unit's power of ten is its `exponent`, not its `scale`: `QuantityUnit.Exponent`, `QuantityUnit.toExponent`, and the
  field `exponent`. `scale` collided with `QuantityPoint.Scale`, a temperature scale. The rounding option `scale` in
  `{ scale, mode }` is the number of decimal places, the specification's name, and does not change; nor does the
  `scale` field of the JSON form `QuantitySchema` writes, which is stored data.
- Refusals and type errors that name a function name its new place (`QuantityCodec.notations`, `QuantityUnit.one`).

### Deprecated

- Every name in the table below, in `Quantity`, and the unit's `scale` field. They are removed in 0.5.0.

### Migrating: 0.3 to 0.4

Nothing breaks: the old names work, and editors strike them through. To move:

| 0.3                                                                                                                                                                                                        | 0.4                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `Quantity.Unit`                                                                                                                                                                                            | `QuantityUnit.Unit`                                                                                  |
| `Quantity.makeUnit`, `defineUnit`                                                                                                                                                                          | `QuantityUnit.make`, `define`                                                                        |
| `Quantity.multiplyUnit`, `divideUnit`, `powUnit`, `invertUnit`                                                                                                                                             | `QuantityUnit.multiply`, `divide`, `pow`, `invert`                                                   |
| `Quantity.formatUnit`, `refineUnit`                                                                                                                                                                        | `QuantityUnit.format`, `refine`                                                                      |
| `Quantity.parseUnit`, `parseUnitUnsafe`                                                                                                                                                                    | `QuantityUnit.parse`, `parseUnsafe`                                                                  |
| `Quantity.UnitEquivalence`, `isUnit`, `one`                                                                                                                                                                | `QuantityUnit.Equivalence`, `isUnit`, `one`                                                          |
| `Quantity.Scale`, `toScale`, `unit.scale`                                                                                                                                                                  | `QuantityUnit.Exponent`, `toExponent`, `unit.exponent`                                               |
| `Quantity.vocabulary`, `makeVocabulary`, `isVocabulary`, `merge`                                                                                                                                           | `QuantityCodec.vocabulary`, `makeVocabulary`, `isVocabulary`, `merge`                                |
| `Quantity.codec`, `decoder`, `encoder`, `makeCodec`                                                                                                                                                        | `QuantityCodec.codec`, `decoder`, `encoder`, `make`                                                  |
| `Quantity.notations`, `readings`, `decode`, `decodeUnsafe`, `encode`                                                                                                                                       | the same names in `QuantityCodec`                                                                    |
| `Quantity.Vocabulary`, `Codec`, `CodecBase`, `Decoder`, `Encoder`, `Decoded`, `DimensionsOf`, `Marks`, `PlainMarks`, `Merged`, `UnitTable`, `VocabularyCheck`, `VocabularyDefinition`, `VocabularyUnits` | the same names in `QuantityCodec`                                                                    |
| `Quantity.CodecOptions`, `CodecCheck`, `DecoderOptions`, `EncoderOptions`, `ReadOptions`, `Write`, `Precision`, `Decimals`, `SignificantDigits`, `UnitChoice`, `UnitText`                                  | the same names in `QuantityCodec`                                                                    |

`Quantity.make`, `multiply`, `divide`, `pow`, `format`, `refine` and `Equivalence` are about quantities and stay.

## 0.3.4

Agrees with every case and property of quantity-spec 0.9.1.

### Added

- `QuantityPoint` compares as `Quantity` does: `isLessThanOrEqualTo`, `isGreaterThanOrEqualTo`, `min`, `max` and
  `equals`, on any scales of one dimension, ties to the first.
- `Dimension.DimensionMismatch<Expected, Received>`: a mismatch reads as both dimensions in a compile error, in a pipe
  too.

### Changed

- `Quantity` no longer exports its internal helpers (`canonicalAmount`, `compilerAccess`, `CompiledWriter`,
  `Notation`), which were marked internal.
- Documentation categories follow Effect's.

### Fixed

- `sumAll` of a list literal whose quantities are all generic calls (`sumAll([multiply(price, count), …])`) compiles
  again, with the dimension it sums; 0.3.2's refusals keep their causes.
- Refusals name what goes there:
  - a malformed amount in `QuantitySchema`: `Expected a decimal amount, as "12.5"`, not a regular expression;
  - an invalid rounding mode lists the modes, in a codec and in an operation;
  - an amount in another notation points to `Quantity.notations`;
  - `refine` and `refineUnit`: `expected a quantity of m, got a quantity of kg`;
  - at compile time, a temperature (a `QuantityPoint`) where a quantity goes, a vocabulary passed to `encode`, and
    a number passed to `multiply` or `divide` each say what to use instead.

### Documented

- The README is a guide to the library; migrations moved to this changelog, development to CONTRIBUTING.md.
- Recipes: a cart whose invoice rounds each amount it prints and adds the rounded amounts, currencies with a rate and
  minor units, reading what people type, the mean of temperatures, and what `format` writes.
- `QuantitySI.units` lists its symbols by dimension (generated with the vocabulary); `RoundingMode` names its modes.
- `times`, `timesBigInt`, `timesBigDecimal` and `timesNumber` point to each other.

## 0.3.2

Agrees with every case and property of quantity-spec 0.9.1.

### Added

- `QuantitySchema.QuantityOf(dimension)`: quantities of one dimension, typed with it; a quantity of another is refused
  with `Expected a Quantity of EUR, got a Quantity of m`, where `Schema.refine(Quantity.hasDimension(d))` said
  `Expected <filter>`.
- `sumAll` takes an array guarded non-empty (`Array.isReadonlyArrayNonEmpty`).
- README recipes, each a file of `examples/recipes` run by the tests: money, converting and displaying, storing,
  compound amounts, temperatures.

### Fixed

- Type errors name their cause: `sumAll` of an array says it may be empty (it said "refine the quantity first"); a
  codec's unit key that is a unit (`"m/s"`, `"€"`) says a key is a dimension (it said "preferred unit of another
  dimension"), at compile time and at runtime, where that refusal now reads `Invalid Codec: …` as the others do.

## 0.3.1

Agrees with every case and property of quantity-spec 0.9.1.

### Fixed

- A refusal's message tells the reason it names: the form a reading option would read and that option
  (`"3 h 20 min"`: a compound amount, read with `{ read: { compound: true } }`, where it said `unknown unit "h 20 min"`),
  a unit alone, or the amounts the codec reads (`"12.50 EUR"` by a French codec). The text is quoted once.
- A host error is never a `QuantityError`: only an exponent past the range is `"out-of-range"` in unit arithmetic.

### Documented

- The types are the contract: functions do not check their arguments' kinds at run time (README). Type tests pin
  it: a number, an amount, a text, a unit or a point where a quantity goes is refused, data-first and data-last, and
  `QuantityPoint` has its own (points and quantities never in each other's place, nor across dimensions).

## 0.3.0

Agrees with every case and property of quantity-spec 0.9.0.

### Breaking

- A codec states how it writes a value with no finite decimal in the unit written (quantity-spec D79), with no
  default: `write: "fraction"` (exactly: a decimal where one is finite, else a reduced fraction, read back), a
  precision, or one per dimension with `"*"` for the others. It replaces `fractions` and `precision`, which are
  refused at runtime rather than ignored, as is any option a codec has not (quantity-spec D80). A codec or encoder of a vocabulary without `write` does not compile, and
  fails when made from options known only at runtime. See Migrating below.
- A vocabulary reads and writes nothing: it is a `Decoder`, no longer an `Encoder`; `encode` takes a codec.
- `WritingReason` drops `"non-terminating"`: every codec writes what has no finite decimal as it states.

### Added

- The rounding mode `"unnecessary"`, for `round`, `prorate`, `convertRounded`, `divideRounded`, `ratioRounded` and a
  codec's precision: the value when rounding would not change it, else `"inexact"`, named in the outcome's type only
  when the mode may be `"unnecessary"` (`RoundingMode`, `InexactBy`). A codec rounding so refuses the excess decimals
  its reading would round.
- `merge` keeps the `write` one side states, refuses two different ones, and gives a vocabulary when neither writes
  (`Merged`, `CodecBase`).
- `toCompact` takes a vocabulary.

### Migrating: a codec states how it writes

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

### Removed

- The units-golden runner and its copy: that dataset is archived, superseded by quantity-spec, whose suite this
  library runs and which carries its cases.

## 0.2.0

Agrees with every case and property of quantity-spec 0.8.0.

### Breaking

- A codec writes the value, never the unit it was held in: `1 km` and `1000 m` are equal, so they are written alike.
  The unit option `"as-is"` is gone, the default is `"base"`, and a dimension left out of `{ unit: { … } }` is written
  in its base unit. See Migrating below.
- A number of dimension one is written alone, never with a special name for one (`rad`, `sr`).
- Reading and writing refusals name their reason (`QuantityError` carries it); bounds carry theirs.

### Added

- A preferred unit may be written of symbols (`{ unit: { "m·s^-1": "km/h" } }`), its dimension checked at compile time.
- Ladders: `{ unit: { m: ["mm", "m", "km"] } }` writes each value in the largest listed unit keeping it at least one.
- Precision in significant digits, which reading applies too.
- Codecs over a vocabulary of their own, codecs merged and paired (an encoder and a decoder with their own symbols).
- Fractions keep the unit written; points on any scale written exactly, absolute zero held.
- Bounded quantity schemas persist and revive.

### Faster

- One unit chooser per codec, shared by interpreted and compiled writers: ladders about 25% faster, preferred units
  about 18%.
- A value with no finite decimal in the unit written is refused without an exception: failed writes twice as fast.
- `compact` finds its candidates once per codec and dimension (53 µs to under 1 µs a write).
- Exact arithmetic: Lehmer's gcd, conversions reduced once per pair of units, small factors in doubles, terminating
  quotients in doubles (twice as fast).

### Migrating: a codec writes the value, never the unit it was held in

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

## 0.1.1

- First published release.
