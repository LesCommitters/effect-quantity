/**
 * Exact decimal quantities with units, such as `12.5 k€`, `3 %`, `40 EUR/seat`,
 * `26.2 mi`, or `90 km/h`.
 *
 * **The model**
 *
 * - A `Dimension` is a product of named base dimensions with integer
 *   exponents (`kg·m·s^-2`): multiplying dimensions adds exponents.
 * - A `Unit` is a dimension and an exact, positive conversion factor to the
 *   dimension's base unit: `k€` is `EUR` × 10^3, `%` is dimensionless ×
 *   10^-2, a mile is `m` × 1609.344, an hour `s` × 3600, a kilometre per hour
 *   `m/s` × 5/18. Factors are rationals kept in one canonical form, so units
 *   with equal factors are equal however they were built.
 * - A `Quantity` is an exact decimal amount in a unit. Quantities that denote
 *   the same value in different units (`1 mi` and `1609.344 m`) are `Equal`
 *   and hash equally.
 * - Readings on scales with an offset (temperatures in °C or °F) are not
 *   quantities but points: see `QuantityPoint`.
 *
 * As in dimensional analysis generally, a dimension does not tell kinds of
 * quantity apart: a torque in `N·m` equals an energy in `J`. Types of the
 * program, or base dimensions of their own, keep such kinds apart.
 *
 * **Exactness**
 *
 * No value is rounded unless a function says so. Converting between units
 * that differ by a power of ten always succeeds; other factors can leave an
 * amount with no finite decimal (1 minute is 1/60 hour), so `convert` returns
 * `"non-terminating"` there, and `convertRounded`, `round`, or a codec's
 * precision round explicitly, the mode `"unnecessary"` refusing what would
 * round (`"inexact"`). A quotient or a negative power is always exact:
 * what has no finite decimal stays in its unit's factor (`1 km ÷ 3 min` is
 * `1 km/min×1/3`, exactly `20 km/h`). Operations not defined for every input return
 * their value or the reason they have none (`Outcome`), allocating nothing. A codec states how it writes an amount
 * with no finite decimal: exactly, as a fraction (`1/60 h`), or rounded by a precision it names.
 *
 * Adding or subtracting quantities in two units of one dimension gives a
 * result in the first operand's unit when every amount of the second
 * converts into it exactly, else in the second's when the reverse holds,
 * else in a unit dividing both: the choice depends on the units only, never
 * on the amounts, and the result is always exact.
 *
 * **Money**
 *
 * Currencies are dimensions, not units of one another: exchange rates change,
 * so a rate is a quantity (`1.0825 USD/EUR`), and `EUR × USD/EUR` is `USD`,
 * checked by the types. Amounts are rounded to the cent only by `round`,
 * `allocate` splits a total into parts that sum back to it exactly, and
 * `prorate` takes a share of one.
 *
 * **Types**
 *
 * Units and quantities carry their dimension's exponents as a type parameter,
 * so adding euros to metres, or converting euros to seats, is a compile-time
 * error, and products compute their dimension. Values read from text or
 * decoded by a schema have a dimension known only at runtime; `refine`
 * checks it and restores the type.
 *
 * **Text**
 *
 * Units are read from text with an explicit vocabulary: declared base
 * dimension names and symbols with their powers of ten or exact factors, such
 * as `k€: 3` or `mi: "1609.344"`. There are no implicit SI prefixes, and an
 * unknown token is an error rather than a new dimension.
 *
 * @stability unstable
 * @since 0.1.0
 */
export {
  codec,
  type CodecCheck,
  type CodecOptions,
  type Decimals,
  decoder,
  type DecoderOptions,
  encoder,
  type EncoderOptions,
  makeCodec,
  type Notation,
  notations,
  type Precision,
  readings,
  type ReadOptions,
  type SignificantDigits,
  type UnitChoice,
  type UnitText,
  type Write
} from "./internal/quantity/codec.ts"
export { type CompiledWriter, compilerAccess } from "./internal/quantity/compiler.ts"
export {
  abs,
  allocate,
  between,
  canonicalAmount,
  ceil,
  clamp,
  type Convention,
  convert,
  convertRounded,
  decompose,
  defineUnit,
  divide,
  divideAndRemainder,
  divideRounded,
  divideUnit,
  type DivisionOptions,
  encode,
  equals,
  equalsWithin,
  equalsWithinRelative,
  Equivalence,
  floor,
  format,
  formatUnit,
  hasDimension,
  hash,
  type InexactBy,
  invertUnit,
  isDefined,
  isGreaterThan,
  isGreaterThanOrEqualTo,
  isLessThan,
  isLessThanOrEqualTo,
  isNegative,
  isPositive,
  isQuantity,
  isQuantityError,
  isUnit,
  isZero,
  make,
  makeCombinerMax,
  makeCombinerMin,
  makeReducerSum,
  makeUnit,
  max,
  min,
  multiply,
  multiplyUnit,
  negate,
  normalize,
  one,
  Order,
  type Outcome,
  partition,
  pow,
  powUnit,
  prorate,
  type Quantity,
  QuantityError,
  ratio,
  ratioRounded,
  type ReadingReason,
  ReducerMultiply,
  refine,
  refineUnit,
  type Relation,
  remainder,
  round,
  type Rounding,
  type RoundingMode,
  type Scalar,
  type Scale,
  sign,
  split,
  subtract,
  sum,
  sumAll,
  sumByDimension,
  times,
  timesBigDecimal,
  timesBigInt,
  timesNumber,
  toCompact,
  toOption,
  toResult,
  toScale,
  truncate,
  type Undefined,
  type Unit,
  UnitEquivalence,
  type WritingReason
} from "./internal/quantity/quantity.ts"
export { decode, decodeUnsafe, parseUnit, parseUnitUnsafe } from "./internal/quantity/read.ts"
export {
  type Codec,
  type CodecBase,
  type Decoded,
  type Decoder,
  type DimensionsOf,
  type Encoder,
  isVocabulary,
  makeVocabulary,
  type Marks,
  merge,
  type Merged,
  type PlainMarks,
  type UnitTable,
  type Vocabulary,
  vocabulary,
  type VocabularyCheck,
  type VocabularyDefinition,
  type VocabularyUnits
} from "./internal/quantity/vocabulary.ts"
