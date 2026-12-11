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
 * Units live in `QuantityUnit`; vocabularies, codecs and notations, which read and
 * write text, in `QuantityCodec`. Units are read from text with an explicit vocabulary: declared base
 * dimension names and symbols with their powers of ten or exact factors, such
 * as `k€: 3` or `mi: "1609.344"`. There are no implicit SI prefixes, and an
 * unknown token is an error rather than a new dimension.
 *
 * @stability unstable
 * @since 0.1.0
 */
import type { Exponents } from "./Dimension.ts"
import * as QuantityCodec from "./QuantityCodec.ts"
import * as QuantityUnit from "./QuantityUnit.ts"

export {
  abs,
  allocate,
  between,
  ceil,
  clamp,
  type Convention,
  convert,
  convertRounded,
  decompose,
  divide,
  divideAndRemainder,
  divideRounded,
  type DivisionOptions,
  equals,
  equalsWithin,
  equalsWithinRelative,
  Equivalence,
  floor,
  format,
  hasDimension,
  hash,
  type InexactBy,
  isDefined,
  isGreaterThan,
  isGreaterThanOrEqualTo,
  isLessThan,
  isLessThanOrEqualTo,
  isMultipleOf,
  isNegative,
  isPositive,
  isQuantity,
  isQuantityError,
  isZero,
  make,
  makeCombinerMax,
  makeCombinerMin,
  makeReducerSum,
  max,
  min,
  type MultipleOf,
  multiply,
  negate,
  normalize,
  type NumberRounding,
  Order,
  type Outcome,
  partition,
  pow,
  prorate,
  type Quantity,
  QuantityError,
  type QuantumRounding,
  ratio,
  ratioRounded,
  type ReadingReason,
  ReducerMultiply,
  refine,
  type Relation,
  remainder,
  round,
  type Rounding,
  type RoundingMode,
  type Scalar,
  sign,
  split,
  type Step,
  step,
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
  truncate,
  type Undefined,
  type WritingReason
} from "./internal/quantity/quantity.ts"

/**
 * @deprecated Use QuantityUnit.make (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export const makeUnit: typeof QuantityUnit.make = QuantityUnit.make

/**
 * @deprecated Use QuantityUnit.define (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export const defineUnit: typeof QuantityUnit.define = QuantityUnit.define

/**
 * @deprecated Use QuantityUnit.multiply (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export const multiplyUnit: typeof QuantityUnit.multiply = QuantityUnit.multiply

/**
 * @deprecated Use QuantityUnit.divide (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export const divideUnit: typeof QuantityUnit.divide = QuantityUnit.divide

/**
 * @deprecated Use QuantityUnit.pow (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export const powUnit: typeof QuantityUnit.pow = QuantityUnit.pow

/**
 * @deprecated Use QuantityUnit.invert (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export const invertUnit: typeof QuantityUnit.invert = QuantityUnit.invert

/**
 * @deprecated Use QuantityUnit.format (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export const formatUnit: typeof QuantityUnit.format = QuantityUnit.format

/**
 * @deprecated Use QuantityUnit.refine (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export const refineUnit: typeof QuantityUnit.refine = QuantityUnit.refine

/**
 * @deprecated Use QuantityUnit.parse (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export const parseUnit: typeof QuantityUnit.parse = QuantityUnit.parse

/**
 * @deprecated Use QuantityUnit.parseUnsafe (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export const parseUnitUnsafe: typeof QuantityUnit.parseUnsafe = QuantityUnit.parseUnsafe

/**
 * @deprecated Use QuantityUnit.Equivalence (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export const UnitEquivalence: typeof QuantityUnit.Equivalence = QuantityUnit.Equivalence

/**
 * @deprecated Use QuantityUnit.isUnit (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export const isUnit: typeof QuantityUnit.isUnit = QuantityUnit.isUnit

/**
 * @deprecated Use QuantityUnit.one (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export const one: typeof QuantityUnit.one = QuantityUnit.one

/**
 * @deprecated Use QuantityUnit.toExponent (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export const toScale: typeof QuantityUnit.toExponent = QuantityUnit.toExponent

/**
 * @deprecated Use QuantityCodec.codec (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export const codec: typeof QuantityCodec.codec = QuantityCodec.codec

/**
 * @deprecated Use QuantityCodec.decoder (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export const decoder: typeof QuantityCodec.decoder = QuantityCodec.decoder

/**
 * @deprecated Use QuantityCodec.encoder (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export const encoder: typeof QuantityCodec.encoder = QuantityCodec.encoder

/**
 * @deprecated Use QuantityCodec.notations (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export const notations: typeof QuantityCodec.notations = QuantityCodec.notations

/**
 * @deprecated Use QuantityCodec.readings (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export const readings: typeof QuantityCodec.readings = QuantityCodec.readings

/**
 * @deprecated Use QuantityCodec.decode (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export const decode: typeof QuantityCodec.decode = QuantityCodec.decode

/**
 * @deprecated Use QuantityCodec.decodeUnsafe (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export const decodeUnsafe: typeof QuantityCodec.decodeUnsafe = QuantityCodec.decodeUnsafe

/**
 * @deprecated Use QuantityCodec.encode (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export const encode: typeof QuantityCodec.encode = QuantityCodec.encode

/**
 * @deprecated Use QuantityCodec.isVocabulary (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export const isVocabulary: typeof QuantityCodec.isVocabulary = QuantityCodec.isVocabulary

/**
 * @deprecated Use QuantityCodec.makeVocabulary (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export const makeVocabulary: typeof QuantityCodec.makeVocabulary = QuantityCodec.makeVocabulary

/**
 * @deprecated Use QuantityCodec.merge (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export const merge: typeof QuantityCodec.merge = QuantityCodec.merge

/**
 * @deprecated Use QuantityCodec.vocabulary (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export const vocabulary: typeof QuantityCodec.vocabulary = QuantityCodec.vocabulary

/**
 * @deprecated Use QuantityCodec.make (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export const makeCodec: typeof QuantityCodec.make = QuantityCodec.make

/**
 * @deprecated Use QuantityUnit.Unit (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export type Unit<D extends Exponents = Exponents> = QuantityUnit.Unit<D>

/**
 * @deprecated Use QuantityUnit.Exponent (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export type Scale = QuantityUnit.Exponent

/**
 * @deprecated Use QuantityCodec.CodecCheck (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export type CodecCheck<Units, O> = QuantityCodec.CodecCheck<Units, O>

/**
 * @deprecated Use QuantityCodec.CodecOptions (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export type CodecOptions<Units = QuantityCodec.UnitTable> = QuantityCodec.CodecOptions<Units>

/**
 * @deprecated Use QuantityCodec.Decimals (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export type Decimals = QuantityCodec.Decimals

/**
 * @deprecated Use QuantityCodec.Decoder (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export type Decoder<Units extends QuantityCodec.UnitTable = UnitTable, M extends Marks = any> = QuantityCodec.Decoder<
  Units,
  M
>

/**
 * @deprecated Use QuantityCodec.DecoderOptions (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export type DecoderOptions = QuantityCodec.DecoderOptions

/**
 * @deprecated Use QuantityCodec.Encoder (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export type Encoder<D extends string = never, M extends Marks = any> = QuantityCodec.Encoder<D, M>

/**
 * @deprecated Use QuantityCodec.EncoderOptions (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export type EncoderOptions<Units = QuantityCodec.UnitTable> = QuantityCodec.EncoderOptions<Units>

/**
 * @deprecated Use QuantityCodec.Precision (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export type Precision = QuantityCodec.Precision

/**
 * @deprecated Use QuantityCodec.ReadOptions (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export type ReadOptions = QuantityCodec.ReadOptions

/**
 * @deprecated Use QuantityCodec.SignificantDigits (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export type SignificantDigits = QuantityCodec.SignificantDigits

/**
 * @deprecated Use QuantityCodec.UnitChoice (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export type UnitChoice = QuantityCodec.UnitChoice

/**
 * @deprecated Use QuantityCodec.UnitText (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export type UnitText<Units> = QuantityCodec.UnitText<Units>

/**
 * @deprecated Use QuantityCodec.Write (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export type Write = QuantityCodec.Write

/**
 * @deprecated Use QuantityCodec.Codec (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export type Codec<Units extends QuantityCodec.UnitTable = any, M extends Marks = any> = QuantityCodec.Codec<Units, M>

/**
 * @deprecated Use QuantityCodec.CodecBase (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export type CodecBase<Units extends QuantityCodec.UnitTable = any, M extends Marks = any> = QuantityCodec.CodecBase<
  Units,
  M
>

/**
 * @deprecated Use QuantityCodec.Decoded (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export type Decoded<Units> = QuantityCodec.Decoded<Units>

/**
 * @deprecated Use QuantityCodec.DimensionsOf (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export type DimensionsOf<Units> = QuantityCodec.DimensionsOf<Units>

/**
 * @deprecated Use QuantityCodec.Marks (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export type Marks = QuantityCodec.Marks

/**
 * @deprecated Use QuantityCodec.Merged (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export type Merged<S, T, Units extends QuantityCodec.UnitTable, M extends Marks> = QuantityCodec.Merged<S, T, Units, M>

/**
 * @deprecated Use QuantityCodec.PlainMarks (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export type PlainMarks = QuantityCodec.PlainMarks

/**
 * @deprecated Use QuantityCodec.UnitTable (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export type UnitTable = QuantityCodec.UnitTable

/**
 * @deprecated Use QuantityCodec.Vocabulary (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export type Vocabulary<Units extends QuantityCodec.UnitTable = any> = QuantityCodec.Vocabulary<Units>

/**
 * @deprecated Use QuantityCodec.VocabularyCheck (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export type VocabularyCheck<V> = QuantityCodec.VocabularyCheck<V>

/**
 * @deprecated Use QuantityCodec.VocabularyDefinition (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export type VocabularyDefinition = QuantityCodec.VocabularyDefinition

/**
 * @deprecated Use QuantityCodec.VocabularyUnits (removed in 0.5.0)
 * @since 0.1.0
 * @stability unstable
 * @category deprecated
 */
export type VocabularyUnits<V> = QuantityCodec.VocabularyUnits<V>
