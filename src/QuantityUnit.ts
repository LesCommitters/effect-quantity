/**
 * Units of measure: a dimension and an exact, positive conversion factor to the
 * dimension's base unit, such as `k€` (`EUR` × 10^3), `%` (dimensionless ×
 * 10^-2) or a mile (`m` × 1609.344).
 *
 * A unit's factor is `numerator / denominator × 10^exponent`; most units are
 * powers of ten, whose `exponent` is the power. Factors are kept in one
 * canonical form, so units with equal factors are equal however they were
 * built. Products, quotients and powers of units compute their dimension in
 * the types, as quantities do.
 *
 * A unit may also name a kind of quantity (`withKind`): the gray and the
 * sievert are one unit to the dimension, `J/kg`, but two kinds, which
 * `Quantity` refuses to add or compare. Products, quotients and powers name
 * no kind.
 *
 * Quantities in these units live in `Quantity`; texts such as `"k€/seat"` are
 * read by `parse` through a vocabulary of `QuantityCodec`.
 *
 * **Example** (Units from dimensions)
 *
 * ```ts import.meta.vitest
 * import { Dimension, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const EUR = QuantityUnit.make(Dimension.make("EUR"))
 * const kiloEuro = QuantityUnit.make(Dimension.make("EUR"), 3)
 * const seat = QuantityUnit.make(Dimension.make("seat"))
 *
 * QuantityUnit.format(QuantityUnit.divide(kiloEuro, seat)) // => "EUR·seat^-1×10^3"
 * QuantityUnit.format(QuantityUnit.pow(EUR, 2)) // => "EUR^2"
 * ```
 *
 * @stability unstable
 * @since 0.4.0
 */
export {
  defineUnit as define,
  divideUnit as divide,
  type Exponent,
  formatUnit as format,
  invertUnit as invert,
  isUnit,
  makeUnit as make,
  multiplyUnit as multiply,
  one,
  powUnit as pow,
  refineUnit as refine,
  toExponent,
  type Unit,
  UnitEquivalence as Equivalence,
  withKind
} from "./internal/quantity/quantity.ts"
export { parseUnit as parse, parseUnitUnsafe as parseUnsafe } from "./internal/quantity/read.ts"
