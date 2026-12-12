/**
 * Schemas for dimensions and quantities: `Dimension`, `Quantity` (encoded with no vocabulary, its kind included),
 * `QuantityOf` (of one dimension, at a boundary), `QuantityFromString` (read through a codec), `QuantityFromAmount`
 * (an amount in a fixed unit), `Kinded` (the values of a `QuantityKind`), and checks on quantities.
 *
 * @since 0.1.0
 */
import * as BigDecimal_ from "effect/BigDecimal"
import * as Effect from "effect/Effect"
import * as Option_ from "effect/Option"
import * as Result_ from "effect/Result"
import * as Schema from "effect/Schema"
import type * as SchemaAST from "effect/SchemaAST"
import * as SchemaGetter from "effect/SchemaGetter"
import * as SchemaIssue from "effect/SchemaIssue"
import * as SchemaRepresentation from "effect/SchemaRepresentation"
import * as SchemaTransformation from "effect/SchemaTransformation"
import * as Dimension_ from "./Dimension.ts"
import * as uncheckedQuantity from "./internal/quantity.ts"
import * as Quantity_ from "./Quantity.ts"
import * as QuantityCodec from "./QuantityCodec.ts"
import type * as QuantityKind from "./QuantityKind.ts"
import * as QuantityUnit from "./QuantityUnit.ts"

// A decode-only link: what Schema's own internal `linkDecoding` is, from public parts
const linkDecoding =
  <T>() =>
  <To extends Schema.Constraint>(to: To, decode: SchemaGetter.Getter<T, NoInfer<To["Type"]>>): SchemaAST.Link =>
    Schema.link<T>()(to, { decode, encode: SchemaGetter.forbiddenEncoding })

// An amount's text read exactly as a `BigDecimal`, as Schema's own `BigDecimalFromString` reads it
const bigDecimalFromString: SchemaTransformation.Transformation<BigDecimal_.BigDecimal, string> = SchemaTransformation
  .transformEffect<BigDecimal_.BigDecimal, string>({
    decode: (s, options) => {
      const result = BigDecimal_.fromString(s)
      return Option_.isNone(result)
        ? Effect.fail(new SchemaIssue.InvalidValue({ expected: "a valid BigDecimal string" }, s, options))
        : Effect.succeed(result.value)
    },
    encode: (bd) => Effect.succeed(BigDecimal_.format(bd))
  })

const resultStringTransformation = <A>(
  parse: (input: string) => Result_.Result<A, { readonly message: string }>,
  format: (value: A) => Result_.Result<string, { readonly message: string }>
): SchemaTransformation.Transformation<A, string> =>
  SchemaTransformation.transformEffect({
    decode: (input, options) =>
      Effect.mapErrorEager(
        Effect.fromResult(parse(input)),
        (error) => new SchemaIssue.InvalidValue({ message: error.message }, input, options)
      ),
    encode: (value, options) =>
      Effect.mapErrorEager(
        Effect.fromResult(format(value)),
        (error) => new SchemaIssue.InvalidValue({ message: error.message }, value, options)
      )
  })
const dimensionFromString = resultStringTransformation(
  Dimension_.parse,
  (dimension: Dimension_.Dimension) => Result_.succeed(Dimension_.format(dimension))
)
const DimensionString = Schema.String.annotate({ expected: "a string that will be decoded as a Dimension" })
const DimensionArbitrary = Schema.Record(
  Schema.Literals(["A", "kg", "m", "s", "EUR"]),
  Schema.Int.check(Schema.isBetween({ minimum: -3, maximum: 3 }))
)
/**
 * Type-level representation of {@link Dimension}.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export interface Dimension extends Schema.declare<Dimension_.Dimension> {
  readonly "Rebuild": Dimension
}
/**
 * Schema for `Dimension` values.
 *
 * **Details**
 *
 * The JSON and StringTree codecs encode a dimension as its normal form
 * (`"EUR·seat^-1"`).
 *
 * @see {@link DimensionFromString} for parsing dimension strings
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Dimension: Dimension = Schema.declare(
  Dimension_.isDimension,
  {
    representation: {
      id: "@lescommitters/effect-quantity/Dimension",
      payload: null
    },
    expected: "Dimension",
    toCodecArbitrary: () =>
      linkDecoding<Dimension_.Dimension>()(
        DimensionArbitrary,
        SchemaGetter.transform(
          // Generated exponents: valid names and integers
          Dimension_.fromExponents as (exponents: Dimension_.Exponents) => Dimension_.Dimension
        )
      ),
    toCodecJson: () => Schema.link<Dimension_.Dimension>()(DimensionString, dimensionFromString),
    toFormatter: () => Dimension_.format
  }
)
/**
 * Type-level representation of {@link DimensionFromString}.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export interface DimensionFromString extends Schema.decodeTo<Dimension, Schema.String> {
  readonly "Rebuild": DimensionFromString
}
/**
 * Schema that parses the normal form of a dimension (`"kg·m·s^-2"`) into a
 * `Dimension`.
 *
 * **Details**
 *
 * Decodes with `Dimension.parse` and encodes with `Dimension.format`.
 *
 * @see {@link Dimension} for validating values that are already dimensions
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const DimensionFromString: DimensionFromString = DimensionString.pipe(
  Schema.decodeTo(Dimension, dimensionFromString)
)
// Bounds on decoded quantities, so that untrusted input cannot make arithmetic build huge numbers
const quantityBound = 1000
// An amount's text has digits: an empty text is no zero
const QuantityAmount = Schema.String.check(Schema.isPattern(/\d/, { expected: "a decimal amount, as \"12.5\"" })).pipe(
  Schema.decodeTo(Schema.BigDecimal, bigDecimalFromString)
)
const QuantityParts = Schema.Struct({
  // Bounded in normal form, the form the amount's text is written and read in: `10^999` at scale -5 is written
  // `1e+1004`, refused when read, so refused when written
  amount: QuantityAmount.check(Schema.makeFilter((stored: BigDecimal_.BigDecimal) => {
    const amount = BigDecimal_.normalize(stored)
    const digits = amount.value.toString()
    return Math.abs(amount.scale) <= quantityBound && digits.length - (digits[0] === "-" ? 1 : 0) <= quantityBound
      ? undefined
      : `an amount of at most ${quantityBound} digits, with an exponent of at most ${quantityBound} in absolute value`
  })),
  dimension: Dimension,
  scale: Schema.Int.check(Schema.isBetween({ minimum: -quantityBound, maximum: quantityBound })),
  // The unit's factor besides its power of ten, `n` or `n/d`; absent for a power of ten
  factor: Schema.optionalKey(
    Schema.String.check(
      Schema.isPattern(new globalThis.RegExp(`^[1-9][0-9]{0,${quantityBound}}(/[1-9][0-9]{0,${quantityBound}})?$`))
    )
  ),
  // The kind the unit names (`QuantityUnit.withKind`); absent for none
  kind: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1)))
})
// The unit `numerator / denominator × 10^scale` of the dimension's base unit, made with public operations
const unitFromParts = (
  dimension: Dimension_.Dimension,
  scale: number,
  factor: string | undefined
): QuantityUnit.Unit => {
  // The scale and factors were checked by the parts' schema
  const unit = QuantityUnit.make(dimension, QuantityUnit.toExponent(scale) as QuantityUnit.Exponent)
  if (factor === undefined) return unit
  const [numerator, denominator = "1"] = factor.split("/")
  const by = (n: string, of: QuantityUnit.Unit) =>
    QuantityUnit.define(Quantity_.make(BigDecimal_.fromBigInt(globalThis.BigInt(n)), of)) as QuantityUnit.Unit
  return QuantityUnit.divide(by(numerator, unit), by(denominator, QuantityUnit.one)) as QuantityUnit.Unit
}
const quantityFromParts = SchemaTransformation.transform<Quantity_.Quantity, typeof QuantityParts.Type>({
  decode: (parts) =>
    Quantity_.make(
      parts.amount,
      QuantityUnit.withKind(unitFromParts(parts.dimension, parts.scale, parts.factor), parts.kind)
    ),
  encode: (quantity) => {
    const unit = quantity.unit
    const parts = unit.kind === undefined
      ? { amount: quantity.amount, dimension: unit.dimension, scale: unit.exponent }
      : { amount: quantity.amount, dimension: unit.dimension, scale: unit.exponent, kind: unit.kind }
    const one = globalThis.BigInt(1)
    if (unit.denominator === one) return unit.numerator === one ? parts : { ...parts, factor: `${unit.numerator}` }
    // A fraction is written whole and reduced, at scale 0: `5/18` rather than `25/9` at scale -1
    const ten = globalThis.BigInt(10)
    let p = unit.numerator
    let q = unit.denominator
    if (unit.exponent >= 0) p *= ten ** globalThis.BigInt(unit.exponent)
    else q *= ten ** globalThis.BigInt(-unit.exponent)
    let a = p
    let b = q
    while (b !== globalThis.BigInt(0)) [a, b] = [b, a % b]
    return { ...parts, scale: 0, factor: `${p / a}/${q / a}` }
  }
})
// Quantities within a check's bounds, generated in the bounds' unit rather than filtered from random ones;
// the bounds' dimension fixes the dimension. Bounds not exact in that unit are rounded inwards.
const boundedQuantityArbitrary = (
  constraint: Schema.Annotations.ToArbitrary.GenerationConstraint<Quantity_.Quantity>,
  fixed?: QuantityUnit.Unit
) => {
  const unit = fixed ?? (constraint.minimum ?? constraint.maximum)!.unit
  const inUnit = (bound: Quantity_.Quantity, mode: "ceil" | "floor") => {
    const exact = uncheckedQuantity.convert(bound, unit)
    return typeof exact !== "string"
      ? exact.amount
      // twelve decimals: always a valid scale
      : (uncheckedQuantity.convertRounded(bound, unit, { scale: 12, mode }) as Quantity_.Quantity).amount
  }
  const checks: Array<SchemaAST.Check<BigDecimal_.BigDecimal>> = []
  if (constraint.minimum !== undefined) {
    const minimum = inUnit(constraint.minimum, "ceil")
    checks.push(
      constraint.exclusiveMinimum
        ? Schema.isGreaterThanBigDecimal(minimum)
        : Schema.isGreaterThanOrEqualToBigDecimal(minimum)
    )
  }
  if (constraint.maximum !== undefined) {
    const maximum = inUnit(constraint.maximum, "floor")
    checks.push(
      constraint.exclusiveMaximum ? Schema.isLessThanBigDecimal(maximum) : Schema.isLessThanOrEqualToBigDecimal(maximum)
    )
  }
  const amount = checks.length === 0
    ? Schema.BigDecimal
    : Schema.BigDecimal.check(...(checks as [SchemaAST.Check<BigDecimal_.BigDecimal>]))
  return linkDecoding<Quantity_.Quantity>()(
    amount,
    SchemaGetter.transform((a: BigDecimal_.BigDecimal) => Quantity_.make(a, unit))
  )
}

/**
 * Type-level representation of {@link Quantity}.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export interface Quantity extends Schema.declare<Quantity_.Quantity> {
  readonly "Rebuild": Quantity
}
/**
 * Schema for `Quantity` values of any dimension.
 *
 * **Details**
 *
 * The JSON codec encodes a quantity as its amount, its dimension's normal
 * form, and its unit's power of ten (`scale`), so no vocabulary is needed:
 * `{ "amount": "1.5", "dimension": "EUR", "scale": 3 }`. A unit whose factor
 * is not a power of ten adds the rest of its factor: a mile is
 * `{ "dimension": "m", "scale": -3, "factor": "1609344" }`, a kilometre per
 * hour `{ "dimension": "m·s^-1", "scale": 0, "factor": "5/18" }`.
 *
 * **Example** (Quantities of one dimension)
 *
 * ```ts import.meta.vitest
 * import { Dimension, QuantitySchema } from "@lescommitters/effect-quantity"
 *
 * const Price = QuantitySchema.QuantityOf(Dimension.make("EUR"))
 * ```
 *
 * @see {@link QuantityFromString} for parsing text through a vocabulary
 * @see {@link QuantityOf} for quantities of one dimension, a refusal naming it
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Quantity: Quantity = Schema.declare(
  Quantity_.isQuantity,
  {
    representation: {
      id: "@lescommitters/effect-quantity/Quantity",
      payload: null
    },
    expected: "Quantity",
    toCodecArbitrary: ({ constraint }) =>
      constraint?.minimum !== undefined || constraint?.maximum !== undefined
        ? boundedQuantityArbitrary(constraint)
        : linkDecoding<Quantity_.Quantity>()(
          Schema.Struct({
            ...QuantityParts.fields,
            scale: Schema.Int.check(Schema.isBetween({ minimum: -6, maximum: 6 })),
            // Factors every amount of which has a finite decimal in the base unit, so text codecs can write it
            factor: Schema.optionalKey(Schema.Literals(["6", "36", "1609344", "3048"]))
          }),
          SchemaGetter.transform((parts) =>
            Quantity_.make(parts.amount, unitFromParts(parts.dimension, parts.scale, parts.factor))
          )
        ),
    toCodecJson: () => Schema.link<Quantity_.Quantity>()(QuantityParts, quantityFromParts),
    toFormatter: () => described
  }
)

/**
 * The schema of `QuantityOf`: quantities of one dimension.
 *
 * @stability unstable
 * @category schemas
 * @since 0.3.2
 */
export interface QuantityOf<D extends Dimension_.Exponents> extends Schema.refine<Quantity_.Quantity<D>, Quantity> {}

/**
 * Schema for `Quantity` values of one dimension, typed with it: a quantity
 * of another dimension is refused, the refusal naming both.
 *
 * **Details**
 *
 * It is `Quantity` checked for the dimension, so it encodes and decodes as
 * `Quantity` does (its JSON codec included), the dimension checked after the
 * quantity is read.
 *
 * **Example** (Prices in euros)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal, Schema } from "effect"
 * import { Dimension, Quantity, QuantitySchema, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const Price = QuantitySchema.QuantityOf(Dimension.make("EUR"))
 * const metres = Quantity.make(BigDecimal.fromBigInt(1n), QuantityUnit.make(Dimension.make("m")))
 *
 * Schema.decodeUnknownExit(Price)(metres) // fails: Expected a Quantity of EUR, got a Quantity of m
 * ```
 *
 * @see {@link Quantity} for quantities of any dimension
 * @stability unstable
 * @category schemas
 * @since 0.3.2
 */
export const QuantityOf = <D extends Dimension_.Exponents>(dimension: Dimension_.Dimension<D>): QuantityOf<D> => {
  const expected = `a Quantity of ${Dimension_.format(dimension)}`
  // A filter, not a guard, so that the refusal names the dimension received; it narrows as the guard would
  return Quantity.check(
    Schema.makeFilter(
      (q: Quantity_.Quantity) =>
        Dimension_.equals(q.unit.dimension, dimension) ||
        `Expected ${expected}, got a Quantity of ${Dimension_.format(q.unit.dimension)}`,
      { expected },
      true
    )
  ) as unknown as QuantityOf<D>
}
// A bound, as a representation carries it: the quantity in its JSON form, exact
const BoundJson = Schema.toCodecJson(Quantity)
// One the JSON form cannot hold (an amount past its 1000 digits) is undefined
const boundJson = (bound: Quantity_.Quantity): Schema.Json | undefined =>
  Option_.getOrUndefined(Schema.encodeOption(BoundJson)(bound)) as Schema.Json | undefined
// A bound check's representation, so that a schema bounded by quantities persists and revives (see revivers); a bound
// the JSON form cannot hold leaves the check without one, and persisting its schema fails (a missing representation)
const represented = (
  id: string,
  payload: { readonly [key: string]: Schema.Json | undefined }
): Schema.Annotations.Filter =>
  Object.values(payload).includes(undefined)
    ? {}
    : { representation: { id: `@lescommitters/effect-quantity/${id}`, payload: payload as Schema.JsonObject } }
// A bound's check, failing quantities of another dimension than the bound's: `Quantity.Order` orders dimensions
// first, so `> 1 m` alone would hold for every time
const ofBoundDimension = (
  check: SchemaAST.Filter<Quantity_.Quantity>,
  bounds: ReadonlyArray<Quantity_.Quantity>
): SchemaAST.Filter<Quantity_.Quantity> => {
  const dimension = bounds[0].unit.dimension
  if (!bounds.every((b) => Dimension_.equals(b.unit.dimension, dimension))) {
    throw new Quantity_.QuantityError({
      message: `bounds of different dimensions: ${bounds.map(described).join(", ")}`
    })
  }
  return Schema.makeFilter(
    (input: Quantity_.Quantity, ast, options) =>
      Dimension_.equals(input.unit.dimension, dimension)
        ? check.run(input, ast, options) ?? true
        : `a quantity of ${Dimension_.format(dimension)}`,
    check.annotations
  )
}

/**
 * Validates that a quantity is greater than the specified quantity (exclusive), in any unit of its
 * dimension.
 *
 * **Gotchas**
 *
 * A quantity of another dimension than the bound's fails the check.
 *
 * @stability unstable
 * @category validation
 * @since 0.1.0
 */
export const isGreaterThanQuantity: (
  exclusiveMinimum: Quantity_.Quantity,
  annotations?: Schema.Annotations.Filter
) => SchemaAST.Filter<Quantity_.Quantity> = (bound, annotations) =>
  ofBoundDimension(
    Schema.makeIsGreaterThan({
      order: Quantity_.Order,
      formatter: described,
      annotate: (b) => represented("isGreaterThanQuantity", { exclusiveMinimum: boundJson(b) })
    })(bound, annotations),
    [bound]
  )
/**
 * Validates that a quantity is greater than or equal to the specified quantity (inclusive), in any unit of its
 * dimension.
 *
 * **Gotchas**
 *
 * A quantity of another dimension than the bound's fails the check.
 *
 * @stability unstable
 * @category validation
 * @since 0.1.0
 */
export const isGreaterThanOrEqualToQuantity: (
  minimum: Quantity_.Quantity,
  annotations?: Schema.Annotations.Filter
) => SchemaAST.Filter<Quantity_.Quantity> = (bound, annotations) =>
  ofBoundDimension(
    Schema.makeIsGreaterThanOrEqualTo({
      order: Quantity_.Order,
      formatter: described,
      annotate: (b) => represented("isGreaterThanOrEqualToQuantity", { minimum: boundJson(b) })
    })(bound, annotations),
    [bound]
  )
/**
 * Validates that a quantity is less than the specified quantity (exclusive), in any unit of its
 * dimension.
 *
 * **Gotchas**
 *
 * A quantity of another dimension than the bound's fails the check.
 *
 * @stability unstable
 * @category validation
 * @since 0.1.0
 */
export const isLessThanQuantity: (
  exclusiveMaximum: Quantity_.Quantity,
  annotations?: Schema.Annotations.Filter
) => SchemaAST.Filter<Quantity_.Quantity> = (bound, annotations) =>
  ofBoundDimension(
    Schema.makeIsLessThan({
      order: Quantity_.Order,
      formatter: described,
      annotate: (b) => represented("isLessThanQuantity", { exclusiveMaximum: boundJson(b) })
    })(bound, annotations),
    [bound]
  )
/**
 * Validates that a quantity is less than or equal to the specified quantity (inclusive), in any unit of its
 * dimension.
 *
 * **Gotchas**
 *
 * A quantity of another dimension than the bound's fails the check.
 *
 * @stability unstable
 * @category validation
 * @since 0.1.0
 */
export const isLessThanOrEqualToQuantity: (
  maximum: Quantity_.Quantity,
  annotations?: Schema.Annotations.Filter
) => SchemaAST.Filter<Quantity_.Quantity> = (bound, annotations) =>
  ofBoundDimension(
    Schema.makeIsLessThanOrEqualTo({
      order: Quantity_.Order,
      formatter: described,
      annotate: (b) => represented("isLessThanOrEqualToQuantity", { maximum: boundJson(b) })
    })(bound, annotations),
    [bound]
  )
/**
 * Validates that a quantity is within a range, in any unit of its dimension.
 *
 * **Details**
 *
 * The minimum and maximum boundaries are inclusive by default. Pass
 * `exclusiveMinimum` or `exclusiveMaximum` to exclude either boundary.
 *
 * @stability unstable
 * @category validation
 * @since 0.1.0
 */
export const isBetweenQuantity: (options: {
  readonly minimum: Quantity_.Quantity
  readonly maximum: Quantity_.Quantity
  readonly exclusiveMinimum?: boolean | undefined
  readonly exclusiveMaximum?: boolean | undefined
}, annotations?: Schema.Annotations.Filter) => SchemaAST.Filter<Quantity_.Quantity> = (options, annotations) =>
  ofBoundDimension(
    Schema.makeIsBetween({
      order: Quantity_.Order,
      formatter: described,
      annotate: (o) =>
        represented("isBetweenQuantity", {
          minimum: boundJson(o.minimum),
          maximum: boundJson(o.maximum),
          ...(o.exclusiveMinimum === true ? { exclusiveMinimum: true } : {}),
          ...(o.exclusiveMaximum === true ? { exclusiveMaximum: true } : {})
        })
    })(options, annotations),
    [options.minimum, options.maximum]
  )
/**
 * Validates that a quantity is positive.
 *
 * @stability unstable
 * @category validation
 * @since 0.1.0
 */
export const isPositiveQuantity = (annotations?: Schema.Annotations.Filter): SchemaAST.Filter<Quantity_.Quantity> =>
  Schema.makeFilter((q: Quantity_.Quantity) => Quantity_.isPositive(q), {
    expected: "a positive quantity",
    ...annotations
  })
/**
 * Validates that a quantity is zero or positive.
 *
 * @stability unstable
 * @category validation
 * @since 0.1.0
 */
export const isNonNegativeQuantity = (annotations?: Schema.Annotations.Filter): SchemaAST.Filter<Quantity_.Quantity> =>
  Schema.makeFilter((q: Quantity_.Quantity) => !Quantity_.isNegative(q), {
    expected: "a non-negative quantity",
    ...annotations
  })
/**
 * Type-level representation of {@link QuantityFromAmount}.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export interface QuantityFromAmount<D extends Dimension_.Exponents>
  extends Schema.decodeTo<Schema.declare<Quantity_.Quantity<D>>, Schema.String>
{
  readonly "Rebuild": QuantityFromAmount<D>
}
/**
 * Creates a schema for a wire format that stores only the amount, as a
 * decimal string, the unit being fixed by the schema: `"12.50"` in euros.
 *
 * **Details**
 *
 * Decoding reads the amount exactly; encoding writes the amount in the
 * schema's unit, and fails rather than rounding when that unit cannot hold
 * it exactly. The amount is a string so that no digit is lost to a binary
 * number.
 *
 * **Example** (Amounts stored in euros)
 *
 * ```ts import.meta.vitest
 * import { Schema } from "effect"
 * import { Dimension, Quantity, QuantitySchema, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const EUR = QuantityUnit.make(Dimension.make("EUR"))
 * const Price = QuantitySchema.QuantityFromAmount(EUR)
 *
 * Quantity.format(Schema.decodeUnknownSync(Price)("12.50")) // => "12.5 EUR"
 * ```
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const QuantityFromAmount = <D extends Dimension_.Exponents>(
  unit: QuantityUnit.Unit<D>
): QuantityFromAmount<D> =>
  Schema.String.annotate({ expected: "a decimal amount" }).pipe(
    Schema.decodeTo(
      Schema.declare((u: unknown): u is Quantity_.Quantity<D> =>
        Quantity_.isQuantity(u) && Dimension_.equals(u.unit.dimension, unit.dimension), {
        expected: `a Quantity of ${Dimension_.format(unit.dimension)}`,
        toCodecArbitrary: ({ constraint }) =>
          boundedQuantityArbitrary(constraint ?? {}, unit)
      }),
      SchemaTransformation.transformEffect<Quantity_.Quantity<D>, string>({
        decode: (text, options) => {
          // An empty text, or one without digits, is no zero
          const amount = /\d/.test(text) ? BigDecimal_.fromString(text) : Option_.none()
          return Option_.isNone(amount)
            ? Effect.fail(new SchemaIssue.InvalidValue({ expected: "a decimal amount" }, text, options))
            : Effect.succeed(Quantity_.make(amount.value, unit))
        },
        // Writes the amount exactly, or fails: an amount with no finite decimal in the unit is not rounded
        encode: (quantity, options) => {
          const converted = uncheckedQuantity.convert(quantity, unit)
          return typeof converted === "string"
            ? Effect.fail(
              new SchemaIssue.InvalidValue(
                { message: `${described(quantity)} has no finite decimal in ${QuantityUnit.format(unit)}` },
                quantity,
                options
              )
            )
            : encodedAmount(quantity, converted.amount, options)
        }
      })
    )
  ) as any
// A quantity in a message: its text, or past what can be written (an exponent past a million), its dimension; a
// failure is described, never thrown in turn
const described = (quantity: Quantity_.Quantity): string => {
  try {
    return Quantity_.format(quantity)
  } catch {
    return `a quantity of ${Dimension_.format(quantity.unit.dimension)} past what can be written`
  }
}

// An amount's text, or a failure when the decoder would refuse it (`BigDecimal.fromString` reads exponents in a
// narrower range than `BigDecimal.format` writes): a writer never writes what its reader refuses
const encodedAmount = (
  quantity: Quantity_.Quantity,
  amount: BigDecimal_.BigDecimal,
  options: SchemaAST.ParseOptions
) => {
  const text = BigDecimal_.format(amount)
  return Option_.isSome(BigDecimal_.fromString(text))
    ? Effect.succeed(text)
    : Effect.fail(
      new SchemaIssue.InvalidValue(
        { message: `${described(quantity)}: its amount would not be read back` },
        quantity,
        options
      )
    )
}
// Quantities a codec writes: amounts in units of its own symbols, one or two raised to powers from -3 to 3, kept
// when the codec writes them (a unit with no finite decimal for the amount, or none the codec can name, is left out)
const codecQuantityArbitrary = (codec: QuantityCodec.Codec) => {
  const units = (codec as unknown as { readonly units: QuantityCodec.UnitTable }).units
  // A codec reading only short texts writes no longer ones: amounts of half as many digits, few decimals, leave room
  // for the sign, the separators and a unit (every reading has a bound, 16384 characters by default: only a short one
  // narrows what is generated)
  const length = (codec as unknown as { readonly notation: { readonly read: { readonly maximumLength: number } } })
    .notation.read.maximumLength
  const short = length < 40
  const bound = short ? 10 ** Math.max(1, Math.floor(length / 2)) : 1e12
  const symbols = Object.keys(units)
  if (symbols.length === 0) {
    return linkDecoding<Quantity_.Quantity>()(
      Schema.Int.check(Schema.isBetween({ minimum: -bound, maximum: bound })),
      SchemaGetter.transform((n: number) =>
        Quantity_.make(BigDecimal_.fromBigInt(globalThis.BigInt(n)), QuantityUnit.one)
      )
    )
  }
  const Symbol = Schema.Literals(symbols as [string, ...Array<string>])
  const Exponent = Schema.Literals([1, 2, 3, -1, -2, -3])
  const raise = QuantityUnit.pow as (unit: QuantityUnit.Unit, n: number) => QuantityUnit.Unit
  type Parts = {
    readonly digits: number
    readonly scale: number
    readonly first: string
    readonly exponent: number
    readonly second?: { readonly symbol: string; readonly exponent: number }
  }
  const build = (parts: Parts): Quantity_.Quantity => {
    const first = raise(units[parts.first], parts.exponent)
    const unit = parts.second === undefined
      ? first
      : QuantityUnit.multiply(first, raise(units[parts.second.symbol], parts.second.exponent))
    return Quantity_.make(BigDecimal_.make(globalThis.BigInt(parts.digits), parts.scale), unit)
  }
  return linkDecoding<Quantity_.Quantity>()(
    Schema.Struct({
      digits: Schema.Int.check(Schema.isBetween({ minimum: -bound, maximum: bound })),
      scale: Schema.Int.check(Schema.isBetween({ minimum: short ? 0 : -3, maximum: short ? 2 : 6 })),
      first: Symbol,
      exponent: Exponent,
      second: Schema.optionalKey(Schema.Struct({ symbol: Symbol, exponent: Exponent }))
    }).check(
      Schema.makeFilter((parts: Parts) =>
        Result_.isSuccess(QuantityCodec.encode(build(parts), codec)) ? undefined : "a quantity the codec writes"
      )
    ),
    SchemaGetter.transform(build)
  )
}

/**
 * Type-level representation of {@link QuantityFromString}.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export interface QuantityFromString extends Schema.decodeTo<Quantity, Schema.String> {
  readonly "Rebuild": QuantityFromString
}
/**
 * Creates a schema that reads a quantity from text through a vocabulary
 * (`"12.5 k€/seat"`) and writes it back with `QuantityCodec.encode`.
 *
 * **Details**
 *
 * Decoding fails for an invalid amount, unit, or vocabulary; encoding fails
 * when the vocabulary cannot name the unit.
 *
 * Its arbitrary generates quantities the codec writes: amounts in units made
 * of the codec's own symbols, one or two of them raised to powers from -3 to
 * 3 (`km`, `km^2`, `km/h^2`), so that every generated value encodes and reads
 * back.
 *
 * @see {@link Quantity} for a codec that needs no vocabulary
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const QuantityFromString = (codec: QuantityCodec.Codec): QuantityFromString =>
  Schema.String.annotate({ expected: "a string that will be decoded as a Quantity" }).pipe(
    Schema.decodeTo(
      Quantity.annotate({ toCodecArbitrary: () => codecQuantityArbitrary(codec) }),
      resultStringTransformation(QuantityCodec.decode(codec), QuantityCodec.encode(codec))
    )
  )

/**
 * Type-level representation of {@link Kinded}.
 *
 * @stability unstable
 * @category models
 * @since 0.6.0
 */
export interface Kinded<
  K extends string,
  D extends Dimension_.Exponents,
  N extends string,
  S extends Schema.Codec<Quantity_.Quantity<D>, unknown, unknown, unknown>
> extends Schema.decodeTo<Schema.declare<QuantityKind.Kinded<K, D, N>>, S> {
  readonly "Rebuild": Kinded<K, D, N, S>
}
/**
 * Creates a schema for the values of a kind, from a schema of its
 * quantities: the quantity read, checked as a value of the kind; the value,
 * a quantity, written.
 *
 * **Details**
 *
 * The wire format is the quantity schema's: `QuantityFromAmount(euro)`
 * stores `"12.50"`, `QuantityOf(dimension)` the JSON form of `Quantity`,
 * its kind included. Decoding fails off the kind's step, and on a quantity
 * of another kind.
 *
 * **Example** (Net prices stored as amounts in euros)
 *
 * ```ts import.meta.vitest
 * import { Schema } from "effect"
 * import { Dimension, QuantityKind, QuantitySchema, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const euro = QuantityUnit.make(Dimension.make("EUR"))
 * const Net = QuantityKind.make("NetPrice", euro)
 * const NetAmount = QuantitySchema.Kinded(Net, QuantitySchema.QuantityFromAmount(euro))
 *
 * Schema.decodeUnknownSync(NetAmount)("12.50").unit.kind // => "NetPrice"
 * ```
 *
 * @stability unstable
 * @category schemas
 * @since 0.6.0
 */
export const Kinded = <
  K extends string,
  D extends Dimension_.Exponents,
  N extends string,
  S extends Schema.Codec<Quantity_.Quantity<D>, unknown, unknown, unknown>
>(kind: QuantityKind.Kind<K, D, N>, from: S): Kinded<K, D, N, S> =>
  from.pipe(
    Schema.decodeTo(
      Schema.declare(kind.is, { expected: `a ${kind.name}` }),
      SchemaTransformation.transformEffect<QuantityKind.Kinded<K, D, N>, Quantity_.Quantity<D>>({
        decode: (quantity, options) => {
          let checked: QuantityKind.Kinded<K, D, N> | "inexact"
          try {
            checked = kind.check(quantity) as QuantityKind.Kinded<K, D, N> | "inexact"
          } catch (e) {
            // a quantity of another kind (the JSON form names its kind)
            return Effect.fail(new SchemaIssue.InvalidValue({ message: (e as Error).message }, quantity, options))
          }
          return checked === "inexact"
            ? Effect.fail(
              new SchemaIssue.InvalidValue(
                { message: `a ${kind.name} is a multiple of ${described(kind.step!)}, not ${described(quantity)}` },
                quantity,
                options
              )
            )
            : Effect.succeed(checked)
        },
        encode: (value) => Effect.succeed(value)
      })
    )
  ) as never

const fixedReviver = (id: string, schema: Schema.Top): SchemaRepresentation.DeclarationReviver<null> =>
  SchemaRepresentation.makeReviverDeclaration(
    id,
    Schema.Null,
    // A representation written elsewhere may carry none: no annotation then
    ({ annotations }) => schema.annotate({ ...annotations })
  )

/**
 * Reviver for persisted {@link Dimension} declarations.
 *
 * @see {@link revivers} for every reviver of this module
 * @category schemas
 * @since 0.1.0
 */
export const DimensionReviver: SchemaRepresentation.DeclarationReviver<null> = fixedReviver(
  "@lescommitters/effect-quantity/Dimension",
  Dimension
)

/**
 * Reviver for persisted {@link Quantity} declarations.
 *
 * @see {@link revivers} for every reviver of this module
 * @category schemas
 * @since 0.1.0
 */
export const QuantityReviver: SchemaRepresentation.DeclarationReviver<null> = fixedReviver(
  "@lescommitters/effect-quantity/Quantity",
  Quantity
)

const boundReviver = <K extends string>(
  name: string,
  key: K,
  make: (bound: Quantity_.Quantity, annotations?: Schema.Annotations.Filter) => SchemaAST.Filter<Quantity_.Quantity>
) =>
  SchemaRepresentation.makeReviverFilter(
    `@lescommitters/effect-quantity/${name}`,
    Schema.Struct({ [key]: BoundJson } as { readonly [k in K]: typeof BoundJson }),
    ({ annotations, payload }) =>
      make((payload as unknown as { readonly [k: string]: Quantity_.Quantity })[key], annotations)
  )

/**
 * Reviver for persisted {@link isGreaterThanQuantity} checks.
 *
 * @see {@link revivers} for every reviver of this module
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const isGreaterThanQuantityReviver: SchemaRepresentation.FilterReviver<{
  readonly exclusiveMinimum: Quantity_.Quantity
}> = boundReviver(
  "isGreaterThanQuantity",
  "exclusiveMinimum",
  isGreaterThanQuantity
)

/**
 * Reviver for persisted {@link isGreaterThanOrEqualToQuantity} checks.
 *
 * @see {@link revivers} for every reviver of this module
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const isGreaterThanOrEqualToQuantityReviver: SchemaRepresentation.FilterReviver<{
  readonly minimum: Quantity_.Quantity
}> = boundReviver(
  "isGreaterThanOrEqualToQuantity",
  "minimum",
  isGreaterThanOrEqualToQuantity
)

/**
 * Reviver for persisted {@link isLessThanQuantity} checks.
 *
 * @see {@link revivers} for every reviver of this module
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const isLessThanQuantityReviver: SchemaRepresentation.FilterReviver<{
  readonly exclusiveMaximum: Quantity_.Quantity
}> = boundReviver(
  "isLessThanQuantity",
  "exclusiveMaximum",
  isLessThanQuantity
)

/**
 * Reviver for persisted {@link isLessThanOrEqualToQuantity} checks.
 *
 * @see {@link revivers} for every reviver of this module
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const isLessThanOrEqualToQuantityReviver: SchemaRepresentation.FilterReviver<{
  readonly maximum: Quantity_.Quantity
}> = boundReviver(
  "isLessThanOrEqualToQuantity",
  "maximum",
  isLessThanOrEqualToQuantity
)

/**
 * Reviver for persisted {@link isBetweenQuantity} checks.
 *
 * @see {@link revivers} for every reviver of this module
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const isBetweenQuantityReviver: SchemaRepresentation.FilterReviver<{
  readonly minimum: Quantity_.Quantity
  readonly maximum: Quantity_.Quantity
  readonly exclusiveMinimum?: boolean
  readonly exclusiveMaximum?: boolean
}> = SchemaRepresentation
  .makeReviverFilter(
    "@lescommitters/effect-quantity/isBetweenQuantity",
    Schema.Struct({
      minimum: BoundJson,
      maximum: BoundJson,
      exclusiveMinimum: Schema.optionalKey(Schema.Boolean),
      exclusiveMaximum: Schema.optionalKey(Schema.Boolean)
    }),
    ({ annotations, payload }) => isBetweenQuantity(payload, annotations)
  )

/**
 * The revivers of this module's declarations and bound checks, to pass to
 * `SchemaRepresentation.fromRepresentation` with Effect's own: Effect does not
 * know these declarations, so a persisted schema using them is revived only
 * with these.
 *
 * **Example** (Reviving a persisted quantity schema, bounds included)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal, Schema, SchemaRepresentation } from "effect"
 * import { Dimension, Quantity, QuantitySchema, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const metre = QuantityUnit.make(Dimension.make("m"))
 * const metres = (s: string) => Quantity.make(BigDecimal.fromStringUnsafe(s), metre)
 * const Length = QuantitySchema.Quantity.check(QuantitySchema.isGreaterThanOrEqualToQuantity(metres("1.5")))
 *
 * const document = SchemaRepresentation.toRepresentation(Length.ast)
 * const revived = SchemaRepresentation.fromRepresentation(document, { revivers: QuantitySchema.revivers })
 * Schema.is(revived as typeof Length)(metres("2")) // => true
 * Schema.is(revived as typeof Length)(metres("1")) // => false
 * ```
 *
 * @category schemas
 * @since 0.1.0
 */
export const revivers: ReadonlyArray<SchemaRepresentation.AnyReviver> = [
  DimensionReviver,
  QuantityReviver,
  isGreaterThanQuantityReviver,
  isGreaterThanOrEqualToQuantityReviver,
  isLessThanQuantityReviver,
  isLessThanOrEqualToQuantityReviver,
  isBetweenQuantityReviver
]
