/**
 * The International System of Units as a `Quantity` vocabulary, with common
 * non-SI units, the temperature scales, and conversions to and from
 * `Duration`.
 *
 * **Details**
 *
 * The seven base dimensions are named by their units: `m`, `kg`, `s`, `A`,
 * `K`, `mol`, `cd`. Symbols are declared, not generated: prefixed units
 * people use (`km`, `mg`, `ms`, `kWh`), the coherent derived units with
 * special names (`Hz`, `N`, `Pa`, `J`, `W`, `C`, `V`, `F`, `Ω`, `S`, `Wb`,
 * `T`, `H`, `lm`, `lx`, `Bq`, `Gy`, `Sv`, `kat`; the degree Celsius is the
 * scale `celsius`), `L` and `ha`, and exact non-SI units (`in`,
 * `ft`, `yd`, `mi`, `nmi`, `lb`, `oz`, `min`, `h`, `d`, `bar`). Any other unit
 * is read by composition: `km/h`, `m/s^2`, `kg·m^2`.
 *
 * **Gotchas**
 *
 * Dimensions do not tell kinds of quantity apart, as the SI itself notes:
 * `Bq` is `Hz`, `Sv` is `Gy`, and a torque is in `N·m` as an energy is in
 * `J`. The symbols name their kinds instead: `1 Gy` plus `1 Sv` throws, a
 * value read in `N·m` is written in `N·m`, and a value of no kind (`s^-1`)
 * takes the kind of the one it is added to. Products and quotients name no
 * kind (`J/kg` is no dose). The radian and the steradian are the
 * number `1` in the SI, so they are not symbols here: a vocabulary naming
 * `1` `rad` would write every plain number in radians. Declare angles as a
 * base dimension of your own (`{ rad: { "°": "…" } }` with an exact factor
 * of your choice) where they must be kept apart.
 *
 * Everything here is a value: a program that does not use this module, or
 * uses only part of it, does not carry the rest.
 *
 * **Example** (Reading and converting SI quantities)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal, Equal } from "effect"
 * import { Quantity, QuantityCodec, QuantitySI, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const { km, h, m, s } = QuantitySI.units
 * const speed = Quantity.make(BigDecimal.fromBigInt(90n), QuantityUnit.divide(km, h))
 * const inSI = Quantity.convert(speed, QuantityUnit.divide(m, s))
 * Quantity.isDefined(inSI) && Quantity.format(inSI) // => "25 m·s^-1"
 *
 * // text reads with the same vocabulary
 * Equal.equals(QuantityCodec.decodeUnsafe("90 km/h", QuantitySI.vocabulary), speed) // => true
 * ```
 *
 * @stability unstable
 * @since 0.1.0
 */
import * as BigDecimal from "effect/BigDecimal"
import * as Duration from "effect/Duration"
import * as Option from "effect/Option"
import * as Dimension from "./Dimension.ts"
import * as Quantity from "./Quantity.ts"
import * as QuantityCodec from "./QuantityCodec.ts"
import * as QuantityPoint from "./QuantityPoint.ts"
import * as QuantityUnit from "./QuantityUnit.ts"

// The SI's kinds of quantity (VIM 1.2), by the unit texts naming them: `Gy` and `Sv`, `N·m` and `J` are never added
const kinds = {
  // generated from the quantity-spec kinds (scripts/quantity/generate.ts): do not edit
  Hz: "frequency",
  kHz: "frequency",
  MHz: "frequency",
  GHz: "frequency",
  Bq: "activity",
  Gy: "absorbed dose",
  Sv: "dose equivalent",
  lm: "luminous flux",
  cd: "luminous intensity",
  lx: "illuminance",
  J: "energy",
  kJ: "energy",
  MJ: "energy",
  Wh: "energy",
  kWh: "energy",
  "N·m": "moment of force"
  // end of the generated kinds
}

// The SI vocabulary naming no kind
const plain = /* @__PURE__ */ QuantityCodec.vocabulary({
  // generated from the quantity-spec SI vocabulary (scripts/quantity/generate.ts): do not edit
  m: {
    km: 3,
    dm: -1,
    cm: -2,
    mm: -3,
    "µm": -6,
    nm: -9,
    in: "0.0254",
    ft: "0.3048",
    yd: "0.9144",
    mi: "1609.344",
    nmi: "1852",
    au: "149597870700"
  },
  kg: { g: -3, mg: -6, "µg": -9, t: 3, lb: "0.45359237", oz: "0.028349523125" },
  s: { ms: -3, "µs": -6, ns: -9, min: "60", h: "3600", d: "86400" },
  A: { mA: -3, kA: 3 },
  K: { mK: -3 },
  mol: { mmol: -3, "µmol": -6 },
  cd: { lm: 0 },
  "1": { "%": -2, "‰": -3, ppm: -6 },
  "m^2": { ha: 4 },
  "m^3": { L: -3, l: -3, mL: -6 },
  "s^-1": { Hz: 0, kHz: 3, MHz: 6, GHz: 9, Bq: 0 },
  "cd·m^-2": { lx: 0 },
  "m^2·s^-2": { Gy: 0, Sv: 0 },
  "mol·s^-1": { kat: 0 },
  "A^-1·kg·s^-2": { T: 0 },
  "A^-1·kg·m^2·s^-2": { Wb: 0 },
  "A^-2·kg·m^2·s^-2": { H: 0 },
  "A^2·kg^-1·m^-2·s^4": { F: 0, "µF": -6, nF: -9, pF: -12 },
  "A^2·kg^-1·m^-2·s^3": { S: 0 },
  "kg·m·s^-2": { N: 0, kN: 3 },
  "kg·m^-1·s^-2": { Pa: 0, hPa: 2, kPa: 3, MPa: 6, bar: 5 },
  "kg·m^2·s^-2": { J: 0, kJ: 3, MJ: 6, Wh: "3600", kWh: "3600000" },
  "kg·m^2·s^-3": { W: 0, kW: 3, MW: 6 },
  "A·s": { C: 0 },
  "A^-1·kg·m^2·s^-3": { V: 0, mV: -3, kV: 3, MV: 6 },
  "A^-2·kg·m^2·s^-3": { "Ω": 0, "kΩ": 3 },
  "m·s^-2": { Gal: -2 }
  // end of the generated vocabulary
})

/**
 * The SI vocabulary: base dimensions, named derived units, common prefixed
 * units, and exact non-SI units, as the quantity-spec specification states
 * them (its SI vocabulary, which this one is generated from). Its units name
 * their kinds of quantity (VIM 1.2), as the specification's kinds do: `Gy` and
 * `Sv`, `Hz` and `Bq`, `N·m` and `J` are one unit each but never added,
 * subtracted or compared (since 0.7.0).
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const vocabulary = /* @__PURE__ */ QuantityCodec.withKinds(plain, kinds)

// A call rather than a property read, so that bundlers can drop it, and the vocabulary, when unused
function unitsOf<U extends QuantityCodec.UnitTable>(vocabulary: QuantityCodec.Vocabulary<U>): U {
  return vocabulary.units
}

/**
 * The units of the SI vocabulary, by symbol.
 *
 * **Symbols** by dimension, besides the dimension written as a unit (`m`, `m^2`):
 *
 * - `m`: `km`, `dm`, `cm`, `mm`, `µm`, `nm`, `in`, `ft`, `yd`, `mi`, `nmi`, `au`
 * - `kg`: `g`, `mg`, `µg`, `t`, `lb`, `oz`
 * - `s`: `ms`, `µs`, `ns`, `min`, `h`, `d`
 * - `A`: `mA`, `kA`
 * - `K`: `mK`
 * - `mol`: `mmol`, `µmol`
 * - `cd`: `lm`
 * - `1`: `%`, `‰`, `ppm`
 * - `m^2`: `ha`
 * - `m^3`: `L`, `l`, `mL`
 * - `s^-1`: `Hz`, `kHz`, `MHz`, `GHz`, `Bq`
 * - `cd·m^-2`: `lx`
 * - `m^2·s^-2`: `Gy`, `Sv`
 * - `mol·s^-1`: `kat`
 * - `A^-1·kg·s^-2`: `T`
 * - `A^-1·kg·m^2·s^-2`: `Wb`
 * - `A^-2·kg·m^2·s^-2`: `H`
 * - `A^2·kg^-1·m^-2·s^4`: `F`, `µF`, `nF`, `pF`
 * - `A^2·kg^-1·m^-2·s^3`: `S`
 * - `kg·m·s^-2`: `N`, `kN`
 * - `kg·m^-1·s^-2`: `Pa`, `hPa`, `kPa`, `MPa`, `bar`
 * - `kg·m^2·s^-2`: `J`, `kJ`, `MJ`, `Wh`, `kWh`
 * - `kg·m^2·s^-3`: `W`, `kW`, `MW`
 * - `A·s`: `C`
 * - `A^-1·kg·m^2·s^-3`: `V`, `mV`, `kV`, `MV`
 * - `A^-2·kg·m^2·s^-3`: `Ω`, `kΩ`
 * - `m·s^-2`: `Gal`
 *
 * (generated from the vocabulary by scripts/quantity/generate.ts)
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const units = /* @__PURE__ */ unitsOf(vocabulary)

// Units made apart from the vocabulary, so that the scales and durations do not keep it in a bundle
const K = /* @__PURE__ */ QuantityUnit.make(/* @__PURE__ */ Dimension.make("K"))

// Thermodynamic temperature is never negative: each temperature scale's lowest point is absolute zero, and a point
// below it is "out-of-domain" (quantity-spec D52, D61)
const absoluteZero = /* @__PURE__ */ Quantity.make(BigDecimal.fromBigInt(BigInt(0)), K)

/**
 * The Kelvin scale: points of absolute temperature.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const kelvin: QuantityPoint.Scale<{ readonly K: 1 }> = /* @__PURE__ */ QuantityPoint.makeScale(
  K,
  Quantity.make(BigDecimal.fromBigInt(BigInt(0)), K),
  "K",
  { lowest: absoluteZero }
)

/**
 * The Celsius scale: kelvin degrees, its zero at `273.15 K`.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const celsius: QuantityPoint.Scale<{ readonly K: 1 }> = /* @__PURE__ */ QuantityPoint.makeScale(
  K,
  Quantity.make(BigDecimal.fromStringUnsafe("273.15"), K),
  "°C",
  { lowest: absoluteZero }
)

// The degree Fahrenheit: 5/9 of a kelvin
const degreeFahrenheit = /* @__PURE__ */ QuantityUnit.divide(
  // Positive amounts: defined units
  QuantityUnit.define(Quantity.make(BigDecimal.fromBigInt(BigInt(5)), K)) as QuantityUnit.Unit<{ readonly K: 1 }>,
  QuantityUnit.define(Quantity.make(BigDecimal.fromBigInt(BigInt(9)), QuantityUnit.one)) as QuantityUnit.Unit<{}>
)

/**
 * The Fahrenheit scale: degrees of 5/9 K, its zero at `459.67` of them above
 * absolute zero.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const fahrenheit: QuantityPoint.Scale<{ readonly K: 1 }> = /* @__PURE__ */ QuantityPoint.makeScale(
  degreeFahrenheit,
  Quantity.make(BigDecimal.fromStringUnsafe("459.67"), degreeFahrenheit),
  "°F",
  { lowest: absoluteZero }
)

const nanosecond = /* @__PURE__ */ QuantityUnit.make(/* @__PURE__ */ Dimension.make("s"), -9)

/**
 * A `Duration` as a quantity of seconds, exactly; `"out-of-range"` for an
 * infinite duration, which no quantity holds.
 *
 * **Example** (A duration in seconds)
 *
 * ```ts import.meta.vitest
 * import { Duration } from "effect"
 * import { Quantity, QuantitySI } from "@lescommitters/effect-quantity"
 *
 * const time = QuantitySI.fromDuration(Duration.millis(1500))
 * Quantity.isDefined(time) && Quantity.format(time) // => "1.5 s"
 * QuantitySI.fromDuration(Duration.infinity) // => "out-of-range"
 * ```
 *
 * @stability unstable
 * @category converting
 * @since 0.1.0
 */
export const fromDuration = (
  duration: Duration.Duration
): Quantity.Outcome<Quantity.Quantity<{ readonly s: 1 }>, "out-of-range"> => {
  const nanos = Duration.toNanos(duration)
  return Option.isSome(nanos) ? Quantity.make(BigDecimal.fromBigInt(nanos.value), nanosecond) : "out-of-range"
}

// A duration's nanoseconds fit 64 bits
const maxNanos = BigInt("9223372036854775807")

/**
 * A quantity of time as a `Duration`, exactly: `"out-of-range"` when it is
 * not a whole number of nanoseconds, which a `Duration` cannot hold (round it
 * first, as with `Quantity.round`).
 *
 * **Example** (Ninety minutes as a duration)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal, Duration } from "effect"
 * import { Quantity, QuantitySI } from "@lescommitters/effect-quantity"
 *
 * const time = Quantity.make(BigDecimal.fromBigInt(90n), QuantitySI.units.min)
 * const duration = QuantitySI.toDuration(time)
 * Quantity.isDefined(duration) && Duration.toMinutes(duration) // => 90
 * ```
 *
 * @stability unstable
 * @category converting
 * @since 0.1.0
 */
export const toDuration = (
  quantity: Quantity.Quantity<{ readonly s: 1 }>
): Quantity.Outcome<Duration.Duration, "out-of-range"> => {
  // A duration holds whole nanoseconds: a time with no exact count of them is out of its range
  const inNanos = Quantity.convert(quantity, nanosecond)
  if (typeof inNanos === "string") return "out-of-range"
  const amount = BigDecimal.normalize(inNanos.amount)
  if (amount.scale > 0 || -amount.scale > 20) return "out-of-range"
  const nanos = amount.value * BigInt(10) ** BigInt(-amount.scale)
  // A duration's nanoseconds fit 64 bits: past them it is out of its range, not infinite
  return nanos > maxNanos || nanos < -maxNanos ? "out-of-range" : Duration.nanos(nanos)
}
