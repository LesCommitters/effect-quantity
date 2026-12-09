# Changelog

The library follows [quantity-spec](https://github.com/LesCommitters/quantity-spec): each release names the version whose
whole suite it agrees with. Until 1.0, a minor version may change behaviour; each such change is listed here.

## 0.2.0

Agrees with every case and property of quantity-spec 0.8.0.

### Breaking

- A codec writes the value, never the unit it was held in: `1 km` and `1000 m` are equal, so they are written alike.
  The unit option `"as-is"` is gone, the default is `"base"`, and a dimension left out of `{ unit: { … } }` is written
  in its base unit. See the README's migration section.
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

## 0.1.1

- First published release.
