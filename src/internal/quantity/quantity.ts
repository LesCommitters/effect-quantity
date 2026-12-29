// Quantity, internal: quantity. The public module is src/Quantity.ts, which re-exports what it states
import * as BigDecimal from "effect/BigDecimal"
import type * as Brand from "effect/Brand"
import * as Combiner from "effect/Combiner"
import * as Data from "effect/Data"
import * as Equal from "effect/Equal"
import * as Equ from "effect/Equivalence"
import { dual, identity } from "effect/Function"
import * as Hash from "effect/Hash"
import type { Inspectable } from "effect/Inspectable"
import * as Option from "effect/Option"
import * as order from "effect/Order"
import type { Pipeable } from "effect/Pipeable"
import { hasProperty } from "effect/Predicate"
import * as Reducer from "effect/Reducer"
import * as Result from "effect/Result"
import type * as Types from "effect/Types"
import * as Dimension from "../../Dimension.ts"
import * as internal from "../../internal/dimension.ts"
import {
  type Decimals,
  decimalsIn$ as decimalsIn,
  dimensionKey$ as dimensionKey,
  invalidMode$ as invalidMode,
  type Notation,
  type Precision,
  precisionFor$ as precisionFor,
  roundingModes$ as roundingModes
} from "./codec.ts"
import { isDigitCode$ as isDigitCode, maximumUnitExponent$ as maximumUnitExponent, parseUnit } from "./read.ts"
import {
  type Decoder,
  dimensionlessKey$ as dimensionlessKey,
  type Encoder,
  Lexicon$ as Lexicon,
  lexiconOf$ as lexiconOf,
  parsedLimit$ as parsedLimit
} from "./vocabulary.ts"

const TypeId = "~effect/Quantity"

const UnitTypeId = "~effect/Quantity/Unit"

// Marks in types only: no value holds them (a multiple of a step is the quantity itself)
declare const MultipleOfTypeId: unique symbol
declare const StepTypeId: unique symbol

const QuantityErrorTypeId = "~effect/Quantity/QuantityError"

export type Exponents = Dimension.Exponents

// One dimension, known at compile time: quantities of a dimension known only at runtime are refined first
// (`refine`, `hasDimension`), so that an operation on them cannot meet two dimensions and throw
// A dimension with no name at all comes from an argument that is no quantity (a number, a point) or one typed with no
// dimension: the hint lands on the argument checked against it, so it names the other one
type SameAs<A extends Exponents, B extends Exponents> = string extends keyof A ? {
    readonly "the other argument is not a Quantity of a known dimension: a number, a QuantityPoint, or a Quantity to refine first":
      A
  }
  : Unknown<A> extends true ? { readonly "dimension unknown at compile time: refine the quantity first": A }
  : Dimension.SameAs<A, B>

// A number where a quantity goes: refused with what takes one
type NotANumber<Hint extends string> = number & { readonly [K in Hint]: never }

// A vocabulary or a decoder where an encoder goes: refused with what writes
type ReadsOnly = Decoder & {
  readonly "a vocabulary only reads: to write, make a codec, QuantityCodec.codec(vocabulary, { write: \"fraction\" })":
    never
}

// A dimension known at compile time, as a bound: one not known is refused, and the call falls to an overload naming why
type Known<D extends Exponents> = Unknown<D> extends true ? never : Exponents

// A dimension not fully known: any name, an exponent not a literal, or an exponent that may be absent
type Unknown<A> = string extends keyof A ? true
  : number extends A[keyof A] ? true
  : { [K in keyof A]-?: {} extends Pick<A, K> ? K : never }[keyof A] extends never ? false
  : true

/**
 * A plain number: a `number`, a `bigint`, or a `BigDecimal`. A non-integer
 * `number` is read through its shortest decimal form, so `0.1` is exactly one
 * tenth.
 *
 * **Gotchas**
 *
 * Quantities are exact: there is no infinite or not-a-number quantity. A
 * `number` that is `NaN` or infinite makes `prorate` return `"out-of-domain"`.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Scalar = number | bigint | BigDecimal.BigDecimal

// An integer known at compile time: a literal, never NaN, infinite, or fractional; the messages name the way out
type IntegerLiteral<N, Runtime extends string, Fraction extends string> = number extends N ?
  { readonly [_ in `a number known only at runtime may be NaN, infinite or fractional: ${Runtime}`]: N }
  : `${N & number}` extends `${string}.${string}` | `${string}e${string}` | "NaN" | "Infinity" | "-Infinity" ?
    { readonly [_ in `not an integer: ${Fraction}`]: N }
  : internal.TooLong<`${N & number}`> extends true ?
    { readonly [_ in `16 digits or more, maybe unsafe: ${Runtime}`]: N }
  : unknown

type Factor<N> = IntegerLiteral<N, "use timesNumber", "use timesBigDecimal">

/**
 * Where and how to round a result: `scale` is the number of decimal places
 * kept in the amount (negative to round to tens, hundreds, …), and `mode` is
 * required, so every rounding is explicit. A scale that is not a whole number
 * is `"out-of-domain"`, and a whole number past the safe integers
 * `"out-of-range"`.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export interface Rounding<M extends RoundingMode = RoundingMode> {
  readonly scale: number
  readonly mode: M
  /** A step is named by `scale` or by `quantum`, never both */
  readonly quantum?: never
}

/**
 * A rounding to a step that need not be a power of ten: the result is the
 * multiple of `quantum`, a positive quantity of the result's dimension, that
 * `mode` chooses, in the quantum's unit (cash rounding to `0.05 CHF`). To
 * `scale` decimals of a unit is to the quantum `10^-scale` of that unit
 * (quantity-spec D83, D84). A quantum that is not positive is
 * `"out-of-domain"`.
 *
 * @see {@link Rounding} for a step in decimals
 * @stability unstable
 * @category models
 * @since 0.4.1
 */
export interface QuantumRounding<D extends Exponents = Exponents, M extends RoundingMode = RoundingMode> {
  readonly quantum: Quantity<D>
  readonly mode: M
  /** A step is named by `scale` or by `quantum`, never both */
  readonly scale?: never
}

/**
 * A rounding of a plain number, a ratio, to a step that need not be a power
 * of ten: the multiple of `quantum`, a positive number, that `mode` chooses
 * (quantity-spec D84).
 *
 * @see {@link QuantumRounding} for a step of a quantity
 * @stability unstable
 * @category models
 * @since 0.4.1
 */
export interface NumberRounding<M extends RoundingMode = RoundingMode> {
  readonly quantum: BigDecimal.BigDecimal
  readonly mode: M
  /** A step is named by `scale` or by `quantum`, never both */
  readonly scale?: never
}

/**
 * How a rounding chooses between the two multiples around a value: one of
 * `BigDecimal`'s modes, or `"unnecessary"`, which rounds nothing: the value
 * when it is already a multiple, else `"inexact"` (quantity-spec D79). The
 * operation's outcome names `"inexact"` only when its mode may be
 * `"unnecessary"`.
 *
 * The modes: `"ceil"`, `"floor"`, `"to-zero"`, `"from-zero"`, `"half-ceil"`,
 * `"half-floor"`, `"half-to-zero"`, `"half-from-zero"` (what is often called
 * half up), `"half-even"` (banker's rounding), `"half-odd"` and `"unnecessary"`.
 *
 * **Example** (Cents, exactly or not at all)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const EUR = QuantityUnit.make(Dimension.make("EUR"))
 * const cent = Quantity.make(BigDecimal.fromStringUnsafe("0.01"), EUR)
 * const exactly = (amount: string) =>
 *   Quantity.round(Quantity.make(BigDecimal.fromStringUnsafe(amount), EUR), { quantum: cent, mode: "unnecessary" })
 *
 * Quantity.format(exactly("2.30") as Quantity.Quantity) // => "2.3 EUR"
 * exactly("2.345") // => "inexact"
 * ```
 *
 * @stability unstable
 * @category models
 * @since 0.3.0
 */
export type RoundingMode = BigDecimal.RoundingMode | "unnecessary"

/**
 * The reason a rounding by the mode `M` adds to its outcome: `"inexact"`
 * when `M` may be `"unnecessary"`, none otherwise.
 *
 * @stability unstable
 * @category models
 * @since 0.3.0
 */
export type InexactBy<M> = "unnecessary" extends M ? "inexact" : never

/**
 * Why an operation has no result, named by its meaning.
 *
 * **Details**
 *
 * - `"division-by-zero"`: the value does not exist (`x / 0`, a negative
 *   power of zero, shares of a zero total).
 * - `"non-terminating"`: the exact value exists but its decimal expansion
 *   never ends (`1 / 3`, one minute in hours): round it explicitly.
 * - `"out-of-domain"`: an argument outside the operation's domain (a
 *   quantum or unit factor that is not positive, negative ratios, bounds out
 *   of order).
 * - `"inexact"`: a rounding by `"unnecessary"` that would change the value.
 * - `"out-of-range"`: the result exceeds what a quantity holds (a scale past
 *   the safe integers).
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Undefined = "division-by-zero" | "non-terminating" | "out-of-domain" | "inexact" | "out-of-range"

/**
 * The result of an operation that is not defined for every input: the value,
 * or the reason it has none, as a string literal. Nothing is allocated for
 * either; each operation's type names exactly the reasons it can return.
 *
 * **When to use**
 *
 * Use to read a partial operation's result without allocating: narrow it
 * with `isDefined` (or `typeof result === "string"`), or turn it into an
 * `Option` or a `Result` with `toOption` and `toResult` where a pipeline
 * wants one.
 *
 * **Example** (A division, its reason, and as an Option)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal, Option } from "effect"
 * import { Quantity, QuantitySI } from "@lescommitters/effect-quantity"
 *
 * const { m, s } = QuantitySI.units
 * const metres = (n: bigint) => Quantity.make(BigDecimal.fromBigInt(n), m)
 * const seconds = (n: bigint) => Quantity.make(BigDecimal.fromBigInt(n), s)
 *
 * const speed = Quantity.divide(metres(10n), seconds(4n))
 * Quantity.isDefined(speed) ? Quantity.format(speed) : speed // => "2.5 m·s^-1"
 * Quantity.divide(metres(1n), seconds(0n)) // => "division-by-zero"
 * Quantity.isDefined(Quantity.divide(metres(1n), seconds(3n))) // => true
 * Option.isSome(Quantity.toOption(speed)) // => true
 * ```
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Outcome<A, R extends Undefined = Undefined> = A | R

/**
 * Checks whether an outcome holds a value rather than a reason.
 *
 * @stability unstable
 * @category guards
 * @since 0.1.0
 */
export const isDefined = <A, R extends Undefined>(outcome: Outcome<A, R>): outcome is A => typeof outcome !== "string"

/**
 * An outcome as an `Option`: `Some` of its value, `None` for a reason.
 *
 * @stability unstable
 * @category converting
 * @since 0.1.0
 */
export const toOption = <A, R extends Undefined>(outcome: Outcome<A, R>): Option.Option<A> =>
  typeof outcome === "string" ? Option.none() : Option.some(outcome as A)

/**
 * An outcome as a `Result`: its value, or its reason as the failure.
 *
 * @stability unstable
 * @category converting
 * @since 0.1.0
 */
export const toResult = <A, R extends Undefined>(outcome: Outcome<A, R>): Result.Result<A, R> =>
  typeof outcome === "string" ? Result.fail(outcome as R) : Result.succeed(outcome as A)

// What an operation on quantities of one dimension returns, by name
interface Results<A extends Exponents> {
  readonly quantity: Quantity<A>
  readonly quantities: Array<Quantity<A>>
  readonly boolean: boolean
  readonly ratio: Outcome<Quantity<{}>, "division-by-zero" | "out-of-range">
  readonly quotient: Outcome<readonly [quotient: bigint, remainder: Quantity<A>], "division-by-zero">
  readonly remainder: Outcome<Quantity<A>, "division-by-zero">
  readonly rounded: Outcome<Quantity<A>, "out-of-domain">
  readonly clamped: Outcome<Quantity<A>, "out-of-domain">
  readonly prorated: Outcome<Quantity<A>, "division-by-zero" | "out-of-domain">
  readonly allocated: Outcome<Array<Quantity<A>>, "out-of-domain">
  readonly partitioned: Outcome<Array<Quantity<A>>, "out-of-domain">
}

// Options of an operation, by name; `C` is the compile-time check put on their quantities
interface Options<B extends Exponents, C = unknown> {
  readonly range: { readonly minimum: Quantity<B> & C; readonly maximum: Quantity<B> & C }
  readonly round: { readonly quantum: Quantity<B> & C; readonly mode: RoundingMode }
  readonly allocate: { readonly ratios: ReadonlyArray<number | bigint>; readonly quantum: Quantity<B> & C }
  readonly split: { readonly parts: number; readonly quantum: Quantity<B> & C }
  readonly partition: { readonly breakpoints: ReadonlyArray<Quantity<B> & C> }
  readonly prorate: {
    readonly part: Scalar
    readonly whole: Scalar
    readonly quantum: Quantity<B> & C
    readonly mode: RoundingMode
  }
}

/**
 * The mark a value of a kind carries in its type (`QuantityKind.Kinded`).
 *
 * @internal
 */
export declare const KindTypeId: unique symbol

// The kind a quantity's type names (`QuantityKind`), never for one of no kind
type KindOf<Q> = Q extends { readonly [KindTypeId]: { readonly _K: (_: never) => infer K } } ? K : never

// Two quantities meet in an operation of one kind when their types name at most one kind (VIM 1.2); else the second
// is refused, naming both kinds
type KindsMeet<S, T> = [KindOf<S>] extends [never] ? unknown
  : [KindOf<T>] extends [never] ? unknown
  : [KindOf<S>] extends [KindOf<T>] ? [KindOf<T>] extends [KindOf<S>] ? unknown
    : { readonly "two kinds do not meet (VIM 1.2)": readonly [KindOf<S>, KindOf<T>] }
  : { readonly "two kinds do not meet (VIM 1.2)": readonly [KindOf<S>, KindOf<T>] }

// What a quantity beside one of the type `S` may be: of no kind, or of the kind `S` names (VIM 1.2)
type KindLike<S> = [KindOf<S>] extends [never] ? unknown
  : { readonly [KindTypeId]?: { readonly _K: (_: never) => KindOf<S> } }

// A dual operation on two quantities of one dimension and at most one kind. The check sits on
// either argument, so a generic call (such as `make(…)`) infers in both places.
type Binary<R extends keyof Results<Exponents>> = {
  <B extends Exponents, T>(
    that: Quantity<B> & T
  ): <A extends Exponents, S>(self: Quantity<A> & S & SameAs<B, A> & KindsMeet<T, S>) => Results<A>[R]
  <A extends Exponents, B extends Exponents, S, T>(
    self: Quantity<A> & S,
    that: Quantity<B> & T & SameAs<A, B> & KindsMeet<S, T>
  ): Results<A>[R]
  <A extends Exponents, B extends Exponents, S, T>(
    self: Quantity<A> & S & SameAs<B, A> & KindsMeet<T, S>,
    that: Quantity<B> & T
  ): Results<A>[R]
}

// A dual operation on two quantities that keeps multiples of one step (D85): two multiples of a step give one, read
// before `Binary`, which takes the rest
type Keeping = {
  <A extends Exponents, N extends string, T>(
    that: MultipleOf<A, N> & T
  ): <S extends Quantity<A>>(self: S & KindsMeet<T, S>) => KeptBoth<S, MultipleOf<A, N>>
  <A extends Exponents, N extends string, S, T>(
    self: MultipleOf<A, N> & S,
    that: MultipleOf<A, N> & T & KindsMeet<S, T>
  ): MultipleOf<A, N>
}

// A dual rounding to a step, read before `Binary`: a multiple of it, with no reason (a step is positive)
type ToStep = {
  <A extends Exponents, N extends string>(step: Step<A, N>): (self: Quantity<A>) => MultipleOf<A, N>
  <A extends Exponents, N extends string>(self: Quantity<NoInfer<A>>, step: Step<A, N>): MultipleOf<A, N>
}

// A dual rounding by a mode to a step, read before `WithMode`: a multiple of it, `"inexact"` its one reason when the
// mode may be `"unnecessary"`
type RoundToStep = {
  <A extends Exponents, N extends string, M extends RoundingMode>(
    options: { readonly quantum: Step<A, N>; readonly mode: M }
  ): (self: Quantity<A>) => Outcome<MultipleOf<A, N>, InexactBy<M>>
  <A extends Exponents, N extends string, M extends RoundingMode>(
    self: Quantity<NoInfer<A>>,
    options: { readonly quantum: Step<A, N>; readonly mode: M }
  ): Outcome<MultipleOf<A, N>, InexactBy<M>>
}

// What a division's remainder is when the dividend or the divisor is negative (quantity-spec D50)
/**
 * The sign of a remainder, which mathematics leaves to a choice (Boute, 1992): `"floored"` takes the sign of the
 * divisor (Knuth, *The Art of Computer Programming* 1.2.4: `x mod y = x - y⌊x/y⌋`, the default), `"euclidean"` is
 * never negative, `"truncated"` takes the sign of the dividend (C and ECMAScript).
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Convention = "truncated" | "floored" | "euclidean"

/**
 * The options of a division with a remainder: its `convention`, `"floored"` when none is given.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export interface DivisionOptions {
  readonly convention?: Convention | undefined
}

// A dual operation on two quantities of one dimension, with the options of a division
type WithConvention<R extends keyof Results<Exponents>> = {
  <B extends Exponents, T>(
    that: Quantity<B> & T,
    options?: DivisionOptions
  ): <A extends Exponents, S>(self: Quantity<A> & S & SameAs<B, A> & KindsMeet<T, S>) => Results<A>[R]
  <A extends Exponents, B extends Exponents, S, T>(
    self: Quantity<A> & S,
    that: Quantity<B> & T & SameAs<A, B> & KindsMeet<S, T>,
    options?: DivisionOptions
  ): Results<A>[R]
  <A extends Exponents, B extends Exponents, S, T>(
    self: Quantity<A> & S & SameAs<B, A> & KindsMeet<T, S>,
    that: Quantity<B> & T,
    options?: DivisionOptions
  ): Results<A>[R]
}

// A dual operation rounding by the mode of its options: `"inexact"` among its reasons when that mode may be
// `"unnecessary"`
type WithMode<O extends "round" | "prorate", R extends keyof Results<Exponents>> = {
  <B extends Exponents, M extends RoundingMode, T>(
    options: Options<B, T>[O] & { readonly mode: M }
  ): <A extends Exponents, S>(self: Quantity<A> & S & SameAs<B, A> & KindsMeet<T, S>) => Results<A>[R] | InexactBy<M>
  <A extends Exponents, B extends Exponents, M extends RoundingMode, S>(
    self: Quantity<A> & S,
    options: Options<B, SameAs<A, B> & KindLike<S>>[O] & { readonly mode: M }
  ): Results<A>[R] | InexactBy<M>
  <A extends Exponents, B extends Exponents, M extends RoundingMode, S, T>(
    self: Quantity<A> & S & SameAs<B, A> & KindsMeet<T, S>,
    options: Options<B, T>[O] & { readonly mode: M }
  ): Results<A>[R] | InexactBy<M>
}

// A dual operation on a quantity and options holding quantities of its dimension
type WithOptions<O extends keyof Options<Exponents>, R extends keyof Results<Exponents>> = {
  <B extends Exponents, T>(
    options: Options<B, T>[O]
  ): <A extends Exponents, S>(self: Quantity<A> & S & SameAs<B, A> & KindsMeet<T, S>) => Results<A>[R]
  <A extends Exponents, B extends Exponents, S>(
    self: Quantity<A> & S,
    options: Options<B, SameAs<A, B> & KindLike<S>>[O]
  ): Results<A>[R]
  <A extends Exponents, B extends Exponents, S, T>(
    self: Quantity<A> & S & SameAs<B, A> & KindsMeet<T, S>,
    options: Options<B, T>[O]
  ): Results<A>[R]
}

/**
 * Represents a unit: a dimension and an exact, positive conversion factor
 * to the dimension's base unit.
 *
 * **Details**
 *
 * The factor is `numerator / denominator × 10^exponent`. An amount `a` denotes
 * `a × factor` of the dimension's base unit: `k€` is `EUR` with factor
 * `10^3`, a mile is `m` with factor `1609.344`, an hour is `s` with factor
 * `3600`, a kilometre per hour is `m·s^-1` with factor `5/18`. Most units are
 * powers of ten (`numerator` and `denominator` are `1`). The type parameter
 * is the dimension's exponents.
 *
 * **Gotchas**
 *
 * Products and powers of units add and multiply their exponents. A result
 * past a safe integer (2^53) is a defect, as a numeric overflow is: no unit
 * in use comes near it, and literals of 16 digits or more do not compile.
 *
 * @see {@link makeUnit} for creating units
 * @see {@link parseUnit} for reading units from text
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export interface Unit<out D extends Exponents = Exponents> extends Pipeable, Equal.Equal, Inspectable {
  readonly [UnitTypeId]: { readonly _D: Types.Covariant<D> }
  readonly dimension: Dimension.Dimension<D>
  readonly exponent: Exponent
  /** With `denominator` and `exponent`, the unit's factor: `numerator / denominator × 10^exponent`. */
  readonly numerator: bigint
  /** With `numerator` and `exponent`, the unit's factor: `numerator / denominator × 10^exponent`. */
  readonly denominator: bigint
  /**
   * The kind of quantity the unit names (VIM 1.2), such as `"absorbed dose"` for `Gy`: undefined for a unit that
   * names none, compatible with every kind of its dimension.
   */
  readonly kind: string | undefined
}

/**
 * A unit's exponent: a safe integer, the power of ten of the unit. A `number`
 * known only at runtime becomes one through `toExponent`, so a unit of any other
 * exponent cannot be built.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Exponent = Brand.Branded<number, "effect/Quantity/Exponent">

/**
 * Checks a number known only at runtime as an exponent: `"out-of-domain"` unless
 * it is an integer, and `"out-of-range"` for an integer past the safe integers,
 * which a number cannot hold exactly.
 *
 * **Example** (An exponent read from configuration)
 *
 * ```ts import.meta.vitest
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const exponent: number = JSON.parse("3")
 *
 * const checked = QuantityUnit.toExponent(exponent)
 * Quantity.isDefined(checked) && QuantityUnit.format(QuantityUnit.make(Dimension.make("EUR"), checked)) // => "EUR×10^3"
 * QuantityUnit.toExponent(0.5) // => "out-of-domain"
 * QuantityUnit.toExponent(2 ** 53) // => "out-of-range"
 * ```
 *
 * @see {@link makeUnit} for making a unit of it
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const toExponent = (n: number): Outcome<Exponent, "out-of-domain" | "out-of-range"> =>
  Number.isSafeInteger(n) ? (n + 0) as Exponent : Number.isInteger(n) ? "out-of-range" : "out-of-domain"

// An exponent argument: a checked Exponent, or an integer literal
type ExponentArgument<S> = S extends Brand.Brand<"effect/Quantity/Exponent"> ? unknown
  : IntegerLiteral<S, "check it with toExponent", "exponents are integers">

/**
 * Represents an exact decimal amount in a unit.
 *
 * **Details**
 *
 * Equality and hashing compare the denoted value, so `1 k€` and `1000 €` are
 * `Equal`. Use `amount` and `unit` to inspect how a quantity is written. The
 * type parameter is the dimension's exponents.
 *
 * **Gotchas**
 *
 * The amount is stored as integer digits and a power of ten, kept as a plain
 * number while it is a safe integer, so arithmetic allocates only its result.
 * `amount` builds a `BigDecimal` on each access: read it at the boundaries,
 * not in hot loops.
 *
 * @see {@link make} for creating quantities
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export interface Quantity<out D extends Exponents = Exponents> extends Pipeable, Equal.Equal, Inspectable {
  readonly [TypeId]: { readonly _D: Types.Covariant<D> }
  readonly amount: BigDecimal.BigDecimal
  readonly unit: Unit<D>
}

/**
 * A quantity known to be a multiple of the step named `N`, a whole number
 * of it, whatever its unit (quantity-spec D85): what a rounding to the step
 * gives, checked by `isMultipleOf` for a value from outside, and kept by the
 * operations that keep multiples of one step (sum, subtract, negate, abs,
 * min, max, clamp between multiples, integer times, convert).
 *
 * **Details**
 *
 * A mark in the type only: at runtime it is the quantity itself, equal to
 * the same value never rounded, and it is accepted wherever a quantity is.
 * The mark says what the value is, not how it was made: an amount read from
 * text and checked is one as much as an amount rounded. `N` is the step's
 * name, as a brand's: a multiple of the step `"Dime"` (0.10) is not a
 * multiple of `"Nickel"` (0.05) for the compiler, as no arithmetic is done on
 * names; check it again. A union of names is a multiple of each.
 *
 * **Gotchas**
 *
 * A multiple of a step is a fact about a value, not about its context: cash
 * rounding applies, by law, to a total paid in cash, and an invoice keeps
 * the exact total and the rounding as a line of its own (EN 16931). Keep
 * those in your own record; mark its payable amount with this type.
 *
 * @see {@link step} for naming a step
 * @see {@link isMultipleOf} for checking a value
 * @stability unstable
 * @category models
 * @since 0.4.2
 */
export interface MultipleOf<out D extends Exponents, N extends string> extends Quantity<D> {
  readonly [MultipleOfTypeId]: { readonly [K in N]: true }
}

/**
 * A step: a positive quantity, named, that roundings take as their quantum
 * to give multiples of it, `MultipleOf<D, N>`, with no reason for the
 * quantum (it is positive). A step is a multiple of itself.
 *
 * @see {@link step} for making one
 * @stability unstable
 * @category models
 * @since 0.4.2
 */
export interface Step<out D extends Exponents, N extends string> extends MultipleOf<D, N> {
  readonly [StepTypeId]: true
}

// The names of the steps a quantity's type says it is a multiple of
type StepsOf<S> = S extends { readonly [MultipleOfTypeId]: infer K } ? Extract<keyof K, string> : never

// The dimension of a quantity's type
type DimensionOf<S> = S extends Quantity<infer D> ? D : never

// What an operation keeping multiples of one step gives from two operands: a multiple of the steps both are multiples of
type KeptBoth<S, T> = Multiple<DimensionOf<S>, Extract<StepsOf<S>, StepsOf<T>>>

// A quantity of dimension `D`, a multiple of the steps `N` when there are any (a name known only as `string` is none)
type Multiple<D extends Exponents, N extends string> = [N] extends [never] ? Quantity<D>
  : string extends N ? Quantity<D>
  : MultipleOf<D, N>

// What an operation keeping multiples of one step gives from `S`: a multiple of the steps it is a multiple of
type Kept<S> = Multiple<DimensionOf<S>, StepsOf<S>>

// A step's name, a literal: a name known only as `string` would make every step one
type StepName<N extends string> = string extends N ? { readonly "a step is named by a string literal": N } : unknown

/**
 * Error raised for invalid units, vocabularies, or text, and for quantities
 * of different dimensions combined at runtime.
 *
 * @see {@link isQuantityError} for narrowing unknown values
 * @stability unstable
 * @category errors
 * @since 0.1.0
 */
export class QuantityError extends Data.TaggedError("QuantityError")<{
  readonly message: string
  readonly input?: string
  readonly reason?: ReadingReason | WritingReason
}> {
  readonly [QuantityErrorTypeId]: typeof QuantityErrorTypeId = QuantityErrorTypeId
}

/**
 * Why a text is not read (quantity-spec TR25): the first reading option, in
 * the order of `ReadOptions`, that would read it, or a reason in the text
 * itself.
 *
 * **Details**
 *
 * A reading option names the form the text uses and the codec does not read
 * (`"compound"` for `1 h 30 min`, `"attachedUnit"` for `5m` under a strict
 * reading). Otherwise: `"range"` (too long, or an exponent past the bound),
 * `"digits"` (digits of another script than ASCII), `"unknownSymbol"`,
 * `"noAmount"` (a unit alone), `"syntax"`; and for a text the codec reads the
 * form of, `"ambiguous"` (`5 1/m` where spaces group digits),
 * `"zeroDenominator"`, `"improperFraction"` (`1 5/3 h`), `"compoundOrder"`
 * (`1 h 70 min`), `"excessDecimals"`.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type ReadingReason =
  | "scientific"
  | "timesTen"
  | "plus"
  | "unicodeMinus"
  | "bareFraction"
  | "trailingPoint"
  | "leadingZeros"
  | "extraSpace"
  | "attachedUnit"
  | "lookalikes"
  | "ungrouped"
  | "unitless"
  | "unitBefore"
  | "parentheses"
  | "anyCase"
  | "compound"
  | "fractions"
  | "spaceProduct"
  | "range"
  | "digits"
  | "unknownSymbol"
  | "noAmount"
  | "syntax"
  | "ambiguous"
  | "zeroDenominator"
  | "improperFraction"
  | "compoundOrder"
  | "excessDecimals"

/**
 * Why a quantity is not written by a codec (quantity-spec TW20, TW25):
 * `"inexact"` when its precision's mode is `"unnecessary"` and the amount is
 * not one of its decimals in the unit written; `"out-of-range"`
 * when the text would be longer than the codec reads, or holds an exponent
 * past what it reads; `"unreadable"` when the only text it could write is
 * one its reader would not read back to the value: a unit ending in a digit
 * before the amount with no space, or an amount alone where it reads none.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type WritingReason = "inexact" | "out-of-range" | "unreadable"

/**
 * Checks whether a value is a `QuantityError`.
 *
 * @stability unstable
 * @category guards
 * @since 0.1.0
 */
export const isQuantityError = (u: unknown): u is QuantityError => hasProperty(u, QuantityErrorTypeId)

const invalid = (message: string, reason?: ReadingReason | WritingReason): never => {
  throw new QuantityError(reason === undefined ? { message } : { message, reason })
}

const attempt = <A>(evaluate: () => A): Result.Result<A, QuantityError> =>
  Result.try({
    try: evaluate,
    // The builders throw QuantityError for what they refuse (their dimension names are checked before a dimension is
    // made, and their dimension arithmetic goes through withinDimension); anything else is the host's own error, which
    // propagates (a definition whose property getter throws)
    catch: (error) => {
      if (isQuantityError(error)) return error
      throw error
    }
  })

// The largest exponent of an amount, and the largest scale of a unit: two of them added stay a safe integer
const maximumExponent = 2 ** 50

const checkScale = (scale: number): number =>
  Number.isSafeInteger(scale) && Math.abs(scale) <= maximumExponent
    ? scale
    : invalid(`scale must be an integer within ±${maximumExponent}, received ${scale}`, "out-of-range")

const variance = { _D: identity }

// ---------------------------------------------------------------------------
// Units
// ---------------------------------------------------------------------------

// Units are interned per dimension (on the dimension's units slot), so equal
// units are usually one object, carrying their hash and caches of their
// inverse and products. Caches are bounded; past them, units are built
// uninterned, which stays correct since equality falls back to the fields.
const unitLimit = 64

const productLimit = 64

// oxlint-disable-next-line typescript/no-unsafe-declaration-merging
interface UnitImpl extends Omit<Unit<any>, "pipe"> {}

// oxlint-disable-next-line typescript/no-unsafe-declaration-merging
class UnitImpl extends internal.Value {
  readonly dimension: Dimension.Dimension
  readonly exponent: Exponent
  readonly numerator: bigint
  readonly denominator: bigint
  // A power of ten (numerator and denominator 1): the units every fast path takes
  readonly decimal: boolean
  inverse: UnitImpl | undefined = undefined
  products: Map<UnitImpl, UnitImpl> | undefined = undefined
  // Its powers, each made once (raiseUnit)
  powers: Map<number, UnitImpl> | undefined = undefined
  // Its conversions to other units of its dimension, each reduced once (conversionOf)
  conversions: Map<UnitImpl, Conversion> | undefined = undefined
  // 1-slot monomorphic caches for hot multiplyUnit, divideUnit, and conversionOf loops
  lastMulOther: UnitImpl | undefined = undefined
  lastMulResult: UnitImpl | undefined = undefined
  lastDivOther: UnitImpl | undefined = undefined
  lastDivResult: UnitImpl | undefined = undefined
  lastConvTo: UnitImpl | undefined = undefined
  lastConv: Conversion | undefined = undefined
  // Factored units `this / d` for small safe-integer denominators `d` (quotientIn fast path)
  smallDenomsArr: Array<UnitImpl | undefined> | undefined = undefined
  smallDenoms: Map<number, UnitImpl> | undefined = undefined
  // Its text, written once: units are interned
  text: string | undefined = undefined
  // The kind it names, if any (withKind); its twin naming none, the unit arithmetic reads; its twins naming a kind
  kind: string | undefined = undefined
  plain: UnitImpl
  kinds: Map<string, UnitImpl> | undefined = undefined
  constructor(dimension: Dimension.Dimension, exponent: number, numerator: bigint, denominator: bigint) {
    super()
    this.dimension = dimension
    this.exponent = exponent as Exponent
    this.numerator = numerator
    this.denominator = denominator
    this.decimal = numerator === bigOne && denominator === bigOne
    this.plain = this
  }
  declare readonly [UnitTypeId]: { readonly _D: Types.Covariant<any> };
  [Equal.symbol](that: unknown): boolean {
    return isUnit(that) && UnitEquivalence(this, that)
  }
  // Hashed when first asked, most units made by arithmetic never being so; `Hash.hash` keeps it
  [Hash.symbol](): number {
    const h = Hash.combine(Hash.hash(this.dimension), Hash.number(this.exponent))
    const f = this.decimal ? h : Hash.combine(h, Hash.string(`${this.numerator}/${this.denominator}`))
    return this.kind === undefined ? f : Hash.combine(f, Hash.string(this.kind))
  }
  override toString() {
    return `Unit(${formatUnit(this)})`
  }
  toJSON() {
    return { _id: "Unit", value: formatUnit(this) }
  }
}
// The brand, as data on the prototype: the guards test its presence, nothing reads it
Object.defineProperty(UnitImpl.prototype, UnitTypeId, { value: variance })

const bigZero = BigInt(0)
const bigOne = BigInt(1)
const bigTwo = BigInt(2)
const bigFive = BigInt(5)

// 10^k for k >= 0: the first powers from a table, the others as 5^k shifted by k bits, a third cheaper than 10^k
// itself where k is large (V8 computes a power by repeated squaring either way)
const tenTo = (k: number): bigint => {
  if (k < tens.length) return tens[k]
  const K = BigInt(k)
  return (bigFive ** K) << K
}
const tens: ReadonlyArray<bigint> = Array.from({ length: 64 }, (_, k) => BigInt(10) ** BigInt(k))

// `b` is positive at every call: a denominator or a factor's part. Lehmer's gcd (Knuth, TAOCP 4.5.2, Algorithm L)
// while the operands are long: Euclid on their leading 48 bits, in doubles, as long as those quotients are the
// operands' own, then the cofactors applied to the operands at once; one remainder of long integers per many
const gcd = (a: bigint, b: bigint): bigint => {
  if (a < bigZero) a = -a
  if (a < b) {
    const t = a
    a = b
    b = t
  }
  while (b >= lehmerFrom) {
    const k = BigInt(bitLength(a) - lehmerBits)
    let x = Number(a >> k)
    let y = Number(b >> k)
    let p = 1
    let q = 0
    let r = 0
    let s = 1
    // x and y below 2^48, the cofactors at most 2^48: every sum and product here is exact in a double
    while (y + r !== 0 && y + s !== 0) {
      const quotient = Math.floor((x + p) / (y + r))
      if (quotient !== Math.floor((x + q) / (y + s))) break
      let t = p - quotient * r
      p = r
      r = t
      t = q - quotient * s
      q = s
      s = t
      t = x - quotient * y
      x = y
      y = t
    }
    if (q === 0) {
      // No quotient agreed: one step of Euclid on the operands
      const t = a % b
      a = b
      b = t
    } else {
      const t = BigInt(p) * a + BigInt(q) * b
      b = BigInt(r) * a + BigInt(s) * b
      a = t
    }
  }
  while (b !== bigZero) {
    const t = a % b
    a = b
    b = t
  }
  return a
}

const lehmerBits = 48
// Below 2^96 a remainder costs little: Euclid alone
const lehmerFrom = BigInt(1) << BigInt(2 * lehmerBits)

// A unit of a dimension and a factor `numerator / denominator × 10^exponent`, positive: reduced, with the powers
// of ten of both moved into the scale, so equal factors are equal fields
// A power of ten of the base unit: the units every fast path makes, interned by scale
const uncheckedUnit = <D extends Exponents>(dimension: Dimension.Dimension<D>, scale: number): Unit<D> => {
  const slot = dimension as unknown as { [internal.unitsSlot]: Map<number | string, UnitImpl> | undefined }
  let units = slot[internal.unitsSlot]
  const cached = units?.get(scale)
  if (cached !== undefined) return cached as any
  checkScale(scale)
  const self = new UnitImpl(dimension, scale, bigOne, bigOne)
  if (units === undefined) units = slot[internal.unitsSlot] = new Map()
  internal.remember(units, unitLimit, scale, self)
  return self as any
}

// The most bits a unit's factor has, numerator and denominator together (about 20,000 digits): a unit is a
// physical scale, and a larger factor (`eV^999·eV^999·…`) would cost seconds to compute before any check
const maximumFactorBits = 65_536

// For n > 0: every call passes a factor's numerator or denominator, a power of two of one, or a gcd's operand. Up to
// three bits over: the leading bits `gcd` takes are then at most 48
const bitLength = (n: bigint): number => n.toString(16).length * 4

// A lower bound on `floor(log2 n)` for `n >= 1`: `bitLength` counts whole hexadecimal digits, up to three bits over
const leastLog2 = (n: bigint): number => n > bigOne ? Math.max(1, bitLength(n) - 4) : 0

const checkFactorBits = (bits: number): void => {
  if (bits > maximumFactorBits) {
    throw new QuantityError({ message: `a unit's factor past ${maximumFactorBits} bits`, reason: "out-of-range" })
  }
}

// Zero bits a power of two's hexadecimal leaves unused in its top digit
const lowZeroBits = (power: bigint): number => {
  const top = power.toString(16).charCodeAt(0)
  return top === 49 ? 3 : top === 50 ? 2 : top === 52 ? 1 : 0
}

// The fives of n divided out, by squares of five first; the quotient left in `removedFives`
let removedFives = bigOne
const removeFives = (n: bigint): number => {
  let count = 0
  const powers: Array<bigint> = [BigInt(5)]
  while (n % powers[powers.length - 1] === bigZero) {
    n /= powers[powers.length - 1]
    count += 2 ** (powers.length - 1)
    powers.push(powers[powers.length - 1] * powers[powers.length - 1])
  }
  for (let i = powers.length - 1; i >= 0; i--) {
    if (n % powers[i] === bigZero) {
      n /= powers[i]
      count += 2 ** i
    }
  }
  removedFives = n
  return count
}

const factoredUnit = <D extends Exponents>(
  dimension: Dimension.Dimension<D>,
  scale: number,
  numerator: bigint,
  denominator: bigint
): Unit<D> => {
  if (numerator <= maxSafe && denominator <= maxSafe) {
    const unit = smallFactoredUnit(dimension, scale, Number(numerator), Number(denominator))
    if (unit !== undefined) return unit
  }
  checkFactorBits(bitLength(numerator) + bitLength(denominator))
  {
    // One form per factor: reduced, the denominator coprime to 10 (its twos and fives moved to the numerator
    // and the scale), the numerator without trailing zeros
    const g = gcd(numerator, denominator)
    numerator /= g
    denominator /= g
    // Counted, not divided out one at a time: a factor may have thousands of them
    const twos = bitLength(denominator & -denominator) - 1 - lowZeroBits(denominator & -denominator)
    denominator >>= BigInt(twos)
    const fives = removeFives(denominator)
    denominator = removedFives
    const k = Math.max(twos, fives)
    if (k > 0) {
      numerator *= BigInt(2) ** BigInt(k - twos) * BigInt(5) ** BigInt(k - fives)
      scale -= k
    }
    const text = numerator.toString()
    let zeros = 0
    while (zeros < text.length - 1 && text.charCodeAt(text.length - 1 - zeros) === 48) zeros++
    if (zeros > 0) {
      numerator /= tenTo(zeros)
      scale += zeros
    }
  }
  if (numerator === bigOne && denominator === bigOne) return uncheckedUnit(dimension, scale)
  // Inverting a factor moves its powers of two and five into the scale: kept within the bound with room for them,
  // so every unit's inverse can be made
  if (Math.abs(scale) + bitLength(numerator) + bitLength(denominator) > maximumExponent) {
    invalid(
      `scale must be an integer within ±${maximumExponent} with room for its factor, received ${scale}`,
      "out-of-range"
    )
  }
  // A fraction is written whole, its power of ten multiplied in (`5/18`): its digits are bounded with the factor's
  if (denominator !== bigOne) checkFactorBits(bitLength(numerator) + bitLength(denominator) + Math.abs(scale) * 4)
  const key = `${scale}:${numerator}/${denominator}`
  const slot = dimension as unknown as { [internal.unitsSlot]: Map<number | string, UnitImpl> | undefined }
  let units = slot[internal.unitsSlot]
  const cached = units?.get(key)
  if (cached !== undefined) return cached as any
  const self = new UnitImpl(dimension, scale, numerator, denominator)
  if (units === undefined) units = slot[internal.unitsSlot] = new Map()
  internal.remember(units, unitLimit, key, self)
  return self as any
}

// `factoredUnit` for a factor of safe integers, in doubles: the same unit, the same checks, no long integer made
// unless the unit is new; undefined when its numerator would grow past the safe integers (the long path then)
const smallFactoredUnit = <D extends Exponents>(
  dimension: Dimension.Dimension<D>,
  scale: number,
  numerator: number,
  denominator: number
): Unit<D> | undefined => {
  let a = numerator
  let b = denominator
  while (b !== 0) {
    const t = a % b
    a = b
    b = t
  }
  numerator /= a
  denominator /= a
  let twos = 0
  while (denominator % 2 === 0) {
    denominator /= 2
    twos++
  }
  let fives = 0
  while (denominator % 5 === 0) {
    denominator /= 5
    fives++
  }
  const k = Math.max(twos, fives)
  if (k > 0) {
    // Exact whenever the product is a safe integer: a larger one is refused here
    numerator *= 2 ** (k - twos) * 5 ** (k - fives)
    if (!Number.isSafeInteger(numerator)) return undefined
    scale -= k
  }
  while (numerator % 10 === 0) {
    numerator /= 10
    scale++
  }
  if (numerator === 1 && denominator === 1) return uncheckedUnit(dimension, scale)
  // Near the long path's bounds on the scale, it decides: a safe integer's 56 bits at most keep a smaller scale from them
  if (Math.abs(scale) > maximumFactorBits / 4 - 128) return undefined
  const key = `${scale}:${numerator}/${denominator}`
  const slot = dimension as unknown as { [internal.unitsSlot]: Map<number | string, UnitImpl> | undefined }
  let units = slot[internal.unitsSlot]
  const cached = units?.get(key)
  if (cached !== undefined) return cached as any
  const self = new UnitImpl(dimension, scale, BigInt(numerator), BigInt(denominator))
  if (units === undefined) units = slot[internal.unitsSlot] = new Map()
  internal.remember(units, unitLimit, key, self)
  return self as any
}

/**
 * Checks whether a value is a `Unit`.
 *
 * @stability unstable
 * @category guards
 * @since 0.1.0
 */
export const isUnit = (u: unknown): u is Unit => hasProperty(u, UnitTypeId)

/**
 * Creates a unit from a dimension and a power of ten, `0` by default: an
 * integer literal, so that the unit is valid by construction.
 *
 * **Example** (Declaring scaled units)
 *
 * ```ts import.meta.vitest
 * import { Dimension, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const EUR = Dimension.make("EUR")
 * const kiloEuro = QuantityUnit.make(EUR, 3)
 * const percent = QuantityUnit.make(Dimension.dimensionless, -2)
 *
 * QuantityUnit.format(kiloEuro) // => "EUR×10^3"
 * QuantityUnit.format(percent) // => "1×10^-2"
 * ```
 *
 * @see {@link toExponent} for an exponent known only at runtime
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const makeUnit = <D extends Exponents, const S extends number = 0>(
  dimension: Dimension.Dimension<D>,
  exponent?: S & ExponentArgument<S>
): Unit<D> => uncheckedUnit(dimension, exponent === undefined ? 0 : checkScale(exponent))

/**
 * Defines a unit as a positive quantity of its dimension: a mile is
 * `1609.344 m`, an hour `3600 s`, a pound `0.45359237 kg`. `"out-of-domain"` when the
 * quantity is not positive.
 *
 * **Details**
 *
 * The unit's factor is exact: the quantity's value in the base unit. Units
 * defined this way compose like any other: a kilometre per hour is
 * `divideUnit(km, hour)`, whose factor is `5/18` of `m/s`. Conversions
 * between them are exact when the amount has a finite decimal in the target
 * unit, and `"non-terminating"` otherwise (see `convert`).
 *
 * **Example** (Miles and hours)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const m = QuantityUnit.make(Dimension.make("m"))
 * const mile = QuantityUnit.define(Quantity.make(BigDecimal.fromStringUnsafe("1609.344"), m))
 * if (!Quantity.isDefined(mile)) throw new Error(mile) // a positive amount defines a unit
 * const twoMiles = Quantity.make(BigDecimal.fromBigInt(2n), mile)
 *
 * const inMetres = Quantity.convert(twoMiles, m)
 * Quantity.isDefined(inMetres) && Quantity.format(inMetres) // => "3218.688 m"
 * QuantityUnit.format(mile) // => "m×1609.344"
 * ```
 *
 * @see {@link makeUnit} for a power of ten of the base unit
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const defineUnit = <D extends Exponents>(quantity: Quantity<D>): Outcome<Unit<D>, "out-of-domain"> => {
  const self = quantity as unknown as QuantityImpl
  if (signDigits(self.digits) <= 0) return "out-of-domain"
  const unit = self.unit as UnitImpl
  return factoredUnit(
    unit.dimension,
    self.exponent + unit.exponent,
    toBigInt(self.digits) * unit.numerator,
    unit.denominator
  ) as unknown as Unit<D>
}

/**
 * The dimensionless unit at scale `0`, the unit of plain numbers.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const one: Unit<{}> = uncheckedUnit(Dimension.dimensionless, 0)

/**
 * Multiplies two units: dimensions multiply and exponents add.
 *
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
const multiplyUnitImpl = (self: UnitImpl, that: UnitImpl): UnitImpl => {
  if (self.lastMulOther === that) return self.lastMulResult!
  let products = self.products
  const cached = products?.get(that)
  if (cached !== undefined) {
    self.lastMulOther = that
    self.lastMulResult = cached
    return cached
  }
  // Read before the dimension arithmetic: a value typed away fails here as the host's error, not as a reason
  const a = self.dimension
  const b = that.dimension
  const dimension = withinDimension(() => Dimension.multiply(a, b))
  const scale = checkScale(self.exponent + that.exponent)
  const product = (self.decimal && that.decimal
    ? uncheckedUnit(dimension, scale)
    : (checkFactorBits(
      bitLength(self.numerator) + bitLength(that.numerator) + bitLength(self.denominator) +
        bitLength(that.denominator) - 8
    ),
      factoredUnit(dimension, scale, self.numerator * that.numerator, self.denominator * that.denominator))) as UnitImpl
  if (products === undefined) products = self.products = new Map()
  internal.remember(products, productLimit, that, product)
  self.lastMulOther = that
  self.lastMulResult = product
  return product
}

export const multiplyUnit: {
  <B extends Exponents>(that: Unit<B>): <A extends Exponents>(self: Unit<A>) => Unit<Dimension.Multiply<A, B>>
  <A extends Exponents, B extends Exponents>(self: Unit<A>, that: Unit<B>): Unit<Dimension.Multiply<A, B>>
} = dual(2, multiplyUnitImpl)

/**
 * Raises a unit to an integer power: the dimension's exponents and the unit's exponent
 * are multiplied.
 *
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const powUnit: {
  <const N extends number>(
    n: N & IntegerLiteral<N, "units are raised to literal powers", "units are raised to integer powers">
  ): <A extends Exponents>(self: Unit<A>) => Unit<Dimension.Pow<A, N>>
  <A extends Exponents, const N extends number>(
    self: Unit<A>,
    n: N & IntegerLiteral<N, "units are raised to literal powers", "units are raised to integer powers">
  ): Unit<Dimension.Pow<A, N>>
} = dual(2, (self: Unit, n: number): Unit => {
  if (!Number.isSafeInteger(n)) throw new QuantityError({ message: `a unit is raised to an integer power, not ${n}` })
  return raiseUnit(self, n)
})

// A unit raised to an exponent read at runtime, already checked: made once for each unit and exponent
const raiseUnit = (self: Unit, n: number): Unit => {
  const impl = self as UnitImpl
  const cached = impl.powers?.get(n)
  if (cached !== undefined) return cached
  const raised = raisedUnit(impl, n) as UnitImpl
  const powers = impl.powers ??= new Map()
  internal.remember(powers, unitLimit, n, raised)
  return raised
}

// `|| 0` turns -0 into 0
const raisedUnit = (self: Unit, n: number): Unit => {
  const impl = self as UnitImpl
  const k = BigInt(Math.abs(n))
  const [numerator, denominator] = n < 0 ? [impl.denominator, impl.numerator] : [impl.numerator, impl.denominator]
  const base = self.dimension
  const dimension = withinDimension(() => powDimension(base, n))
  const scale = checkScale(n * self.exponent) || 0
  if (impl.decimal) return uncheckedUnit(dimension, scale)
  // Bounded before the power is computed, by a lower bound on its bits: an integer of two or more at least doubles
  // with each power
  checkFactorBits((leastLog2(numerator) + leastLog2(denominator)) * Math.abs(n))
  return factoredUnit(dimension, scale, numerator ** k, denominator ** k)
}

// A dimension worked out for a unit: a dimension's exponent past the safe integers is the unit's error
const withinDimension = <A>(f: () => A): A => {
  try {
    return f()
  } catch (e) {
    // Dimension arithmetic on dimensions throws only DimensionError (an exponent past the safe integers): past the
    // range. Its callers read the dimensions before, so a value typed away fails there with the host's error
    throw new QuantityError({ message: (e as Dimension.DimensionError).message, reason: "out-of-range" })
  }
}

// Dimension constructors on names and exponents this module has already checked, or read inside a Result
const dimensionNamed = Dimension.make as (name: string) => Dimension.Dimension
const powDimension = Dimension.pow as (self: Dimension.Dimension, n: number) => Dimension.Dimension

/**
 * Inverts a unit: the dimension is inverted and the exponent negated.
 *
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const invertUnit = <A extends Exponents>(self: Unit<A>): Unit<Dimension.Invert<A>> => {
  const impl = self as unknown as UnitImpl
  if (impl.inverse === undefined) {
    const dimension = Dimension.invert(impl.dimension)
    const inverse = (impl.decimal
      ? uncheckedUnit(dimension, -impl.exponent || 0)
      : factoredUnit(dimension, -impl.exponent || 0, impl.denominator, impl.numerator)) as UnitImpl
    impl.inverse = inverse
    inverse.inverse = impl
  }
  return impl.inverse as any
}

/**
 * Divides one unit by another.
 *
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
const divideUnitImpl = (self: UnitImpl, that: UnitImpl): UnitImpl =>
  multiplyUnitImpl(self, invertUnit(that) as unknown as UnitImpl)

export const divideUnit: {
  <B extends Exponents>(that: Unit<B>): <A extends Exponents>(self: Unit<A>) => Unit<Dimension.Divide<A, B>>
  <A extends Exponents, B extends Exponents>(self: Unit<A>, that: Unit<B>): Unit<Dimension.Divide<A, B>>
} = dual(2, divideUnitImpl)

/**
 * Provides structural equivalence for units: equal dimensions and exponents.
 *
 * @stability unstable
 * @category instances
 * @since 0.1.0
 */
export const UnitEquivalence: Equ.Equivalence<Unit> = Equ.make((self, that) =>
  self.exponent === that.exponent && self.numerator === that.numerator && self.denominator === that.denominator &&
  self.kind === that.kind &&
  (self.dimension === that.dimension || Dimension.Equivalence(self.dimension, that.dimension))
)

/**
 * The unit naming a kind of quantity (VIM 1.2), or none with `undefined`: the
 * same dimension and factor.
 *
 * **Details**
 *
 * A quantity's kind is its unit's. Quantities of two kinds are not added,
 * subtracted or compared, whatever their dimension (`Gy` and `Sv`, `N·m` and
 * `J`); a unit naming no kind takes the other's. A product, quotient or power
 * of units names no kind.
 *
 * **Example** (Entropy and heat capacity, both in J/K)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Quantity, QuantitySI, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const jk = QuantityUnit.divide(QuantitySI.units.J, QuantitySI.units.K)
 * const entropy = Quantity.make(BigDecimal.fromBigInt(1n), QuantityUnit.withKind(jk, "entropy"))
 * const heat = Quantity.make(BigDecimal.fromBigInt(1n), QuantityUnit.withKind(jk, "heat capacity"))
 *
 * Quantity.sum(entropy, Quantity.make(BigDecimal.fromBigInt(1n), jk)).unit.kind // => "entropy"
 * // Quantity.sum(entropy, heat) throws QuantityError: kind mismatch
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.7.0
 */
export const withKind: {
  (kind: string | undefined): <D extends Exponents>(self: Unit<D>) => Unit<D>
  <D extends Exponents>(self: Unit<D>, kind: string | undefined): Unit<D>
} = dual(2, (unit: Unit, kind: string | undefined): Unit => {
  const self = unit as UnitImpl
  if (self.kind === kind) return self
  const plain = self.plain
  if (kind === undefined) return plain
  const cached = plain.kinds?.get(kind)
  if (cached !== undefined) return cached
  const kinded = new UnitImpl(plain.dimension, plain.exponent, plain.numerator, plain.denominator)
  kinded.kind = kind
  kinded.plain = plain
  internal.remember(plain.kinds ??= new Map(), unitLimit, kind, kinded)
  return kinded
})

/**
 * Formats a unit as its dimension's normal form followed by `×10^scale` when
 * the scale is not `0`.
 *
 * **Details**
 *
 * The result is for display; `encode` writes text that `decode` reads
 * back through a vocabulary.
 *
 * @stability unstable
 * @category converting
 * @since 0.1.0
 */
export const formatUnit = (self: Unit): string => {
  const impl = self as UnitImpl
  if (impl.text !== undefined) return impl.text
  const dimension = Dimension.format(self.dimension)
  if (impl.decimal) return impl.text = self.exponent === 0 ? dimension : `${dimension}×10^${self.exponent}`
  // A factor that is a decimal is written as one: `m×1609.344`; else as a reduced fraction: `m·s^-1×5/18`
  if (impl.denominator === bigOne) {
    return impl.text = `${dimension}×${canonicalNumber(impl.numerator, bigOne, self.exponent)}`
  }
  let p = impl.numerator
  let q = impl.denominator
  if (self.exponent >= 0) p *= tenTo(self.exponent)
  else q *= tenTo(-self.exponent)
  const g = gcd(p, q)
  return impl.text = `${dimension}×${p / g}/${q / g}`
}

// ---------------------------------------------------------------------------
// Digit arithmetic, on numbers while exact, then bigints
// ---------------------------------------------------------------------------

// A quantity is `digits × 10^exponent` in its unit. The digits are a JS number
// while they are a safe integer, else a bigint, so the usual arithmetic is on
// small integers that V8 keeps unboxed: no allocation besides the result.
type Digits = number | bigint

const maxSafe = BigInt(Number.MAX_SAFE_INTEGER)

const minSafe = -maxSafe

const powersOfTen: ReadonlyArray<number> = Array.from({ length: 16 }, (_, i) => 10 ** i)

const demote = (d: bigint): Digits => d <= maxSafe && d >= minSafe ? Number(d) : d

const toBigInt = (d: Digits): bigint => typeof d === "bigint" ? d : BigInt(d)

// `d × 10^k` for `k >= 0`
// The most zeros an exact sum aligns its amounts with: past it, the exact result would have millions of digits
const maximumShift = 1_000_000

const shift = (d: Digits, k: number): Digits => {
  if (k === 0) return d
  // Zero aligned is zero, at any distance: no power of ten is built for it
  if (signDigits(d) === 0) return 0
  if (k > maximumShift) {
    throw new QuantityError({
      message: `an exact result past ${maximumShift} digits, from amounts that far apart`,
      reason: "out-of-range"
    })
  }
  if (typeof d === "number" && k < 16) {
    const r = d * powersOfTen[k]
    if (Number.isSafeInteger(r)) return r
  }
  return demote(toBigInt(d) * tenTo(k))
}

const addDigits = (x: Digits, y: Digits): Digits => {
  if (typeof x === "number" && typeof y === "number") {
    const r = x + y
    if (Number.isSafeInteger(r)) return r
  }
  return demote(toBigInt(x) + toBigInt(y))
}

const multiplyDigits = (x: Digits, y: Digits): Digits => {
  if (typeof x === "number" && typeof y === "number") {
    const r = x * y
    // `r === 0` also turns -0 into 0
    if (Number.isSafeInteger(r)) return r === 0 ? 0 : r
  }
  return demote(toBigInt(x) * toBigInt(y))
}

const negateDigits = (d: Digits): Digits => typeof d === "number" ? (d === 0 ? 0 : -d) : demote(-d)

// Number and bigint compare exactly with the relational operators
const compareDigits = (x: Digits, y: Digits): -1 | 0 | 1 => x < y ? -1 : x > y ? 1 : 0

const signDigits = (d: Digits): -1 | 0 | 1 => d > 0 ? 1 : d < 0 ? -1 : 0

const absDigits = (d: Digits): Digits => d < 0 ? negateDigits(d) : d

const isOdd = (d: Digits): boolean => typeof d === "number" ? d % 2 !== 0 : d % BigInt(2) !== BigInt(0)

// Whether a truncated quotient moves one step away from zero under `mode`, given the
// direction of the exact quotient and how its remainder compares with one half
const isRoundingMode = (mode: unknown): mode is RoundingMode => roundingModes.includes(mode as any)

// Refuses an unknown mode, even where the result happens to be exact
const checkMode = (mode: RoundingMode): void => {
  if (!isRoundingMode(mode)) invalid(invalidMode(mode))
}

// Set when `"unnecessary"` meets a value that is not a multiple: a rounding operation clears it, rounds, and is
// `"inexact"` when it is set. Reached only with a nonzero remainder, so other modes never touch it
let inexact = false

const roundsAway = (mode: RoundingMode, direction: -1 | 1, half: -1 | 0 | 1, q: Digits): boolean => {
  switch (mode) {
    case "unnecessary":
      inexact = true
      return false
    case "to-zero":
      return false
    case "from-zero":
      return true
    case "ceil":
      return direction > 0
    case "floor":
      return direction < 0
  }
  if (half !== 0) return half > 0
  switch (mode) {
    case "half-ceil":
      return direction > 0
    case "half-floor":
      return direction < 0
    case "half-to-zero":
      return false
    case "half-from-zero":
      return true
    case "half-even":
      return isOdd(q)
    case "half-odd":
      return !isOdd(q)
  }
}

// The integer quotient `x / y` rounded by `mode`; `y` is not zero
const divideDigits = (x: Digits, y: Digits, mode: RoundingMode): Digits => {
  let q: Digits
  let r: Digits
  let half: -1 | 0 | 1
  if (typeof x === "number" && typeof y === "number") {
    // `%` is exact on doubles, so the division of `x - r` by `y` is exact too
    r = x % y
    if (r === 0) return x / y + 0
    q = (x - r) / y + 0
    const twice = Math.abs(r) * 2
    const size = Math.abs(y)
    half = twice > size ? 1 : twice < size ? -1 : 0
  } else {
    const xb = toBigInt(x)
    const yb = toBigInt(y)
    const rb = xb % yb
    if (rb === BigInt(0)) return demote(xb / yb)
    q = demote(xb / yb)
    r = rb
    const twice = (rb < BigInt(0) ? -rb : rb) * BigInt(2)
    const size = yb < BigInt(0) ? -yb : yb
    half = twice > size ? 1 : twice < size ? -1 : 0
  }
  const direction = signDigits(r) === signDigits(y) ? 1 : -1
  return roundsAway(mode, direction, half, q) ? addDigits(q, direction) : q
}

// Divides `x × 10^k` by `y`, rounded by `mode`; `y` is not zero
const divideShifted = (x: Digits, k: number, y: Digits, mode: RoundingMode): Digits =>
  // Zero divided is zero, at any distance: no power of ten is built for the divisor
  signDigits(x) === 0 ? 0 : k >= 0 ? divideDigits(shift(x, k), y, mode) : divideDigits(x, shift(y, -k), mode)

// Of two amounts, one at least a long integer (divideExactly reduces plain numbers in doubles)
const gcdDigits = (x: Digits, y: Digits): Digits => demote(gcd(toBigInt(absDigits(x)), toBigInt(absDigits(y))))

let quotientDigits: Digits = 0

// Precomputed small powers of 2 and 5 for divideExactly (avoids Math.pow in hot loops)
const powersOfTwo = [
  1,
  2,
  4,
  8,
  16,
  32,
  64,
  128,
  256,
  512,
  1024,
  2048,
  4096,
  8192,
  16384,
  32768,
  65536,
  131072,
  262144,
  524288,
  1048576,
  2097152,
  4194304,
  8388608,
  16777216,
  33554432
]
const powersOfFive = [
  1,
  5,
  25,
  125,
  625,
  3125,
  15625,
  78125,
  390625,
  1953125,
  9765625,
  48828125,
  244140625,
  1220703125,
  6103515625,
  30517578125,
  152587890625,
  762939453125,
  3814697265625,
  19073486328125,
  95367431640625,
  476837158203125,
  2384185791015625
]

// Stashed reduced (num, den) from divideExactly when a safe-integer quotient does not terminate,
// so quotientIn skips a redundant Euclidean GCD.
let nonTermNum = 0
let nonTermDen = 0

// The quotient `x / y × 10^exponent` in `unit` when it has no finite decimal: the reduced numerator as the amount, the
// denominator in the unit's factor. Exact, and a value for every pair of amounts: equal values, equal quotients
const quotientIn = (
  unit: Unit,
  x: Digits,
  y: Digits,
  exponent: number,
  hasReduced = false
): Outcome<Quantity, "out-of-range"> => {
  const u = unit as UnitImpl
  if (typeof x === "number" && typeof y === "number") {
    let n: number
    let dNum: number
    if (hasReduced) {
      n = nonTermNum
      dNum = nonTermDen
    } else {
      let a = x < 0 ? -x : x
      let b = y < 0 ? -y : y
      while (b !== 0) {
        const t = a % b
        a = b
        b = t
      }
      n = (y < 0 ? -x : x) / a
      dNum = (y < 0 ? -y : y) / a
    }
    if (u.decimal) {
      if (dNum < 64) {
        let arr = u.smallDenomsArr
        let cached = arr !== undefined ? arr[dNum] : undefined
        if (cached === undefined) {
          try {
            cached = factoredUnit(u.dimension, u.exponent, bigOne, BigInt(dNum)) as UnitImpl
          } catch {
            return "out-of-range"
          }
          if (arr === undefined) arr = u.smallDenomsArr = new Array(64)
          arr[dNum] = cached
        }
        return unchecked(cached, n, exponent)
      }
      let cached = u.smallDenoms?.get(dNum)
      if (cached === undefined) {
        try {
          cached = factoredUnit(u.dimension, u.exponent, bigOne, BigInt(dNum)) as UnitImpl
        } catch {
          return "out-of-range"
        }
        const map = u.smallDenoms ??= new Map()
        internal.remember(map, unitLimit, dNum, cached)
      }
      return unchecked(cached, n, exponent)
    }
    let factored: Unit
    try {
      factored = factoredUnit(u.dimension, u.exponent, u.numerator, u.denominator * BigInt(dNum))
    } catch {
      return "out-of-range"
    }
    return unchecked(factored, n, exponent)
  }
  let p = toBigInt(x)
  let q = toBigInt(y)
  if (q < bigZero) {
    p = -p
    q = -q
  }
  const g = gcd(p, q)
  const n = demote(p / g)
  const d = q / g
  let factored: Unit
  try {
    factored = factoredUnit(u.dimension, u.exponent, u.numerator, u.denominator * d)
  } catch {
    // A factor past the bound: factoredUnit throws nothing else
    return "out-of-range"
  }
  return unchecked(factored, n, exponent)
}

// The exact decimal quotient `x / y`, as `quotientDigits × 10^-k` with `k` returned,
// or `undefined` when it does not terminate; `y` is not zero (every caller refuses a zero divisor first)
const divideExactly = (x: Digits, y: Digits): number | undefined => {
  if (typeof x === "number" && typeof y === "number") {
    // Safe integers: strip 2s and 5s from |y| first so power-of-2/5 divisors skip GCD completely
    const ay = y < 0 ? -y : y
    let d = ay
    let twos = 0
    let fives = 0
    while (d % 2 === 0) {
      d /= 2
      twos++
    }
    while (d % 5 === 0) {
      d /= 5
      fives++
    }
    let n: number
    if (d === 1) {
      n = y < 0 ? -x : x
    } else {
      let g = x < 0 ? -x : x
      let b = d
      while (b !== 0) {
        const t = g % b
        g = b
        b = t
      }
      if (d !== g) {
        // Non-terminating: also reduce any shared 2s and 5s for quotientIn
        let a2 = x < 0 ? -x : x
        let b2 = ay
        if (g > 1) {
          a2 /= g
          b2 /= g
        }
        while (a2 % 2 === 0 && b2 % 2 === 0) {
          a2 /= 2
          b2 /= 2
        }
        while (a2 % 5 === 0 && b2 % 5 === 0) {
          a2 /= 5
          b2 /= 5
        }
        nonTermNum = (x < 0) !== (y < 0) ? -a2 : a2
        nonTermDen = b2
        return undefined
      }
      n = (y < 0 ? -x : x) / g
    }
    const k = twos >= fives ? twos : fives
    const diff2 = k - twos
    const diff5 = k - fives
    const factor = (diff2 < powersOfTwo.length ? powersOfTwo[diff2] : 2 ** diff2) *
      (diff5 < powersOfFive.length ? powersOfFive[diff5] : 5 ** diff5)
    const m = n * factor
    quotientDigits = m <= 9007199254740991 && m >= -9007199254740991
      ? m + 0
      : demote(BigInt(n) * BigInt(2) ** BigInt(diff2) * BigInt(5) ** BigInt(diff5))
    return k
  }
  const g = gcdDigits(x, y)
  let d = divideDigits(y, g, "to-zero")
  // A reduced fraction terminates when its denominator is 2^a × 5^b
  let twos = 0
  let fives = 0
  while (isMultiple(d, 2)) {
    d = divideDigits(d, 2, "to-zero")
    twos++
  }
  while (isMultiple(d, 5)) {
    d = divideDigits(d, 5, "to-zero")
    fives++
  }
  if (compareDigits(absDigits(d), 1) !== 0) return undefined
  const k = Math.max(twos, fives)
  quotientDigits = divideDigits(shift(divideDigits(x, g, "to-zero"), k), divideDigits(y, g, "to-zero"), "to-zero")
  return k
}

const isMultiple = (d: Digits, m: number): boolean => typeof d === "number" ? d % m === 0 : d % BigInt(m) === BigInt(0)

// Scratch registers, so that helpers return two values without allocating
let alignedX: Digits = 0

let alignedY: Digits = 0

// Aligns `x × 10^xe` and `y × 10^ye` at their common exponent, which it returns
const alignAt = (xd: Digits, xe: number, yd: Digits, ye: number): number => {
  // Zero is zero at any exponent: aligned with the other amount as it is, however far apart they are written
  if (signDigits(yd) === 0) {
    alignedX = xd
    alignedY = 0
    return xe
  }
  if (signDigits(xd) === 0) {
    alignedX = 0
    alignedY = yd
    return ye
  }
  const e = Math.min(xe, ye)
  alignedX = shift(xd, xe - e)
  alignedY = shift(yd, ye - e)
  return e
}

let strippedDigits: Digits = 0

// Removes the trailing zeros of `d × 10^e`, leaving the digits in `strippedDigits`
const strip = (d: Digits, e: number): number => {
  if (typeof d === "bigint") {
    // The zeros counted in its decimal text, read once: dividing by ten zero by zero costs the square of the digits
    if (d % BigInt(10) === BigInt(0) && d !== BigInt(0)) {
      const text = d.toString()
      let end = text.length
      while (text.charCodeAt(end - 1) === 48) end--
      e += text.length - end
      d = BigInt(text.slice(0, end))
    }
    d = demote(d)
  }
  if (typeof d === "number") {
    while (d !== 0 && d % 10 === 0) {
      d = d / 10
      e++
    }
  }
  strippedDigits = d
  return d === 0 ? 0 : e
}

let scalarDigits: Digits = 0

// Reads a scalar as digits (left in `scalarDigits`) and the exponent it returns
// The scalar's digits go to `scalarDigits`, its exponent is returned; undefined for a number not finite
const readScalar = (n: Scalar): number | undefined => {
  if (typeof n === "number") {
    if (Number.isSafeInteger(n)) {
      scalarDigits = n + 0
      return 0
    }
    if (!Number.isFinite(n)) return undefined
    // The shortest decimal that reads back as `n`, by arithmetic: the fewest decimals whose digits, divided
    // back, give `n` exactly; text only beyond fifteen decimals or safe digits
    for (let k = 1; k < 16; k++) {
      const p = powersOfTen[k]
      const m = Math.round(n * p)
      if (!Number.isSafeInteger(m)) break
      if (m / p === n) {
        scalarDigits = m + 0
        return -k
      }
    }
    n = BigDecimal.fromNumberUnsafe(n)
  }
  if (typeof n === "bigint") {
    scalarDigits = demote(n)
    return 0
  }
  scalarDigits = demote(n.value)
  return -n.scale || 0
}

// ---------------------------------------------------------------------------
// Quantities
// ---------------------------------------------------------------------------

// oxlint-disable-next-line typescript/no-unsafe-declaration-merging
interface QuantityImpl extends Omit<Quantity<any>, "pipe"> {}

// oxlint-disable-next-line typescript/no-unsafe-declaration-merging
class QuantityImpl extends internal.Value {
  readonly unit: Unit
  readonly digits: Digits
  readonly exponent: number
  constructor(unit: Unit, digits: Digits, exponent: number) {
    super()
    this.unit = unit
    this.digits = digits
    this.exponent = exponent
  }
  get amount(): BigDecimal.BigDecimal {
    return BigDecimal.make(toBigInt(this.digits), -this.exponent || 0)
  }
  declare readonly [TypeId]: { readonly _D: Types.Covariant<any> };
  [Equal.symbol](that: unknown): boolean {
    return isQuantity(that) && Equivalence(this, that)
  }
  [Hash.symbol](): number {
    return hash(this)
  }
  override toString() {
    return `Quantity(${format(this)})`
  }
  toJSON() {
    return { _id: "Quantity", amount: BigDecimal.format(this.amount), unit: formatUnit(this.unit) }
  }
}
// The brand, as data on the prototype: the guards test its presence, nothing reads it
Object.defineProperty(QuantityImpl.prototype, TypeId, { value: variance })

// Every quantity is made here, its value's exponent within ±2^50: the exponent of its normal form in the base unit
// (`exponent + scale`, plus the trailing zeros of the digits times the unit's numerator), so that equal values,
// however written, are made or refused alike, and sums of exponents stay safe integers
const unchecked = <D extends Exponents>(unit: Unit<D>, digits: Digits, exponent: number): Quantity<D> => {
  const k = exponent + unit.exponent
  // Far inside the bound no count of trailing zeros can reach it: the normal form is only worked out near it
  if (k > halfExponent || k < -halfExponent) {
    // Zero has no magnitude: an exponent past the bound is brought back to it, the value unchanged
    if (signDigits(digits) === 0) {
      return new QuantityImpl(unit, 0, Math.sign(exponent) * Math.min(Math.abs(exponent), 2 * maximumExponent)) as any
    }
    checkValueExponent(unit as unknown as UnitImpl, digits, k)
  }
  return new QuantityImpl(unit, digits, exponent) as any
}

const halfExponent = 2 ** 49

const checkValueExponent = (unit: UnitImpl, digits: Digits, k: number): void => {
  if (Math.abs(k + trailingZeros(multiplyDigits(digits, unit.numerator))) <= maximumExponent) return
  throw new QuantityError({ message: `a value's exponent past ±${maximumExponent}`, reason: "out-of-range" })
}

// The trailing zeros of nonzero digits, counted in their decimal text once
const trailingZeros = (d: Digits): number => {
  const text = String(d)
  let end = text.length
  while (end > 1 && text.charCodeAt(end - 1) === 48) end--
  return text.length - end
}

// Compares `self` with `that`, both read at their exponents in units of one dimension
const compareAt = (xd: Digits, xe: number, yd: Digits, ye: number): -1 | 0 | 1 => {
  // By sign, then by order of magnitude when they differ: amounts far apart compare at once, never aligned
  const sx = signDigits(xd)
  const sy = signDigits(yd)
  if (sx !== sy) return sx < sy ? -1 : 1
  if (sx === 0) return 0
  if (Math.abs(xe - ye) > 15) {
    const mx = digitCount(xd) + xe
    const my = digitCount(yd) + ye
    if (mx !== my) return (mx < my ? -sx : sx) as -1 | 1
  }
  alignAt(xd, xe, yd, ye)
  return compareDigits(alignedX, alignedY)
}

// About log10 of an amount's magnitude, 0 for 0 and ±1
const magnitudeLog = (d: Digits): number => {
  if (typeof d === "number") return d === 0 ? 0 : Math.log10(Math.abs(d))
  const text = (d < 0 ? -d : d).toString()
  return text.length - 1 + Math.log10(Number(`0.${text.slice(0, 15)}`) * 10)
}

// The number of decimal digits of an amount's magnitude
const digitCount = (d: Digits): number =>
  (typeof d === "number" ? String(Math.abs(d)) : (d < 0 ? -d : d).toString()).length

// Compares the values denoted by two quantities of one dimension
const compareValues = (self: QuantityImpl, that: QuantityImpl): -1 | 0 | 1 => {
  if (self === that) return 0
  const x = self.unit as UnitImpl
  const y = that.unit as UnitImpl
  if (x.decimal && y.decimal) {
    const xd = self.digits
    const yd = that.digits
    if (typeof xd === "number" && typeof yd === "number") {
      const diff = (self.exponent + x.exponent) - (that.exponent + y.exponent)
      if (diff >= -15 && diff <= 15) {
        const ax = diff > 0 ? xd * powersOfTen[diff]! : xd
        const ay = diff < 0 ? yd * powersOfTen[-diff]! : yd
        const r = ax - ay
        if (Number.isSafeInteger(r)) return r < 0 ? -1 : r > 0 ? 1 : 0
      }
    }
    return compareAt(xd, self.exponent + x.exponent, yd, that.exponent + y.exponent)
  }
  // Factors cross-multiplied: positive denominators keep the order
  return compareAt(
    multiplyDigits(self.digits, demote(x.numerator * y.denominator)),
    self.exponent + x.exponent,
    multiplyDigits(that.digits, demote(y.numerator * x.denominator)),
    that.exponent + y.exponent
  )
}

let convertedDigits: Digits = 0

// `d × 10^e` in `from` expressed in `to`, of one dimension: the digits go to `convertedDigits`, the exponent is
// returned; undefined when the result has no finite decimal (a minute in hours is 1/60)
const convertDigits = (d: Digits, e: number, from: UnitImpl, to: UnitImpl): number | undefined => {
  const exponent = e + from.exponent - to.exponent
  if (from.decimal && to.decimal) {
    convertedDigits = d
    return exponent
  }
  return scaleDigits(d, exponent, conversionOf(from, to))
}

// A conversion between two units, `p / q`, reduced once: `p` times the complement of `q`'s twos and fives to a power
// of ten 10^k, and the rest of `q`, `r`, prime to 10; an amount converts exactly when `r` divides it times `p`. Doubles
// beside the integers where they are safe
interface Conversion {
  readonly p: bigint
  readonly r: bigint
  readonly k: number
  readonly pNumber: number | undefined
  readonly rNumber: number | undefined
}

const conversionOf = (from: UnitImpl, to: UnitImpl): Conversion => {
  if (from.lastConvTo === to) return from.lastConv!
  const cached = from.conversions?.get(to)
  if (cached !== undefined) {
    from.lastConvTo = to
    from.lastConv = cached
    return cached
  }
  let p = from.numerator * to.denominator
  let q = from.denominator * to.numerator
  const g = gcd(p, q)
  p /= g
  q /= g
  let twos = 0
  let fives = 0
  while (q % bigTwo === bigZero) {
    q /= bigTwo
    twos++
  }
  while (q % bigFive === bigZero) {
    q /= bigFive
    fives++
  }
  // Dividing by 2^twos × 5^fives is multiplying by its complement to 10^k, then shifting by k
  const k = Math.max(twos, fives)
  if (k > 0) p *= bigTwo ** BigInt(k - twos) * bigFive ** BigInt(k - fives)
  const conversion: Conversion = {
    p,
    r: q,
    k,
    pNumber: p <= maxSafe ? Number(p) : undefined,
    rNumber: q <= maxSafe ? Number(q) : undefined
  }
  const conversions = from.conversions ??= new Map()
  internal.remember(conversions, unitLimit, to, conversion)
  from.lastConvTo = to
  from.lastConv = conversion
  return conversion
}

// `d × 10^e` converted by `c`, exactly: the digits go to `convertedDigits`, the exponent is returned; undefined when
// `r` does not divide the amount times `p` (a minute in hours is 1/60)
const scaleDigits = (d: Digits, e: number, c: Conversion): number | undefined => {
  if (typeof d === "number" && c.pNumber !== undefined && c.rNumber !== undefined) {
    // Exact while the product is a safe integer: a larger one takes the long path
    const x = d * c.pNumber
    if (Number.isSafeInteger(x)) {
      if (c.rNumber === 1) {
        convertedDigits = x
        return e - c.k
      }
      if (x % c.rNumber !== 0) return undefined
      convertedDigits = x / c.rNumber
      return e - c.k
    }
  }
  let x = toBigInt(d) * c.p
  if (c.r !== bigOne) {
    if (x % c.r !== bigZero) return undefined
    x /= c.r
  }
  convertedDigits = demote(x)
  return e - c.k
}

// Whether every amount in `from` has a finite decimal in `to`
// Called by commonUnit, for two units not both powers of ten
const convertsExactly = (from: UnitImpl, to: UnitImpl): boolean => conversionOf(from, to).r === bigOne

// The unit two quantities of one dimension are combined in: the first's when the other converts into it
// exactly, else the other's, else one whose factor divides both factors, so both convert exactly
const commonUnit = (x: UnitImpl, y: UnitImpl): UnitImpl => {
  if (x === y || convertsExactly(y, x)) return x
  if (convertsExactly(x, y)) return y
  const scale = Math.min(x.exponent, y.exponent)
  const nx = x.numerator * tenTo(x.exponent - scale)
  const ny = y.numerator * tenTo(y.exponent - scale)
  const lcm = x.denominator / gcd(x.denominator, y.denominator) * y.denominator
  return factoredUnit(x.dimension, scale, gcd(nx, ny), lcm) as UnitImpl
}

// The unit the last alignment was made in
let alignedUnit: Unit = one

// Aligns `self` and `that`, of one dimension, in their common unit (`alignedUnit`), checking the dimension;
// returns the common exponent
const alignIn = (self: QuantityImpl, that: QuantityImpl): number => {
  const unit = self.unit as UnitImpl
  const other = that.unit as UnitImpl
  if (unit !== other) {
    assertSameKind(unit, other)
    if (!(unit.decimal && other.decimal)) return alignFactored(self, that, unit, other)
  }
  // One call site keeps the alignment inlined
  alignedUnit = unit
  return alignAt(self.digits, self.exponent, that.digits, exponentIn(that, unit))
}

const alignFactored = (self: QuantityImpl, that: QuantityImpl, unit: UnitImpl, other: UnitImpl): number => {
  const target = commonUnit(unit, other)
  alignedUnit = target
  // Exact by the choice of the unit
  const xe = convertDigits(self.digits, self.exponent, unit, target)!
  const xd = convertedDigits
  const ye = convertDigits(that.digits, that.exponent, other, target)!
  return alignAt(xd, xe, convertedDigits, ye)
}

// Aligns a quantum with `self`, checking that it is positive
// Aligns `self` and a quantum; undefined when the quantum is not positive
const alignQuantum = (self: QuantityImpl, quantum: QuantityImpl): number | undefined => {
  const e = alignIn(self, quantum)
  return signDigits(alignedY) > 0 ? e : undefined
}

// The exponent of `that`'s digits once expressed in `unit`
const exponentIn = (self: QuantityImpl, unit: Unit): number => self.exponent + self.unit.exponent - unit.exponent

let unalignedX: Digits = 0
let unalignedY: Digits = 0
// Both amounts' digits in one unit of their dimension, without aligning them: `self / that` is
// `unalignedX / unalignedY × 10^gap`, with the returned gap
const unalignedIn = (self: QuantityImpl, that: QuantityImpl): number => {
  const unit = self.unit as UnitImpl
  const other = that.unit as UnitImpl
  if (unit === other || (unit.decimal && other.decimal)) {
    if (unit !== other) assertSameKind(unit, other)
    unalignedX = self.digits
    unalignedY = that.digits
    return self.exponent - exponentIn(that, unit)
  }
  assertSameKind(unit, other)
  const target = commonUnit(unit, other)
  // Exact by the choice of the unit
  const xe = convertDigits(self.digits, self.exponent, unit, target)!
  unalignedX = convertedDigits
  const ye = convertDigits(that.digits, that.exponent, other, target)!
  unalignedY = convertedDigits
  return xe - ye
}

/**
 * Checks whether a value is a `Quantity`.
 *
 * @stability unstable
 * @category guards
 * @since 0.1.0
 */
export const isQuantity = (u: unknown): u is Quantity => hasProperty(u, TypeId)

/**
 * Creates a quantity from an amount and a unit.
 *
 * **Example** (Equal values in different units)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal, Equal } from "effect"
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const EUR = Dimension.make("EUR")
 * const a = Quantity.make(BigDecimal.fromStringUnsafe("1.5"), QuantityUnit.make(EUR, 3))
 * const b = Quantity.make(BigDecimal.fromBigInt(1500n), QuantityUnit.make(EUR))
 *
 * Equal.equals(a, b) // => true
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const make: {
  <D extends Exponents>(unit: Unit<D>): (amount: BigDecimal.BigDecimal) => Quantity<D>
  <D extends Exponents>(amount: BigDecimal.BigDecimal, unit: Unit<D>): Quantity<D>
} = dual(
  2,
  (amount: BigDecimal.BigDecimal, unit: Unit): Quantity => unchecked(unit, demote(amount.value), -amount.scale || 0)
)

const mismatch = (self: Unit, that: Unit): QuantityError =>
  new QuantityError({
    message: `dimension mismatch: ${Dimension.format(self.dimension)} and ${Dimension.format(that.dimension)}`
  })

// A refinement's refusal: what was expected, then what came
const notOf = (kind: string, expected: Dimension.Dimension, got: Dimension.Dimension): QuantityError =>
  new QuantityError({
    message: `expected a ${kind} of ${Dimension.format(expected)}, got a ${kind} of ${Dimension.format(got)}`
  })

const assertSameDimension = (self: Unit, that: Unit): void => {
  if (!Dimension.Equivalence(self.dimension, that.dimension)) throw mismatch(self, that)
}

const kindMismatch = (self: string, that: string): QuantityError =>
  new QuantityError({ message: `kind mismatch: ${self} and ${that}` })

// Quantities of one dimension and one kind, or of a kind and none (VIM 1.2): what adds, subtracts and compares
const assertSameKind = (self: Unit, that: Unit): void => {
  assertSameDimension(self, that)
  const a = self.kind
  const b = that.kind
  if (a !== b && a !== undefined && b !== undefined) throw kindMismatch(a, b)
}

// A quantity converted keeps its kind: `unit` naming the kind `from` names, if any
const kept = <D extends Exponents>(unit: Unit<D>, from: Unit): Unit<D> =>
  from.kind === undefined || unit.kind === from.kind ? unit : withKind(unit, from.kind)

// The unit a result of two quantities of one kind is in: `unit` naming the kind one of them names, if any
const joined = (unit: Unit, self: Unit, that: Unit): Unit => {
  const kind = self.kind ?? that.kind
  return unit.kind === kind ? unit : withKind(unit, kind)
}

/**
 * Creates a type guard for quantities of a dimension.
 *
 * **When to use**
 *
 * Use with `Schema.refine` to decode quantities of a known dimension, or to
 * narrow values in a filter.
 *
 * **Example** (A schema for prices in euros)
 *
 * ```ts import.meta.vitest
 * import { Schema } from "effect"
 * import { Dimension, Quantity, QuantityCodec, QuantitySchema } from "@lescommitters/effect-quantity"
 *
 * const EUR = Dimension.make("EUR")
 * const Price = QuantitySchema.QuantityFromString(QuantityCodec.vocabulary({ EUR: {}, m: {} })).pipe(
 *   Schema.refine(Quantity.hasDimension(EUR))
 * )
 *
 * Quantity.format(Schema.decodeUnknownSync(Price)("12.5 EUR")) // => "12.5 EUR"
 * ```
 *
 * @see {@link refine} for a checked conversion
 * @stability unstable
 * @category guards
 * @since 0.1.0
 */
export const hasDimension = <D extends Exponents>(
  dimension: Dimension.Dimension<D>
) =>
(self: Quantity): self is Quantity<D> => Dimension.Equivalence(self.unit.dimension, dimension)

/**
 * Checks at runtime that a quantity has a dimension, restoring its
 * compile-time type, and fails with `QuantityError` otherwise.
 *
 * **When to use**
 *
 * Use when quantities read from text or decoded by a schema must be combined
 * with typed quantities.
 *
 * **Example** (Typing a parsed price)
 *
 * ```ts import.meta.vitest
 * import { Result } from "effect"
 * import { Dimension, Quantity, QuantityCodec } from "@lescommitters/effect-quantity"
 *
 * const EUR = Dimension.make("EUR")
 * const parsed = QuantityCodec.decodeUnsafe("12.5 EUR", QuantityCodec.vocabulary({ EUR: {}, m: {} }))
 *
 * Result.isSuccess(Quantity.refine(parsed, EUR)) // => true
 * Result.isFailure(Quantity.refine(parsed, Dimension.make("m"))) // => true
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const refine: {
  <D extends Exponents>(
    dimension: Dimension.Dimension<D>
  ): (self: Quantity) => Result.Result<Quantity<D>, QuantityError>
  <D extends Exponents>(self: Quantity, dimension: Dimension.Dimension<D>): Result.Result<Quantity<D>, QuantityError>
} = dual(
  2,
  (self: Quantity, dimension: Dimension.Dimension): Result.Result<Quantity, QuantityError> =>
    Dimension.Equivalence(self.unit.dimension, dimension)
      ? Result.succeed(self)
      : Result.fail(notOf("quantity", dimension, self.unit.dimension))
)

/**
 * Checks at runtime that a unit has a dimension, restoring its compile-time
 * type, and fails with `QuantityError` otherwise.
 *
 * **When to use**
 *
 * Use when a unit read from text must be used with typed quantities, as in
 * `convert`.
 *
 * **Example** (Converting to a parsed unit)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal, Result } from "effect"
 * import { Dimension, Quantity, QuantityCodec, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const EUR = Dimension.make("EUR")
 * const Billing = QuantityCodec.vocabulary({ EUR: { "€": 0, "k€": 3 } })
 * const thousands = Result.getOrThrow(QuantityUnit.refine(Result.getOrThrow(QuantityUnit.parse("k€", Billing)), EUR))
 * const price = Quantity.make(BigDecimal.fromStringUnsafe("1250"), Billing.units["€"])
 *
 * const converted = Quantity.convert(price, thousands)
 * Quantity.isDefined(converted) && BigDecimal.format(converted.amount) // => "1.25"
 * Quantity.isDefined(converted) && Quantity.format(converted) // => "1250 EUR"
 * ```
 *
 * @see {@link refine} for quantities
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const refineUnit: {
  <D extends Exponents>(dimension: Dimension.Dimension<D>): (self: Unit) => Result.Result<Unit<D>, QuantityError>
  <D extends Exponents>(self: Unit, dimension: Dimension.Dimension<D>): Result.Result<Unit<D>, QuantityError>
} = dual(
  2,
  (self: Unit, dimension: Dimension.Dimension): Result.Result<Unit, QuantityError> =>
    Dimension.Equivalence(self.dimension, dimension)
      ? Result.succeed(self)
      : Result.fail(notOf("unit", dimension, self.dimension))
)

/**
 * Expresses a quantity in another unit of the same dimension, exactly:
 * `"non-terminating"` when the amount has no finite decimal in that unit.
 *
 * **Details**
 *
 * Between units that differ by a power of ten (`k€` and `€`, `km` and `m`)
 * the conversion always succeeds. Other factors can leave an amount with no
 * finite decimal: 1 minute is 1/60 hour, so `convert` gives `"non-terminating"` rather
 * than rounding it. `convertRounded` rounds, explicitly. A unit of another
 * dimension is a compile-time error.
 *
 * **Gotchas**
 *
 * Quantities whose dimension is known only at runtime (typed with the wide
 * `Exponents`, as `decode` returns them) are refused at compile time: `refine`
 * them first. Only untyped code can pass two dimensions, a defect.
 *
 * **Example** (Converting kilo-euros to euros, and minutes to hours)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantitySI, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const EUR = Dimension.make("EUR")
 * const price = Quantity.make(BigDecimal.fromStringUnsafe("1.25"), QuantityUnit.make(EUR, 3))
 * const converted = Quantity.convert(price, QuantityUnit.make(EUR))
 * Quantity.isDefined(converted) && Quantity.format(converted) // => "1250 EUR"
 *
 * const { min, h } = QuantitySI.units
 * Quantity.isDefined(Quantity.convert(Quantity.make(BigDecimal.fromBigInt(90n), min), h)) // => true
 * Quantity.convert(Quantity.make(BigDecimal.fromBigInt(1n), min), h) // => "non-terminating"
 * ```
 *
 * @see {@link convertRounded} to round to a number of decimals
 * @stability unstable
 * @category converting
 * @since 0.1.0
 */
export const convert: {
  <B extends Exponents>(
    unit: Unit<B>
  ): <S extends Quantity>(self: S & SameAs<B, DimensionOf<S>>) => Outcome<Kept<S>, "non-terminating">
  <A extends Exponents, N extends string>(
    self: MultipleOf<A, N>,
    unit: Unit<NoInfer<A>>
  ): Outcome<MultipleOf<A, N>, "non-terminating">
  <A extends Exponents, B extends Exponents>(
    self: Quantity<A>,
    unit: Unit<B> & SameAs<A, B>
  ): Outcome<Quantity<A>, "non-terminating">
  <A extends Exponents, B extends Exponents>(
    self: Quantity<A> & SameAs<B, A>,
    unit: Unit<B>
  ): Outcome<Quantity<A>, "non-terminating">
} = dual(2, (self: QuantityImpl, unit: Unit): Outcome<Quantity, "non-terminating"> => {
  assertSameDimension(self.unit, unit)
  const e = convertDigits(self.digits, self.exponent, self.unit as UnitImpl, unit as UnitImpl)
  return e === undefined ? "non-terminating" : unchecked(kept(unit, self.unit), convertedDigits, e)
})

/**
 * Expresses a quantity in another unit of the same dimension, rounded to
 * `scale` decimals with `mode`: the explicit way to convert an amount that
 * has no finite decimal in that unit. `"out-of-domain"` when the scale is not
 * a whole number, `"out-of-range"` when it is past ±1,000,000, as for
 * `divideRounded`. With `{ quantum, mode }` in place of a scale, the multiple
 * of that quantum the mode chooses, in the quantum's unit (cash rounding to
 * `0.05 CHF`); `"out-of-domain"` for a quantum that is not positive.
 *
 * **Example** (Minutes in hours, to the hundredth)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Quantity, QuantitySI } from "@lescommitters/effect-quantity"
 *
 * const { min: minute, h: hour } = QuantitySI.units
 * const ten = Quantity.make(BigDecimal.fromBigInt(10n), minute)
 *
 * const tenth = Quantity.convertRounded(ten, hour, { scale: 2, mode: "half-even" })
 * Quantity.isDefined(tenth) && BigDecimal.format(tenth.amount) // => "0.17"
 * ```
 *
 * @see {@link convert} for the exact conversion
 * @see {@link QuantumRounding} for a step that is no power of ten
 * @stability unstable
 * @category converting
 * @since 0.1.0
 */
export const convertRounded: {
  <A extends Exponents, N extends string, M extends RoundingMode>(
    unit: Unit<A>,
    rounding: { readonly quantum: Step<A, N>; readonly mode: M; readonly scale?: never }
  ): (self: Quantity<A>) => Outcome<MultipleOf<A, N>, "out-of-domain" | "out-of-range" | InexactBy<M>>
  <A extends Exponents, N extends string, M extends RoundingMode>(
    self: Quantity<NoInfer<A>>,
    unit: Unit<NoInfer<A>>,
    rounding: { readonly quantum: Step<A, N>; readonly mode: M; readonly scale?: never }
  ): Outcome<MultipleOf<A, N>, "out-of-domain" | "out-of-range" | InexactBy<M>>
  <B extends Exponents, M extends RoundingMode>(
    unit: Unit<B>,
    rounding: Rounding<M> | QuantumRounding<B, M>
  ): <A extends Exponents>(
    self: Quantity<A> & SameAs<B, A>
  ) => Outcome<Quantity<A>, "out-of-domain" | "out-of-range" | InexactBy<M>>
  <A extends Exponents, B extends Exponents, M extends RoundingMode>(
    self: Quantity<A> & SameAs<B, A>,
    unit: Unit<B>,
    rounding: Rounding<M> | QuantumRounding<B, M>
  ): Outcome<Quantity<A>, "out-of-domain" | "out-of-range" | InexactBy<M>>
} = dual(
  3,
  (
    self: QuantityImpl,
    unit: Unit,
    rounding: Rounding | QuantumRounding
  ): Outcome<Quantity, "out-of-domain" | "out-of-range" | "inexact"> => {
    assertSameDimension(self.unit, unit)
    checkMode(rounding.mode)
    if ("quantum" in rounding) {
      const quantum = rounding.quantum as QuantityImpl
      assertSameDimension(self.unit, quantum.unit)
      return toQuantum(self, quantum, quantum, rounding.mode)
    }
    // A scale is a count of decimals, within the digits an exact alignment holds: refused as divideRounded refuses it
    if (!Number.isInteger(rounding.scale)) return "out-of-domain"
    if (!Number.isSafeInteger(rounding.scale) || Math.abs(rounding.scale) > maximumShift) return "out-of-range"
    inexact = false
    const digits = roundedIn(self, unit as UnitImpl, rounding.scale, rounding.mode)
    return inexact ? "inexact" : unchecked(kept(unit, self.unit), digits, -rounding.scale || 0)
  }
)

// The multiple of a quantum nearest `self` by `mode`, as `n` (quantity-spec D84): `self / per` rounded to an integer, where
// `per` is the quantum times the divisor, of `self`'s dimension; `inexact` set when `mode` is `unnecessary` and it rounds
const multipleCount = (self: QuantityImpl, per: QuantityImpl, mode: RoundingMode): Digits => {
  alignIn(self, per)
  inexact = false
  return divideDigits(alignedX, alignedY, mode)
}

// `n` times a quantum, in its unit, of the kind of `self` or of the quantum
const timesQuantum = (n: Digits, quantum: QuantityImpl, self: QuantityImpl): Outcome<Quantity, "inexact"> =>
  inexact
    ? "inexact"
    : unchecked(joined(quantum.unit, self.unit, quantum.unit), multiplyDigits(n, quantum.digits), quantum.exponent)

// `self / per` rounded, times a quantum: `"out-of-domain"` for a quantum not positive
const toQuantum = (self: QuantityImpl, per: QuantityImpl, quantum: QuantityImpl, mode: RoundingMode) =>
  signDigits(quantum.digits) > 0 ? timesQuantum(multipleCount(self, per, mode), quantum, self) : "out-of-domain"

// `self` in `unit` as an exact, reduced fraction of integers, `n/d`
const fractionOf = (self: QuantityImpl, unit: UnitImpl): string => {
  const from = self.unit as UnitImpl
  const e = self.exponent + from.exponent - unit.exponent
  let n = toBigInt(self.digits) * from.numerator * unit.denominator
  let d = from.denominator * unit.numerator
  if (e >= 0) n *= tenTo(e)
  else d *= tenTo(-e)
  const g = gcd(n, d)
  return `${n / g}/${d / g}`
}

// The digits of `self` in `unit`, rounded to `scale` decimals
const roundedIn = (self: QuantityImpl, unit: UnitImpl, scale: number, mode: RoundingMode): Digits => {
  const from = self.unit as UnitImpl
  const k = self.exponent + from.exponent - unit.exponent + scale
  if (from.decimal && unit.decimal) return divideShifted(self.digits, k, 1, mode)
  const p = from.numerator * unit.denominator
  const q = from.denominator * unit.numerator
  return divideShifted(multiplyDigits(self.digits, demote(p)), k, demote(q), mode)
}

// `self + sign × that`, in `self`'s unit
const addFast = (
  target: Unit,
  xd: Digits,
  xe: number,
  yd: Digits,
  ye: number,
  negate: boolean
): Quantity => {
  if (typeof xd === "number" && typeof yd === "number") {
    if (xe === ye) {
      const r = negate ? xd - yd : xd + yd
      if (r <= 9007199254740991 && r >= -9007199254740991) return unchecked(target, r === 0 ? 0 : r, xe)
    } else {
      const diff = xe - ye
      if (diff >= -15 && diff <= 15) {
        const ax = diff > 0 ? xd * powersOfTen[diff]! : xd
        const ay = diff < 0 ? yd * powersOfTen[-diff]! : yd
        const r = negate ? ax - ay : ax + ay
        if (Number.isSafeInteger(r)) return unchecked(target, r === 0 ? 0 : r, diff > 0 ? ye : xe)
      }
    }
  }
  const e = alignAt(xd, xe, yd, ye)
  return unchecked(target, addDigits(alignedX, negate ? negateDigits(alignedY) : alignedY), e)
}

const add = (self: QuantityImpl, that: QuantityImpl, negate: boolean): Quantity => {
  const unit = self.unit as UnitImpl
  const other = that.unit as UnitImpl
  // Powers of ten: aligned here, in the first unit, with no register written
  if (unit === other) {
    return addFast(unit, self.digits, self.exponent, that.digits, that.exponent, negate)
  }
  if (unit.decimal && other.decimal) {
    if (unit.dimension !== other.dimension || unit.kind !== other.kind) assertSameKind(unit, other)
    return addFast(
      unit.kind === other.kind ? unit : joined(unit, unit, other),
      self.digits,
      self.exponent,
      that.digits,
      that.exponent + other.exponent - unit.exponent,
      negate
    )
  }
  const e = alignIn(self, that)
  return unchecked(
    joined(alignedUnit, unit, other),
    addDigits(alignedX, negate ? negateDigits(alignedY) : alignedY),
    e
  )
}

/**
 * Adds two quantities of the same dimension, in the unit of the first.
 *
 * **Gotchas**
 *
 * Past what a quantity holds (an exponent past ±2^50, an exact result past
 * a million digits, a unit's factor past 65,536 bits) it throws
 * `QuantityError` with reason `"out-of-range"`: a total operation has no
 * outcome to give instead.
 *
 * Quantities whose dimension is known only at runtime (typed with the wide
 * `Exponents`, as `decode` returns them) are refused at compile time: `refine`
 * them first. Only untyped code can pass two dimensions, a defect.
 *
 * **Example** (Adding euros to kilo-euros)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const EUR = Dimension.make("EUR")
 * const a = Quantity.make(BigDecimal.fromBigInt(1n), QuantityUnit.make(EUR, 3))
 * const b = Quantity.make(BigDecimal.fromBigInt(250n), QuantityUnit.make(EUR))
 *
 * QuantityUnit.format(Quantity.sum(a, b).unit) // => "EUR×10^3"
 * Quantity.format(Quantity.sum(a, b)) // => "1250 EUR"
 * ```
 *
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const sum: Keeping & Binary<"quantity"> = dual(
  2,
  (self: Quantity, that: Quantity): Quantity => {
    const a = self as QuantityImpl
    const b = that as QuantityImpl
    if (
      a.unit === b.unit && a.exponent === b.exponent && typeof a.digits === "number" && typeof b.digits === "number"
    ) {
      const r = a.digits + b.digits
      if (r <= 9007199254740991 && r >= -9007199254740991) return unchecked(a.unit, r === 0 ? 0 : r, a.exponent)
    }
    return add(a, b, false)
  }
)

/**
 * Subtracts a quantity from another of the same dimension, in the unit of
 * the first.
 *
 * **Gotchas**
 *
 * Past what a quantity holds (an exponent past ±2^50, an exact result past
 * a million digits, a unit's factor past 65,536 bits) it throws
 * `QuantityError` with reason `"out-of-range"`: a total operation has no
 * outcome to give instead.
 *
 * Quantities whose dimension is known only at runtime (typed with the wide
 * `Exponents`, as `decode` returns them) are refused at compile time: `refine`
 * them first. Only untyped code can pass two dimensions, a defect.
 *
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const subtract: Keeping & Binary<"quantity"> = dual(
  2,
  (self: Quantity, that: Quantity): Quantity => {
    const a = self as QuantityImpl
    const b = that as QuantityImpl
    if (
      a.unit === b.unit && a.exponent === b.exponent && typeof a.digits === "number" && typeof b.digits === "number"
    ) {
      const r = a.digits - b.digits
      if (r <= 9007199254740991 && r >= -9007199254740991) return unchecked(a.unit, r === 0 ? 0 : r, a.exponent)
    }
    return add(a, b, true)
  }
)

/**
 * Multiplies two quantities: amounts and units multiply.
 *
 * **Gotchas**
 *
 * Past what a quantity holds (an exponent past ±2^50, an exact result past
 * a million digits, a unit's factor past 65,536 bits) it throws
 * `QuantityError` with reason `"out-of-range"`: a total operation has no
 * outcome to give instead.
 *
 * **Example** (A price per seat times seats)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const EUR = QuantityUnit.make(Dimension.make("EUR"))
 * const seat = QuantityUnit.make(Dimension.make("seat"))
 * const price = Quantity.make(BigDecimal.fromBigInt(40n), QuantityUnit.divide(EUR, seat))
 * const seats = Quantity.make(BigDecimal.fromBigInt(12n), seat)
 *
 * Quantity.format(Quantity.multiply(price, seats)) // => "480 EUR"
 * ```
 *
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const multiply: {
  <B extends Exponents>(
    that: Quantity<B> | NotANumber<"multiply takes a quantity: scale by a number with Quantity.times">
  ): <A extends Exponents>(self: Quantity<A>) => Quantity<Dimension.Multiply<A, B>>
  <A extends Exponents, B extends Exponents>(
    self: Quantity<A>,
    that: Quantity<B> | NotANumber<"multiply takes a quantity: scale by a number with Quantity.times">
  ): Quantity<Dimension.Multiply<A, B>>
} = dual(
  2,
  (self: Quantity, that: Quantity): Quantity =>
    unchecked(
      multiplyUnitImpl(self.unit as UnitImpl, that.unit as UnitImpl),
      multiplyDigits((self as QuantityImpl).digits, (that as QuantityImpl).digits),
      (self as QuantityImpl).exponent + (that as QuantityImpl).exponent
    )
)

/**
 * Divides two quantities exactly: amounts and units divide.
 *
 * **Details**
 *
 * Never rounds, and has a value for every divisor but zero: the quotient's
 * amount is the amounts' quotient when that has a finite decimal (`1 km ÷
 * 4 h` is `0.25 km/h`), else the rest goes into the unit's factor (`1 km ÷
 * 3 min` is `1 km/min×1/3`). The value depends on the operands' values
 * alone, whatever units they are in: `convert` then gives it in the unit
 * wanted, exactly or `"non-terminating"`. Returns `"division-by-zero"` when
 * the divisor's amount is zero, and `"out-of-range"` when the unit's factor
 * would pass its bound.
 *
 * **Example** (Exact division)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantitySI, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const EUR = QuantityUnit.make(Dimension.make("EUR"))
 * const hundred = Quantity.make(BigDecimal.fromBigInt(100n), EUR)
 *
 * const eighth = Quantity.divide(hundred, Quantity.make(BigDecimal.fromBigInt(8n), QuantityUnit.one))
 * Quantity.isDefined(eighth) && Quantity.format(eighth) // => "12.5 EUR"
 * const third = Quantity.divide(hundred, Quantity.make(BigDecimal.fromBigInt(3n), QuantityUnit.one))
 * Quantity.isDefined(third) && Quantity.convert(third, EUR) // => "non-terminating"
 * Quantity.divide(hundred, Quantity.make(BigDecimal.fromBigInt(0n), QuantityUnit.one)) // => "division-by-zero"
 *
 * // 1 km in 3 min is exactly 20 km/h
 * const { km, h, min } = QuantitySI.units
 * const speed = Quantity.divide(Quantity.make(BigDecimal.fromBigInt(1n), km), Quantity.make(BigDecimal.fromBigInt(3n), min))
 * const kmh = QuantityUnit.divide(km, h)
 * Quantity.isDefined(speed) && Quantity.equals(speed, Quantity.make(BigDecimal.fromBigInt(20n), kmh)) // => true
 * ```
 *
 * @see {@link divideRounded} to round the quotient explicitly
 * @see {@link split} and {@link allocate} to share an amount without losing any of it
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const divide: {
  <B extends Exponents>(
    that:
      | Quantity<B>
      | NotANumber<
        "divide takes a quantity: a number is a quantity of QuantityUnit.one, Quantity.make(amount, QuantityUnit.one)"
      >
  ): <A extends Exponents>(
    self: Quantity<A>
  ) => Outcome<Quantity<Dimension.Divide<A, B>>, "division-by-zero" | "out-of-range">
  <A extends Exponents, B extends Exponents>(
    self: Quantity<A>,
    that:
      | Quantity<B>
      | NotANumber<
        "divide takes a quantity: a number is a quantity of QuantityUnit.one, Quantity.make(amount, QuantityUnit.one)"
      >
  ): Outcome<Quantity<Dimension.Divide<A, B>>, "division-by-zero" | "out-of-range">
} = dual(2, (self: QuantityImpl, that: QuantityImpl): Outcome<Quantity, "division-by-zero" | "out-of-range"> => {
  if (signDigits(that.digits) === 0) return "division-by-zero"
  const su = self.unit as UnitImpl
  const tu = that.unit as UnitImpl
  let unit: Unit
  if (su.lastDivOther === tu) {
    unit = su.lastDivResult!
  } else {
    unit = divideUnitImpl(su, tu)
    su.lastDivOther = tu
    su.lastDivResult = unit as UnitImpl
  }
  const k = divideExactly(self.digits, that.digits)
  return k === undefined
    ? quotientIn(unit, self.digits, that.digits, self.exponent - that.exponent, true)
    : unchecked(unit, quotientDigits, self.exponent - that.exponent - k)
})

/**
 * Raises a quantity to an integer power: the amount, the unit and the
 * dimension are raised together (`(3 m)^2` is `9 m^2`).
 *
 * **Details**
 *
 * Exact like `divide`: a negative power is the inverse of the positive one,
 * what has no finite decimal in the unit's factor (`(3 m)^-1` is
 * `1 m^-1×1/3`), `"division-by-zero"` for a negative power of zero, and
 * `"out-of-range"` when the result passes its bounds. Any
 * quantity to the power `0` is the dimensionless `1`, zero included, as for
 * `bigint`.
 *
 * **Example** (The area of a square, and a frequency from a period)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Quantity, QuantitySI } from "@lescommitters/effect-quantity"
 *
 * const { m, ms } = QuantitySI.units
 * const area = Quantity.pow(Quantity.make(BigDecimal.fromBigInt(3n), m), 2)
 * Quantity.isDefined(area) && Quantity.format(area) // => "9 m^2"
 * const frequency = Quantity.pow(Quantity.make(BigDecimal.fromBigInt(4n), ms), -1)
 * Quantity.isDefined(frequency) && Quantity.format(frequency) // => "250 s^-1"
 * Quantity.pow(Quantity.make(BigDecimal.fromBigInt(0n), ms), -1) // => "division-by-zero"
 * ```
 *
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const pow: {
  <const N extends number>(
    n: N & IntegerLiteral<N, "quantities are raised to literal powers", "quantities are raised to integer powers">
  ): <A extends Exponents>(
    self: Quantity<A>
  ) => Outcome<Quantity<Dimension.Pow<A, N>>, "division-by-zero" | "out-of-range">
  <A extends Exponents, const N extends number>(
    self: Quantity<A>,
    n: N & IntegerLiteral<N, "quantities are raised to literal powers", "quantities are raised to integer powers">
  ): Outcome<Quantity<Dimension.Pow<A, N>>, "division-by-zero" | "out-of-range">
} = dual(
  2,
  (self: QuantityImpl, n: number): Outcome<Quantity, "division-by-zero" | "out-of-range"> => {
    if (!Number.isSafeInteger(n)) {
      throw new QuantityError({ message: `a quantity is raised to an integer power, not ${n}` })
    }
    if (n < 0 && signDigits(self.digits) === 0) return "division-by-zero"
    const k = Math.abs(n)
    // An exact power past a million digits is out of range, not computed for seconds
    // Its trailing zeros go to the exponent first: `10^k` is one digit, not k + 1
    const baseExponent = strip(self.digits, self.exponent)
    const exponent = baseExponent * k
    if (!Number.isSafeInteger(exponent)) return "out-of-range"
    if (k > 1 && magnitudeLog(strippedDigits) * k > maximumShift) return "out-of-range"
    // Square and multiply: about log2(k) products of digits
    let digits: Digits = 1
    let base: Digits = strippedDigits
    for (let e = k; e > 0; e = Math.floor(e / 2)) {
      if (e % 2 === 1) digits = multiplyDigits(digits, base)
      if (e > 1) base = multiplyDigits(base, base)
    }
    let unit: Unit
    try {
      unit = raiseUnit(self.unit, n)
    } catch {
      // A unit whose factor is too large to raise exactly (raiseUnit throws nothing else). When the factor is an
      // integer times a power of ten (1 mi is 1609344 × 10^-3 m), the value is raised in the base unit instead, so
      // that the outcome depends on the value, not on the unit it is written in (1 mi and 1609.344 m alike)
      const from = self.unit as UnitImpl
      if (from.denominator !== bigOne) return "out-of-range"
      const inBase = unchecked(
        uncheckedUnit(from.dimension, 0),
        multiplyDigits(self.digits, demote(from.numerator)),
        self.exponent + from.exponent
      )
      return (pow as (self: Quantity, n: number) => Outcome<Quantity, "division-by-zero" | "out-of-range">)(inBase, n)
    }
    try {
      if (n >= 0) return unchecked(unit, digits, exponent)
      const shift = divideExactly(1, digits)
      return shift === undefined
        ? quotientIn(unit, 1, digits, -exponent)
        : unchecked(unit, quotientDigits, -exponent - shift)
    } catch {
      // A value whose exponent passes the bound (the trailing zeros of the amount, raised): unchecked and quotientIn
      // throw nothing else, the sizes being bounded above
      return "out-of-range"
    }
  }
)

/**
 * Divides two quantities, rounding the amount explicitly: amounts and units
 * divide.
 *
 * **Details**
 *
 * The amount keeps `scale` decimal places and is rounded by `mode`, in the
 * quotient's unit (the units divided), or in `unit` when given: decimals of a
 * named unit, as `1 km / 3 m` to 2 decimals of one is `333.33`, where the
 * quotient's unit `km/m` would keep `0.33` of its thousands. Returns
 * `"division-by-zero"` when the divisor's amount is zero.
 *
 * **Example** (A third of 100 €, to the cent)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const EUR = QuantityUnit.make(Dimension.make("EUR"))
 * const hundred = Quantity.make(BigDecimal.fromBigInt(100n), EUR)
 * const three = Quantity.make(BigDecimal.fromBigInt(3n), QuantityUnit.one)
 *
 * const third = Quantity.divideRounded(hundred, three, { scale: 2, mode: "half-even" })
 * Quantity.isDefined(third) && Quantity.format(third) // => "33.33 EUR"
 *
 * // a share of one, to two decimals of the unit asked
 * const kiloEuro = QuantityUnit.make(Dimension.make("EUR"), 3)
 * const share = Quantity.divideRounded(Quantity.make(BigDecimal.fromBigInt(1n), kiloEuro), hundred, {
 *   scale: 2,
 *   mode: "half-even",
 *   unit: QuantityUnit.one
 * })
 * Quantity.isDefined(share) && Quantity.format(share) // => "10"
 * ```
 *
 * @see {@link divide} for the exact quotient
 * @see {@link QuantumRounding} for a step that is no power of ten: `{ quantum, mode }` in place of a scale
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const divideRounded: {
  <B extends Exponents, Q extends Exponents, N extends string, M extends RoundingMode>(
    that: Quantity<B>,
    rounding: {
      readonly quantum: Step<Q, N>
      readonly mode: M
      readonly scale?: never
      readonly unit?: Unit | undefined
    }
  ): <A extends Exponents>(
    self: Quantity<A>
  ) => Outcome<
    MultipleOf<Dimension.Divide<A, B>, N>,
    "division-by-zero" | "out-of-domain" | "out-of-range" | InexactBy<M>
  >
  <A extends Exponents, B extends Exponents, N extends string, M extends RoundingMode>(
    self: Quantity<A>,
    that: Quantity<B>,
    rounding: {
      readonly quantum: Step<Dimension.Divide<A, B>, N>
      readonly mode: M
      readonly scale?: never
      readonly unit?: Unit<Dimension.Divide<A, B>> | undefined
    }
  ): Outcome<
    MultipleOf<Dimension.Divide<A, B>, N>,
    "division-by-zero" | "out-of-domain" | "out-of-range" | InexactBy<M>
  >
  <B extends Exponents, M extends RoundingMode>(
    that: Quantity<B>,
    rounding: (Rounding<M> | QuantumRounding<Exponents, M>) & { readonly unit?: Unit | undefined }
  ): <A extends Exponents>(
    self: Quantity<A>
  ) => Outcome<Quantity<Dimension.Divide<A, B>>, "division-by-zero" | "out-of-domain" | "out-of-range" | InexactBy<M>>
  <A extends Exponents, B extends Exponents, M extends RoundingMode>(
    self: Quantity<A>,
    that: Quantity<B>,
    rounding:
      & (Rounding<M> | QuantumRounding<Dimension.Divide<A, B>, M>)
      & { readonly unit?: Unit<Dimension.Divide<A, B>> | undefined }
  ): Outcome<Quantity<Dimension.Divide<A, B>>, "division-by-zero" | "out-of-domain" | "out-of-range" | InexactBy<M>>
} = dual(
  3,
  (
    self: QuantityImpl,
    that: QuantityImpl,
    rounding: (Rounding | QuantumRounding) & { readonly unit?: Unit | undefined }
  ): Outcome<Quantity, "division-by-zero" | "out-of-domain" | "out-of-range" | "inexact"> => {
    const quotient = divideUnit(self.unit, that.unit)
    // With no unit asked, decimals of the base unit of the quotient's dimension: a rounding of the values alone, not
    // of the units they were written in (quantity-spec D55)
    const unit = rounding.unit ?? uncheckedUnit(quotient.dimension, 0)
    if (rounding.unit !== undefined) assertSameDimension(quotient, unit)
    checkMode(rounding.mode)
    const quantum = "quantum" in rounding ? rounding.quantum as QuantityImpl : undefined
    if (quantum !== undefined) assertSameDimension(quotient, quantum.unit)
    const scale = (rounding as Rounding).scale
    // the reasons in their order: a step outside the domain, then a zero divisor, then a scale past the range
    if (quantum === undefined ? !Number.isInteger(scale) : signDigits(quantum.digits) <= 0) return "out-of-domain"
    if (signDigits(that.digits) === 0) return "division-by-zero"
    // `(self / that) / quantum` rounded is `self / (that × quantum)` rounded: no quotient held on the way
    if (quantum !== undefined) {
      return timesQuantum(multipleCount(self, multiply(that, quantum) as QuantityImpl, rounding.mode), quantum, quantum)
    }
    if (!Number.isSafeInteger(scale)) return "out-of-range"
    inexact = false
    if (unit === undefined || unit === quotient) {
      const digits = divideShifted(self.digits, self.exponent - that.exponent + scale, that.digits, rounding.mode)
      return inexact ? "inexact" : unchecked(quotient, digits, -scale || 0)
    }
    // The exact quotient in the unit asked, rounded once: its factor over the quotient's moves into the digits
    const from = quotient as UnitImpl
    const to = unit as UnitImpl
    const k = self.exponent - that.exponent + from.exponent - to.exponent + scale
    const digits = divideShifted(
      multiplyDigits(self.digits, demote(from.numerator * to.denominator)),
      k,
      multiplyDigits(that.digits, demote(from.denominator * to.numerator)),
      rounding.mode
    )
    return inexact ? "inexact" : unchecked(unit, digits, -scale || 0)
  }
)

/**
 * Negates the amount of a quantity.
 *
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const negate: {
  <A extends Exponents, N extends string>(self: MultipleOf<A, N>): MultipleOf<A, N>
  <D extends Exponents>(self: Quantity<D>): Quantity<D>
} = ((self: QuantityImpl): Quantity => unchecked(self.unit, negateDigits(self.digits), self.exponent)) as never

/**
 * Returns the sign of a quantity's amount: `-1`, `0`, or `1`.
 *
 * @stability unstable
 * @category predicates
 * @since 0.1.0
 */
export const sign = (self: Quantity): -1 | 0 | 1 => signDigits((self as QuantityImpl).digits)

/**
 * Checks whether a quantity is zero.
 *
 * @stability unstable
 * @category predicates
 * @since 0.1.0
 */
export const isZero = (self: Quantity): boolean => sign(self) === 0

/**
 * Checks whether a quantity is greater than zero.
 *
 * @stability unstable
 * @category predicates
 * @since 0.1.0
 */
export const isPositive = (self: Quantity): boolean => sign(self) > 0

/**
 * Checks whether a quantity is less than zero.
 *
 * @stability unstable
 * @category predicates
 * @since 0.1.0
 */
export const isNegative = (self: Quantity): boolean => sign(self) < 0

/**
 * Returns the absolute value of a quantity, in its unit; a quantity that is
 * not negative is returned as is.
 *
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const abs: {
  <A extends Exponents, N extends string>(self: MultipleOf<A, N>): MultipleOf<A, N>
  <D extends Exponents>(self: Quantity<D>): Quantity<D>
} = ((self: Quantity): Quantity => sign(self) < 0 ? negate(self) : self) as never

/**
 * Multiplies a quantity by an integer known at compile time, exactly,
 * keeping its unit.
 *
 * **Details**
 *
 * Each kind of factor has its own function, so that each takes one type and
 * does no checks: `times` an integer literal, `timesBigInt` a `bigint`,
 * `timesBigDecimal` a decimal, and `timesNumber` a `number` known only at
 * runtime, which may be `NaN`, infinite or fractional.
 *
 * **Gotchas**
 *
 * Past what a quantity holds (an exponent past ±2^50, an exact result past
 * a million digits, a unit's factor past 65,536 bits) it throws
 * `QuantityError` with reason `"out-of-range"`: a total operation has no
 * outcome to give instead.
 *
 * **Example** (Twelve seats at 40 €)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const price = Quantity.make(BigDecimal.fromBigInt(40n), QuantityUnit.make(Dimension.make("EUR")))
 *
 * Quantity.format(Quantity.times(price, 12)) // => "480 EUR"
 * ```
 *
 * @see {@link timesNumber} for a number known only at runtime
 * @see {@link timesBigDecimal} for a decimal factor
 * @see {@link timesBigInt} for a bigint factor
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const times: {
  <const N extends number>(factor: N & Factor<N>): <S extends Quantity>(self: S) => Kept<S>
  <A extends Exponents, S extends string, const N extends number>(
    self: MultipleOf<A, S>,
    factor: N & Factor<N>
  ): MultipleOf<A, S>
  <D extends Exponents, const N extends number>(self: Quantity<D>, factor: N & Factor<N>): Quantity<D>
} = dual(
  2,
  (self: QuantityImpl, factor: number): Quantity => {
    if (!Number.isSafeInteger(factor)) {
      const message = `a quantity is multiplied by a safe integer, not ${factor}`
      // an integer past the safe integers is past the range; any other number is no count
      throw new QuantityError(Number.isInteger(factor) ? { message, reason: "out-of-range" } : { message })
    }
    return unchecked(self.unit, multiplyDigits(self.digits, factor), self.exponent)
  }
)

/**
 * Multiplies a quantity by a `bigint`, exactly, keeping its unit.
 *
 * **Example** (A large count)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const price = Quantity.make(BigDecimal.fromBigInt(2n), QuantityUnit.make(Dimension.make("EUR")))
 *
 * Quantity.format(Quantity.timesBigInt(price, 123456789012345678901n)) // => "246913578024691357802 EUR"
 * ```
 *
 * @see {@link times} for an integer literal
 * @see {@link timesBigDecimal} for a decimal factor
 * @see {@link timesNumber} for a number known only at runtime
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const timesBigInt: {
  (factor: bigint): <S extends Quantity>(self: S) => Kept<S>
  <A extends Exponents, N extends string>(self: MultipleOf<A, N>, factor: bigint): MultipleOf<A, N>
  <D extends Exponents>(self: Quantity<D>, factor: bigint): Quantity<D>
} = dual(
  2,
  (self: QuantityImpl, factor: bigint): Quantity =>
    unchecked(self.unit, multiplyDigits(self.digits, demote(factor)), self.exponent)
)

/**
 * Multiplies a quantity by a decimal, exactly, keeping its unit.
 *
 * **Example** (A rate of one and a half)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const hours = Quantity.make(BigDecimal.fromBigInt(8n), QuantityUnit.make(Dimension.make("h")))
 *
 * Quantity.format(Quantity.timesBigDecimal(hours, BigDecimal.fromStringUnsafe("1.5"))) // => "12 h"
 * ```
 *
 * @see {@link times} for an integer literal
 * @see {@link timesBigInt} for a bigint factor
 * @see {@link timesNumber} for a number known only at runtime
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const timesBigDecimal: {
  (factor: BigDecimal.BigDecimal): <D extends Exponents>(self: Quantity<D>) => Quantity<D>
  <D extends Exponents>(self: Quantity<D>, factor: BigDecimal.BigDecimal): Quantity<D>
} = dual(
  2,
  (self: QuantityImpl, factor: BigDecimal.BigDecimal): Quantity =>
    unchecked(self.unit, multiplyDigits(self.digits, demote(factor.value)), self.exponent - factor.scale)
)

/**
 * Multiplies a quantity by a `number` known only at runtime, exactly,
 * keeping its unit; `"out-of-domain"` when the number is `NaN` or infinite,
 * as no quantity is.
 *
 * **When to use**
 *
 * Use with a `number` read at runtime, such as a count from user input.
 *
 * **Gotchas**
 *
 * A fractional number is read through its shortest decimal form, so `0.1` is
 * one tenth; finding that form costs a conversion to text, many times the
 * cost of an integer factor. `timesBigDecimal` avoids it.
 *
 * **Example** (A factor read at runtime)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const price = Quantity.make(BigDecimal.fromBigInt(40n), QuantityUnit.make(Dimension.make("EUR")))
 * const seats: number = JSON.parse("12")
 *
 * const total = Quantity.timesNumber(price, seats)
 * Quantity.isDefined(total) && Quantity.format(total) // => "480 EUR"
 * Quantity.timesNumber(price, Number.NaN) // => "out-of-domain"
 * ```
 *
 * @see {@link times} for an integer literal
 * @see {@link timesBigInt} for a bigint factor
 * @see {@link timesBigDecimal} for a decimal factor
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const timesNumber: {
  (factor: number): <D extends Exponents>(self: Quantity<D>) => Outcome<Quantity<D>, "out-of-domain">
  <D extends Exponents>(self: Quantity<D>, factor: number): Outcome<Quantity<D>, "out-of-domain">
} = dual(2, (self: QuantityImpl, factor: number): Outcome<Quantity, "out-of-domain"> => {
  const e = readScalar(factor)
  return e === undefined
    ? "out-of-domain"
    : unchecked(self.unit, multiplyDigits(self.digits, scalarDigits), self.exponent + e)
})

/**
 * Divides two quantities of one dimension into a plain number, exactly: a
 * quantity of the dimensionless unit.
 *
 * **Details**
 *
 * Never rounds, and every ratio has a value: `1 m / 3 m` is a third, held as
 * the amount `1` in a unit of factor `1/3`, as `divide` holds its quotients.
 * A ratio with a finite decimal is a plain decimal of `one`. Returns
 * `"division-by-zero"` when `that` is zero, and `"out-of-range"` when the
 * reduced denominator passes the bound of a unit's factor.
 *
 * **Example** (A share of a budget)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const EUR = Dimension.make("EUR")
 * const spent = Quantity.make(BigDecimal.fromStringUnsafe("1.5"), QuantityUnit.make(EUR, 3))
 * const budget = Quantity.make(BigDecimal.fromBigInt(6000n), QuantityUnit.make(EUR))
 *
 * const share = Quantity.ratio(spent, budget)
 * Quantity.isDefined(share) && BigDecimal.format(share.amount) // => "0.25"
 *
 * // a third of the budget: exact, and its decimal only when asked for
 * const third = Quantity.ratio(Quantity.make(BigDecimal.fromBigInt(2000n), QuantityUnit.make(EUR)), budget)
 * const rounded = Quantity.isDefined(third) ? Quantity.convertRounded(third, QuantityUnit.one, { scale: 4, mode: "half-even" }) : third
 * Quantity.isDefined(rounded) && BigDecimal.format(rounded.amount) // => "0.3333"
 * ```
 *
 * @see {@link ratioRounded} to round the ratio explicitly
 * @see {@link isLessThan} for the runtime check of dimensions
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const ratio: Binary<"ratio"> = dual(2, (self: QuantityImpl, that: QuantityImpl) => {
  const unit = self.unit as UnitImpl
  const other = that.unit as UnitImpl
  if (
    unit === other || (unit.decimal && other.decimal && unit.dimension === other.dimension && unit.kind === other.kind)
  ) {
    const x = self.digits
    const y = that.digits
    if (signDigits(y) === 0) return "division-by-zero"
    const gap = self.exponent - (that.exponent + other.exponent - unit.exponent)
    const k = divideExactly(x, y)
    return k === undefined ? quotientIn(one, x, y, gap, true) : unchecked(one, quotientDigits, gap - k)
  }
  // The exponents' gap goes to the result's scale: aligning the amounts would cost its square in digits
  const gap = unalignedIn(self, that)
  if (signDigits(unalignedY) === 0) return "division-by-zero"
  const k = divideExactly(unalignedX, unalignedY)
  // A finite decimal: a plain decimal of `one`; else the reduced fraction, its denominator in the unit's factor
  return k === undefined ? quotientIn(one, unalignedX, unalignedY, gap, true) : unchecked(one, quotientDigits, gap - k)
})

/**
 * Divides an integer by an integer, rounded to a whole number by `mode`:
 * `round(x / y, mode)` over the rationals, exactly, whatever the size of
 * the integers. Returns `"division-by-zero"` when `y` is zero, and
 * `"inexact"` when the mode is `"unnecessary"` and the quotient is not whole.
 *
 * **Details**
 *
 * The mode rounds the true quotient, whatever the operands' signs: `7 ÷ -2`
 * is `-3` to zero, `-4` half from zero and floor (quantity-spec D92). It is
 * `divideRounded` of two values of one unit to 0 decimals, on integers: for
 * code that divides integers, such as a compiler's runtime, with no quantity
 * built. It never throws.
 *
 * **Example** (Integers past 2^53, either sign, exactly)
 *
 * ```ts import.meta.vitest
 * import { Quantity } from "@lescommitters/effect-quantity"
 *
 * Quantity.divideIntegers(7n, 2n, "half-even") // => 4n
 * Quantity.divideIntegers(7n, -2n, "to-zero") // => -3n
 * Quantity.divideIntegers(9007199254740993n, 2n, "half-even") // => 4503599627370496n
 * Quantity.divideIntegers(7n, 2n, "unnecessary") // => "inexact"
 * Quantity.divideIntegers(7n, 0n, "floor") // => "division-by-zero"
 * ```
 *
 * @see {@link divideRounded} for quantities
 * @stability unstable
 * @category math
 * @since 0.9.0
 */
export const divideIntegers: {
  <M extends RoundingMode>(y: bigint, mode: M): (x: bigint) => Outcome<bigint, "division-by-zero" | InexactBy<M>>
  <M extends RoundingMode>(x: bigint, y: bigint, mode: M): Outcome<bigint, "division-by-zero" | InexactBy<M>>
} = dual(3, (x: bigint, y: bigint, mode: RoundingMode): Outcome<bigint, "division-by-zero" | "inexact"> => {
  if (y === BigInt(0)) return "division-by-zero"
  inexact = false
  const q = toBigInt(divideDigits(x, y, mode))
  return inexact ? "inexact" : q
})

/**
 * Divides two quantities of one dimension into a plain number with `scale`
 * decimal places, rounded by `mode`. Returns `"out-of-domain"` for a scale
 * that is not a whole number, `"division-by-zero"` when `that` is zero, and
 * `"out-of-range"` for a scale past the safe integers. With `{ quantum, mode }`,
 * `quantum` a positive number, the multiple of it the mode chooses (to the
 * quarter: `0.25`).
 *
 * @see {@link ratio} for the exact ratio
 * @see {@link isLessThan} for the runtime check of dimensions
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const ratioRounded: {
  <B extends Exponents, M extends RoundingMode, T>(
    that: Quantity<B> & T,
    rounding: Rounding<M> | NumberRounding<M>
  ): <A extends Exponents, S>(
    self: Quantity<A> & S & SameAs<B, A> & KindsMeet<T, S>
  ) => Outcome<BigDecimal.BigDecimal, "division-by-zero" | "out-of-domain" | "out-of-range" | InexactBy<M>>
  <A extends Exponents, B extends Exponents, M extends RoundingMode, S, T>(
    self: Quantity<A> & S,
    that: Quantity<B> & T & SameAs<A, B> & KindsMeet<S, T>,
    rounding: Rounding<M> | NumberRounding<M>
  ): Outcome<BigDecimal.BigDecimal, "division-by-zero" | "out-of-domain" | "out-of-range" | InexactBy<M>>
  <A extends Exponents, B extends Exponents, M extends RoundingMode, S, T>(
    self: Quantity<A> & S & SameAs<B, A> & KindsMeet<T, S>,
    that: Quantity<B> & T,
    rounding: Rounding<M> | NumberRounding<M>
  ): Outcome<BigDecimal.BigDecimal, "division-by-zero" | "out-of-domain" | "out-of-range" | InexactBy<M>>
} = dual(
  3,
  (
    self: QuantityImpl,
    that: QuantityImpl,
    rounding: Rounding | NumberRounding
  ): Outcome<BigDecimal.BigDecimal, "division-by-zero" | "out-of-domain" | "out-of-range" | "inexact"> => {
    const scale = (rounding as Rounding).scale
    const gap = unalignedIn(self, that)
    checkMode(rounding.mode)
    const step = "quantum" in rounding ? rounding.quantum : undefined
    if (step === undefined ? !Number.isInteger(scale) : !BigDecimal.isPositive(step)) return "out-of-domain"
    if (signDigits(unalignedY) === 0) return "division-by-zero"
    if (step !== undefined) {
      // `(self / that) / step` rounded is `self / (that × step)` rounded
      const n = multipleCount(self, multiply(that, make(step, one)) as QuantityImpl, rounding.mode)
      return inexact ? "inexact" : BigDecimal.make(toBigInt(n) * step.value, step.scale)
    }
    if (!Number.isSafeInteger(scale)) return "out-of-range"
    inexact = false
    const digits = divideShifted(unalignedX, gap + scale, unalignedY, rounding.mode)
    return inexact ? "inexact" : BigDecimal.make(toBigInt(digits), scale)
  }
)

// The quotient and the remainder by a convention, typed without the compile-time dimension check (checked at runtime)
const quotientAndRemainder = (
  self: QuantityImpl,
  that: QuantityImpl,
  options?: DivisionOptions
): Outcome<readonly [bigint, Quantity], "division-by-zero"> => {
  const convention = options?.convention ?? "floored"
  if (convention !== "floored" && convention !== "truncated" && convention !== "euclidean") {
    throw new QuantityError({ message: `no remainder convention ${String(convention)}` })
  }
  const e = alignIn(self, that)
  const x = alignedX
  const y = alignedY
  if (signDigits(y) === 0) return "division-by-zero"
  let q = toBigInt(divideDigits(x, y, "to-zero"))
  let r = toBigInt(addDigits(x, negateDigits(multiplyDigits(demote(q), y))))
  const divisor = toBigInt(y)
  const zero = BigInt(0)
  const one = BigInt(1)
  // The truncated remainder has the dividend's sign: moved by one divisor where the convention asks another sign
  if (r !== zero) {
    if (convention === "floored" && (r < zero) === (divisor > zero)) {
      q -= one
      r += divisor
    } else if (convention === "euclidean" && r < zero) {
      if (divisor > zero) {
        q -= one
        r += divisor
      } else {
        q += one
        r -= divisor
      }
    }
  }
  return [q, unchecked(alignedUnit, demote(r), e)] as const
}

/**
 * Divides a quantity by another of the same dimension into a whole quotient
 * and a remainder, without rounding.
 *
 * **Details**
 *
 * Always `self = quotient × that + remainder`, the remainder smaller than
 * `that` in magnitude, written in the unit a sum of the two would be
 * (`self`'s when `that` converts into it exactly). Its sign is the
 * `convention`'s: `"floored"` (the default) the quotient is rounded down and
 * the remainder has the sign of `that`, as Knuth's `x mod y`; `"euclidean"`
 * the remainder is never negative; `"truncated"` the quotient is truncated
 * toward zero and the remainder has the sign of `self` (`-7 m` by `2 m` is
 * `-4` and `1 m`, `-3` and `-1 m`, `-4` and `1 m`). Returns
 * `"division-by-zero"` when `that` is zero.
 *
 * **Example** (How many 5 € vouchers in 23 €)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const EUR = QuantityUnit.make(Dimension.make("EUR"))
 * const result = Quantity.divideAndRemainder(
 *   Quantity.make(BigDecimal.fromBigInt(23n), EUR),
 *   Quantity.make(BigDecimal.fromBigInt(5n), EUR)
 * )
 *
 * Quantity.isDefined(result) && [result[0], Quantity.format(result[1])] // => [4n, "3 EUR"]
 * ```
 *
 * @see {@link isLessThan} for the runtime check of dimensions
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const divideAndRemainder: WithConvention<"quotient"> = dual(
  (args) => isQuantity(args[1]),
  quotientAndRemainder
)

/**
 * Splits a quantity into whole amounts of decreasing units and an exact
 * rest in the last: `90 min` in hours and minutes is `1 h` and `30 min`,
 * `70 in` in feet and inches `5 ft` and `10 in`. `"out-of-domain"` when the
 * units do not decrease, `"non-terminating"` when the rest has no finite
 * decimal in the last unit.
 *
 * **Details**
 *
 * Every part has the sign of the quantity, and the parts sum back to it
 * exactly. A codec reading `compound` amounts reads the parts written one
 * after the other.
 *
 * **Example** (A duration in hours and minutes)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Quantity, QuantitySI } from "@lescommitters/effect-quantity"
 *
 * const { h, min, s } = QuantitySI.units
 * const time = Quantity.make(BigDecimal.fromBigInt(5430n), s)
 *
 * const parts = Quantity.decompose(time, [h, min, s])
 * Quantity.isDefined(parts) && parts.map((p) => p.amount.value) // => [1n, 30n, 30n]
 * ```
 *
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const decompose: {
  <B extends Exponents>(
    units: readonly [Unit<B>, ...Array<Unit<B>>]
  ): <A extends Exponents>(
    self: Quantity<A> & SameAs<B, A>
  ) => Outcome<[Quantity<A>, ...Array<Quantity<A>>], "out-of-domain" | "non-terminating">
  <A extends Exponents, B extends Exponents>(
    self: Quantity<A> & SameAs<B, A>,
    units: readonly [Unit<B>, ...Array<Unit<B>>]
  ): Outcome<[Quantity<A>, ...Array<Quantity<A>>], "out-of-domain" | "non-terminating">
} = dual(
  2,
  (self: QuantityImpl, units: ReadonlyArray<Unit>): Outcome<Array<Quantity>, "out-of-domain" | "non-terminating"> => {
    // A mismatch of dimensions is refused before any other reason, whichever unit it is in
    for (const unit of units) assertSameDimension(self.unit, unit)
    const parts: Array<Quantity> = []
    let rest: QuantityImpl = self
    for (let i = 0; i < units.length; i++) {
      const unit = units[i]
      const oneOf = unchecked(unit, 1, 0) as QuantityImpl
      if (i > 0 && compareValues(unchecked(units[i - 1], 1, 0) as QuantityImpl, oneOf) <= 0) return "out-of-domain"
      if (i === units.length - 1) {
        const e = convertDigits(rest.digits, rest.exponent, rest.unit as UnitImpl, unit as UnitImpl)
        if (e === undefined) return "non-terminating"
        // each part keeps the value's kind, as a conversion does
        parts.push(unchecked(kept(unit, self.unit), convertedDigits, e))
      } else {
        const e = alignIn(rest, oneOf)
        const whole = divideDigits(alignedX, alignedY, "to-zero")
        const restUnit = alignedUnit
        parts.push(unchecked(kept(unit, self.unit), whole, 0))
        rest = unchecked(
          restUnit,
          addDigits(alignedX, negateDigits(multiplyDigits(whole, alignedY))),
          e
        ) as QuantityImpl
      }
    }
    return parts
  }
)

/**
 * The remainder of the division of a quantity by another of the same
 * dimension, in the unit of the finer, with the sign its `convention` gives
 * (the divisor's by default, as Knuth's `x mod y`: `-7 m` mod `2 m` is
 * `1 m`; see `divideAndRemainder`); `"division-by-zero"` when the divisor is
 * zero.
 *
 * **Example** (What is left after whole boxes)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const kg = QuantityUnit.make(Dimension.make("kg"))
 * const stock = Quantity.make(BigDecimal.fromStringUnsafe("17.5"), kg)
 * const box = Quantity.make(BigDecimal.fromBigInt(4n), kg)
 *
 * const rest = Quantity.remainder(stock, box)
 * Quantity.isDefined(rest) && Quantity.format(rest) // => "1.5 kg"
 * ```
 *
 * @see {@link divideAndRemainder} for the quotient too
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const remainder: WithConvention<"remainder"> = dual(
  (args) => isQuantity(args[1]),
  (self: QuantityImpl, that: QuantityImpl, options?: DivisionOptions) => {
    const result = quotientAndRemainder(self, that, options)
    return typeof result === "string" ? result : result[1]
  }
)

/**
 * Rounds a quantity to a multiple of a quantum of the same dimension, by an
 * explicit mode, keeping its unit.
 *
 * **When to use**
 *
 * Use to round to the cent, to 5 cents for cash, or to a 15-minute billing
 * step: the quantum is the step, in any unit of the dimension.
 *
 * **Gotchas**
 *
 * The mode is required: no rounding happens implicitly. Returns
 * `"out-of-domain"` when the quantum is not positive.
 *
 * **Example** (Rounding to the cent)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const EUR = QuantityUnit.make(Dimension.make("EUR"))
 * const cent = Quantity.make(BigDecimal.fromStringUnsafe("0.01"), EUR)
 * const price = Quantity.make(BigDecimal.fromStringUnsafe("2.345"), EUR)
 *
 * const rounded = Quantity.round(price, { quantum: cent, mode: "half-even" })
 * Quantity.isDefined(rounded) && Quantity.format(rounded) // => "2.34 EUR"
 * ```
 *
 * @see {@link isLessThan} for the runtime check of dimensions
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const round: RoundToStep & WithMode<"round", "rounded"> = dual(
  2,
  (self: QuantityImpl, options: { readonly quantum: Quantity; readonly mode: RoundingMode }) =>
    roundTo(self, options.quantum as QuantityImpl, options.mode)
)

// `self` rounded by `mode` to a multiple of `quantum`, in the finer of their units
const roundTo = (
  self: QuantityImpl,
  quantum: QuantityImpl,
  mode: RoundingMode
): Outcome<Quantity, "out-of-domain" | "inexact"> => {
  if (
    self.unit === quantum.unit &&
    quantum.digits === 1 &&
    typeof self.digits === "number"
  ) {
    checkMode(mode)
    const diff = quantum.exponent - self.exponent
    if (diff <= 0) return self
    if (diff <= 15) {
      const p = powersOfTen[diff]
      inexact = false
      const q = divideDigits(self.digits, p, mode)
      return inexact ? "inexact" : unchecked(self.unit, q, quantum.exponent)
    }
  }
  const e = alignQuantum(self, quantum)
  if (e === undefined) return "out-of-domain"
  const step = alignedY
  checkMode(mode)
  inexact = false
  const digits = divideDigits(alignedX, step, mode)
  return inexact ? "inexact" : unchecked(alignedUnit, multiplyDigits(digits, step), e)
}

/**
 * Names a step: a positive quantity whose multiples are marked in types,
 * `MultipleOf<D, N>`. Rounding to the step gives one, `isMultipleOf` checks a
 * value from outside, and the operations that keep multiples of one step keep
 * the mark. The name is a string literal, as a brand's; the step is the
 * quantity itself at runtime.
 *
 * **When to use**
 *
 * Use to state in a type that an amount is a whole number of a step: an
 * amount payable in cash (0.05 CHF), a slot of a schedule (5 minutes), a
 * pack size, a dose increment.
 *
 * **Example** (Cash amounts, to the nickel)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const CHF = QuantityUnit.make(Dimension.make("CHF"))
 * const chf = (amount: string) => Quantity.make(BigDecimal.fromStringUnsafe(amount), CHF)
 * const Nickel = Quantity.step("Nickel", chf("0.05"))
 * type Cash = Quantity.MultipleOf<{ readonly CHF: 1 }, "Nickel">
 *
 * const payable: Cash = Quantity.round(chf("12.34"), { quantum: Nickel, mode: "half-even" })
 * Quantity.format(payable) // => "12.35 CHF"
 * Quantity.format(Quantity.sum(payable, payable)) // => "24.7 CHF"
 * Quantity.isMultipleOf(chf("1.03"), Nickel) // => false
 * ```
 *
 * **Gotchas**
 *
 * A quantum that is not positive is no step: it throws `QuantityError`, a
 * defect, as a step is a constant of the program.
 *
 * @see {@link MultipleOf} for what the mark means
 * @stability unstable
 * @category constructors
 * @since 0.4.2
 */
export const step = <const N extends string, D extends Exponents>(
  name: N & StepName<N>,
  quantum: Quantity<D> & SameAs<D, D>
): Step<D, N> => {
  if (sign(quantum) <= 0) {
    throw new QuantityError({ message: `the step ${name} is a positive quantity, not ${format(quantum)}` })
  }
  return quantum as unknown as Step<D, N>
}

/**
 * Checks whether a quantity is a multiple of a quantum of its dimension, a
 * whole number of it, whatever their units (quantity-spec D85): zero is a
 * multiple of every quantum. With a step, a guard: the quantity is then a
 * `MultipleOf` it. With another quantum, `"out-of-domain"` when the quantum
 * is not positive.
 *
 * **Example** (Amounts read from outside)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const min = QuantityUnit.make(Dimension.make("min"))
 * const minutes = (n: bigint) => Quantity.make(BigDecimal.fromBigInt(n), min)
 * const Slot = Quantity.step("Slot", minutes(15n))
 *
 * Quantity.isMultipleOf(minutes(45n), Slot) // => true
 * Quantity.isMultipleOf(minutes(50n), Slot) // => false
 * Quantity.isMultipleOf(minutes(50n), minutes(0n)) // => "out-of-domain"
 * ```
 *
 * @see {@link step} for naming a step
 * @see {@link round} for rounding to one
 * @stability unstable
 * @category predicates
 * @since 0.4.2
 */
export const isMultipleOf: {
  <A extends Exponents, N extends string>(step: Step<A, N>): (self: Quantity<A>) => self is MultipleOf<A, N>
  <A extends Exponents, N extends string>(self: Quantity<NoInfer<A>>, step: Step<A, N>): self is MultipleOf<A, N>
  <B extends Exponents, T>(
    quantum: Quantity<B> & T
  ): <A extends Exponents, S>(
    self: Quantity<A> & S & SameAs<B, A> & KindsMeet<T, S>
  ) => Outcome<boolean, "out-of-domain">
  <A extends Exponents, B extends Exponents, S, T>(
    self: Quantity<A> & S,
    quantum: Quantity<B> & T & SameAs<A, B> & KindsMeet<S, T>
  ): Outcome<boolean, "out-of-domain">
} = dual(2, (self: QuantityImpl, quantum: QuantityImpl): Outcome<boolean, "out-of-domain"> => {
  const rounded = roundTo(self, quantum, "unnecessary")
  return rounded === "out-of-domain" ? rounded : rounded !== "inexact"
}) as never

const roundBy = (mode: BigDecimal.RoundingMode) =>
(
  self: QuantityImpl,
  quantum: QuantityImpl
): Outcome<Quantity, "out-of-domain"> => {
  const e = alignQuantum(self, quantum)
  if (e === undefined) return "out-of-domain"
  const step = alignedY
  return unchecked(alignedUnit, multiplyDigits(divideDigits(alignedX, step, mode), step), e)
}

/**
 * Rounds a quantity down to a multiple of a quantum of the same dimension,
 * toward negative infinity, keeping its unit; `"out-of-domain"` when the quantum is not
 * positive.
 *
 * **Example** (Whole hours worked)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const h = QuantityUnit.make(Dimension.make("h"))
 * const hour = Quantity.make(BigDecimal.fromBigInt(1n), h)
 *
 * const worked = Quantity.make(BigDecimal.fromStringUnsafe("7.8"), h)
 * const billed = Quantity.floor(worked, hour)
 * Quantity.isDefined(billed) && Quantity.format(billed) // => "7 h"
 * ```
 *
 * @see {@link round} for any rounding mode
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const floor: ToStep & Binary<"rounded"> = dual(2, roundBy("floor"))

/**
 * Rounds a quantity up to a multiple of a quantum of the same dimension,
 * toward positive infinity, keeping its unit; `"out-of-domain"` when the quantum is not
 * positive.
 *
 * **Example** (Billing started quarters of an hour)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const min = QuantityUnit.make(Dimension.make("min"))
 * const quarter = Quantity.make(BigDecimal.fromBigInt(15n), min)
 *
 * const call = Quantity.make(BigDecimal.fromBigInt(31n), min)
 * const billed = Quantity.ceil(call, quarter)
 * Quantity.isDefined(billed) && Quantity.format(billed) // => "45 min"
 * ```
 *
 * @see {@link round} for any rounding mode
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const ceil: ToStep & Binary<"rounded"> = dual(2, roundBy("ceil"))

/**
 * Rounds a quantity toward zero to a multiple of a quantum of the same
 * dimension, keeping its unit; `"out-of-domain"` when the quantum is not
 * positive.
 *
 * **Example** (Dropping fractions of a cent)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const EUR = QuantityUnit.make(Dimension.make("EUR"))
 * const cent = Quantity.make(BigDecimal.fromStringUnsafe("0.01"), EUR)
 *
 * const refund = Quantity.make(BigDecimal.fromStringUnsafe("-2.349"), EUR)
 * const truncated = Quantity.truncate(refund, cent)
 * Quantity.isDefined(truncated) && Quantity.format(truncated) // => "-2.34 EUR"
 * ```
 *
 * @see {@link round} for any rounding mode
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const truncate: ToStep & Binary<"rounded"> = dual(2, roundBy("to-zero"))

// Shares `self`, a whole number of quanta, by integer ratios (largest remainder method)
const allocateIn = (
  self: QuantityImpl,
  ratios: ReadonlyArray<number | bigint>,
  quantum: QuantityImpl
): Outcome<Array<Quantity>, "out-of-domain"> => {
  const e = alignQuantum(self, quantum)
  if (e === undefined) return "out-of-domain"
  const unit = alignedUnit
  const x = alignedX
  const step = alignedY
  const units = divideDigits(x, step, "to-zero")
  if (compareDigits(multiplyDigits(units, step), x) !== 0) return "out-of-domain"
  const n = ratios.length
  const weights: Array<Digits> = new Array(n)
  let total: Digits = 0
  for (let i = 0; i < n; i++) {
    const r = ratios[i]
    if (typeof r === "bigint" ? r < BigInt(0) : !(Number.isSafeInteger(r) && r >= 0)) return "out-of-domain"
    weights[i] = typeof r === "bigint" ? demote(r) : r + 0
    total = addDigits(total, weights[i])
  }
  // Weights that are all zero (or none) distribute nothing: outside the domain
  if (signDigits(total) === 0) return "out-of-domain"
  const negative = signDigits(units) < 0
  const size = negative ? negateDigits(units) : units
  const shares: Array<Digits> = new Array(n)
  const rests: Array<Digits> = new Array(n)
  let left: Digits = size
  // A total of safe integers is a sum of them: every weight is one then
  let largest = 0
  if (typeof total === "number") {
    for (let i = 0; i < n; i++) if ((weights[i] as number) > largest) largest = weights[i] as number
  }
  if (typeof size === "number" && typeof total === "number" && Number.isSafeInteger(size * largest)) {
    // Every product a safe integer: shares and remainders in doubles (zero BigInt / given-array fast path)
    let rest = size
    for (let i = 0; i < n; i++) {
      const exact = size * (weights[i] as number)
      const share = Math.floor(exact / total)
      shares[i] = share
      rests[i] = exact - share * total
      rest -= share
    }
    if (rest > 0) {
      if (rest === 1) {
        let best = 0
        let bestRem = rests[0] as number
        for (let i = 1; i < n; i++) {
          const r = rests[i] as number
          if (r > bestRem) {
            bestRem = r
            best = i
          }
        }
        shares[best] = (shares[best] as number) + 1
      } else if (rest === n - 1) {
        let worst = 0
        let worstRem = rests[0] as number
        for (let i = 1; i < n; i++) {
          const r = rests[i] as number
          if (r <= worstRem) {
            worstRem = r
            worst = i
          }
        }
        for (let i = 0; i < n; i++) {
          if (i !== worst) shares[i] = (shares[i] as number) + 1
        }
      } else if (rest <= 8) {
        const given: Array<boolean> = new Array(n).fill(false)
        for (let k = 0; k < rest; k++) {
          let best = -1
          for (let i = 0; i < n; i++) {
            if (!given[i] && (best === -1 || (rests[i] as number) > (rests[best] as number))) best = i
          }
          given[best] = true
          shares[best] = (shares[best] as number) + 1
        }
      } else {
        const order = Array.from({ length: n }, (_, i) => i).sort((i, j) =>
          ((rests[j] as number) - (rests[i] as number)) || i - j
        )
        for (let k = 0; k < rest; k++) shares[order[k]] = (shares[order[k]] as number) + 1
      }
    }
    const parts: Array<Quantity> = new Array(n)
    if (step === 1) {
      for (let i = 0; i < n; i++) {
        const s = shares[i] as number
        parts[i] = unchecked(unit, negative ? (s === 0 ? 0 : -s) : s, e)
      }
    } else {
      for (let i = 0; i < n; i++) {
        const s = shares[i] as number
        parts[i] = unchecked(unit, multiplyDigits(negative ? -s : s, step), e)
      }
    }
    return parts
  } else {
    for (let i = 0; i < n; i++) {
      const exact = multiplyDigits(size, weights[i])
      shares[i] = divideDigits(exact, total, "to-zero")
      rests[i] = addDigits(exact, negateDigits(multiplyDigits(shares[i], total)))
      left = addDigits(left, negateDigits(shares[i]))
    }
  }
  // Fewer quanta are left than parts: one more to each of the largest remainders, ties to the first
  const extra = Number(left)
  if (extra > 0) {
    if (extra <= 8) {
      // A few: each the first of the largest remainders not yet given one
      const given: Array<boolean> = new Array(n).fill(false)
      for (let k = 0; k < extra; k++) {
        let best = -1
        for (let i = 0; i < n; i++) {
          if (!given[i] && (best === -1 || compareDigits(rests[i], rests[best]) > 0)) best = i
        }
        given[best] = true
        shares[best] = addDigits(shares[best], 1)
      }
    } else {
      const order = Array.from({ length: n }, (_, i) => i).sort((i, j) => compareDigits(rests[j], rests[i]) || i - j)
      for (let k = 0; k < extra; k++) shares[order[k]] = addDigits(shares[order[k]], 1)
    }
  }
  const parts: Array<Quantity> = new Array(n)
  for (let i = 0; i < n; i++) {
    parts[i] = unchecked(unit, multiplyDigits(negative ? negateDigits(shares[i]) : shares[i], step), e)
  }
  return parts
}

/**
 * Shares a quantity by integer ratios into parts that are whole numbers of a
 * quantum and sum back to it exactly.
 *
 * **When to use**
 *
 * Use to split a cost pro rata (by seats, by days, by percentages written as
 * integers) without losing or creating a cent.
 *
 * **Details**
 *
 * Each part gets the quanta of its share rounded down; the quanta left over
 * go one each to the parts with the largest remainders, ties to the first.
 * Parts are written in `self`'s unit and have its sign. No other rounding
 * happens.
 *
 * **Gotchas**
 *
 * Returns `"out-of-domain"` when the quantum is not positive, when `self` is
 * not a whole number of quanta (`round` it first), or when a ratio is not a
 * non-negative integer, or when the ratios sum to zero (none, or all zero:
 * they distribute nothing).
 *
 * **Example** (Sharing 100 € in 3 : 2 : 1, to the cent)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const EUR = QuantityUnit.make(Dimension.make("EUR"))
 * const cent = Quantity.make(BigDecimal.fromStringUnsafe("0.01"), EUR)
 * const total = Quantity.make(BigDecimal.fromBigInt(100n), EUR)
 *
 * const shares = Quantity.allocate(total, { ratios: [3, 2, 1], quantum: cent })
 * Quantity.isDefined(shares) && shares.map(Quantity.format) // => ["50 EUR", "33.33 EUR", "16.67 EUR"]
 * ```
 *
 * @see {@link split} for equal parts
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const allocate: WithOptions<"allocate", "allocated"> = dual(
  2,
  (self: QuantityImpl, options: { readonly ratios: ReadonlyArray<number | bigint>; readonly quantum: Quantity }) =>
    allocateIn(self, options.ratios, options.quantum as QuantityImpl)
)

// The most parts `split` makes: one quantity per part, so past it the result alone would exhaust memory
const maximumParts = 1_000_000

/**
 * Splits a quantity into equal parts that are whole numbers of a quantum and
 * sum back to it exactly; the first parts take the quanta left over.
 *
 * **Example** (100 € in three)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const EUR = QuantityUnit.make(Dimension.make("EUR"))
 * const cent = Quantity.make(BigDecimal.fromStringUnsafe("0.01"), EUR)
 * const total = Quantity.make(BigDecimal.fromBigInt(100n), EUR)
 *
 * const parts = Quantity.split(total, { parts: 3, quantum: cent })
 * Quantity.isDefined(parts) && parts.map(Quantity.format) // => ["33.34 EUR", "33.33 EUR", "33.33 EUR"]
 * ```
 *
 * @see {@link allocate} for the details and the errors
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const split: WithOptions<"split", "allocated"> = dual(
  2,
  (self: QuantityImpl, options: { readonly parts: number; readonly quantum: Quantity }) => {
    const parts = options.parts
    if (!Number.isSafeInteger(parts) || parts < 1 || parts > maximumParts) return "out-of-domain"
    return allocateIn(self, new Array<number>(parts).fill(1), options.quantum as QuantityImpl)
  }
)

/**
 * Cuts a quantity into consecutive bands at increasing breakpoints of the
 * same dimension, as in tiered pricing or tax brackets.
 *
 * **Details**
 *
 * With breakpoints `b1 < b2 < … < bn`, the bands are `[0, b1]`, `[b1, b2]`,
 * …, and above `bn`: the result has `n + 1` parts, each filled only once the
 * previous ones are full, summing back to `self` exactly. A negative quantity
 * fills the same bands with negative parts. Parts are written in `self`'s
 * unit. No rounding happens.
 *
 * **Gotchas**
 *
 * Returns `"out-of-domain"` when the breakpoints are not positive and
 * strictly increasing.
 *
 * **Example** (Brackets at 10 000 € and 20 000 €)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const EUR = QuantityUnit.make(Dimension.make("EUR"))
 * const euros = (n: bigint) => Quantity.make(BigDecimal.fromBigInt(n), EUR)
 *
 * const bands = Quantity.partition(euros(25000n), { breakpoints: [euros(10000n), euros(20000n)] })
 * Quantity.isDefined(bands) && bands.map(Quantity.format) // => ["10000 EUR", "10000 EUR", "5000 EUR"]
 * ```
 *
 * @see {@link isLessThan} for the runtime check of dimensions
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const partition: WithOptions<"partition", "partitioned"> = dual(
  2,
  (
    self: QuantityImpl,
    options: { readonly breakpoints: ReadonlyArray<Quantity> }
  ): Outcome<Array<Quantity>, "out-of-domain"> => {
    const unit = self.unit
    const negative = sign(self) < 0
    const x = (negative ? negate(self) : self) as QuantityImpl
    const zero = unchecked(unit, 0, 0) as QuantityImpl
    // Within one dimension: the smaller, the larger, the difference
    const low = (a: QuantityImpl, b: QuantityImpl) => compareSame(a, b) <= 0 ? a : b
    const high = (a: QuantityImpl, b: QuantityImpl) => compareSame(a, b) >= 0 ? a : b
    const minus = (a: QuantityImpl, b: QuantityImpl) => add(a, b, true) as QuantityImpl
    const parts: Array<Quantity> = []
    let lower = zero
    // A mismatch of dimensions is refused before any other reason, whichever breakpoint it is in
    for (const breakpoint of options.breakpoints) assertSameDimension(breakpoint.unit, unit)
    for (const breakpoint of options.breakpoints as ReadonlyArray<QuantityImpl>) {
      // In `self`'s unit when exact, so the bands share it
      const e = convertDigits(breakpoint.digits, breakpoint.exponent, breakpoint.unit as UnitImpl, unit as UnitImpl)
      const upper = e === undefined ? breakpoint : unchecked(unit, convertedDigits, e) as QuantityImpl
      if (compareValues(upper, lower) <= 0) return "out-of-domain"
      parts.push(high(minus(low(x, upper), lower), zero))
      lower = upper
    }
    parts.push(high(minus(x, lower), zero))
    return negative ? parts.map(negate) : parts
  }
)

/**
 * Scales a quantity by `part / whole` and rounds the result once, to a
 * multiple of a quantum, by an explicit mode; the unit is kept.
 *
 * **When to use**
 *
 * Use to charge a monthly price for some of its days: computing
 * `self × part / whole` before rounding avoids rounding twice.
 *
 * **Gotchas**
 *
 * Returns `"division-by-zero"` when `whole` is zero, and `"out-of-domain"`
 * when the quantum is not positive or `part` or `whole` is not a finite
 * number.
 *
 * **Example** (Ten days of a 30 € month of 31 days)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const EUR = QuantityUnit.make(Dimension.make("EUR"))
 * const monthly = Quantity.make(BigDecimal.fromBigInt(30n), EUR)
 * const cent = Quantity.make(BigDecimal.fromStringUnsafe("0.01"), EUR)
 *
 * const tenDays = Quantity.prorate(monthly, { part: 10, whole: 31, quantum: cent, mode: "half-even" })
 * Quantity.isDefined(tenDays) && Quantity.format(tenDays) // => "9.68 EUR"
 * ```
 *
 * @see {@link isLessThan} for the runtime check of dimensions
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const prorate: WithMode<"prorate", "prorated"> = dual(
  2,
  (
    self: QuantityImpl,
    options: {
      readonly part: Scalar
      readonly whole: Scalar
      readonly quantum: Quantity
      readonly mode: RoundingMode
    }
  ): Outcome<Quantity, "division-by-zero" | "out-of-domain" | "inexact"> => {
    // The reasons in their order: a mismatch of dimensions, a parameter outside the domain, a zero whole
    const e = alignQuantum(self, options.quantum as QuantityImpl)
    const x = alignedX
    const step = alignedY
    const unit = alignedUnit
    const pe = readScalar(options.part)
    const pd = scalarDigits
    const we = readScalar(options.whole)
    const wd = scalarDigits
    if (e === undefined || pe === undefined || we === undefined) return "out-of-domain"
    if (signDigits(wd) === 0) return "division-by-zero"
    checkMode(options.mode)
    inexact = false
    const k = divideShifted(multiplyDigits(x, pd), pe - we, multiplyDigits(step, wd), options.mode)
    return inexact ? "inexact" : unchecked(unit, multiplyDigits(k, step), e)
  }
)

/**
 * Reducer that multiplies quantities, starting from `1` in the unit `one`.
 *
 * **Details**
 *
 * The dimension of the product depends on the values, so it is known only
 * at runtime.
 *
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const ReducerMultiply: Reducer.Reducer<Quantity> = Reducer.make<Quantity>(
  (self, that) => multiply(self, that),
  unchecked(one, 1, 0),
  // Accumulates in locals: one quantity is allocated for the whole collection
  (collection) => {
    let unit: Unit = one
    let digits: Digits = 1
    let exponent = 0
    const values = Array.isArray(collection) ? collection : Array.from(collection)
    for (let i = 0; i < values.length; i++) {
      const q = values[i] as QuantityImpl
      unit = multiplyUnit(unit, q.unit)
      digits = multiplyDigits(digits, q.digits)
      exponent += q.exponent
    }
    return unchecked(unit, digits, exponent)
  }
)

/**
 * Creates a reducer that adds quantities of one dimension, starting from `0`
 * in the given unit; `combineAll` returns the total in that unit.
 *
 * **Gotchas**
 *
 * Combining a value of another dimension, which only untyped code can pass,
 * is a defect.
 *
 * **Example** (Totalling prices)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const EUR = QuantityUnit.make(Dimension.make("EUR"))
 * const prices = [1n, 2n, 3n].map((n) => Quantity.make(BigDecimal.fromBigInt(n), EUR))
 *
 * Quantity.format(Quantity.makeReducerSum(EUR).combineAll(prices)) // => "6 EUR"
 * ```
 *
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const makeReducerSum = <D extends Exponents>(unit: Unit<D>): Reducer.Reducer<Quantity<D>> =>
  Reducer.make<Quantity<D>>(
    (self, that) => add(self as unknown as QuantityImpl, that as unknown as QuantityImpl, false) as Quantity<D>,
    unchecked(unit, 0, 0),
    // Accumulates in locals: one quantity is allocated for the whole collection
    (collection) => {
      const values = (Array.isArray(collection) ? collection : Array.from(collection)) as ReadonlyArray<QuantityImpl>
      try {
        return sumInto(unit, values)
      } catch (error) {
        // Refused for amounts too far apart: summed again by clusters of nearby exponents, the clusters that cancel
        // left out, so the sum is refused only when its exact value is too wide to hold, in any order of the terms
        if (!isQuantityError(error) || values.length < 3) throw error
        return sumByClusters(unit, values)
      }
    }
  )

// The exponent of a quantity's amount in its dimension's base unit, near enough to cluster amounts by
const magnitudeOf = (q: QuantityImpl): number => q.exponent + q.unit.exponent

// A sum taken cluster by cluster: amounts sorted by exponent, a new cluster wherever two are further apart than an
// exact sum aligns; each cluster summed, those summing to zero dropped, the others summed
const sumByClusters = <D extends Exponents>(unit: Unit<D>, values: ReadonlyArray<QuantityImpl>): Quantity<D> => {
  const sorted = [...values].sort((x, y) => magnitudeOf(x) - magnitudeOf(y))
  const sums: Array<QuantityImpl> = []
  let start = 0
  for (let i = 1; i <= sorted.length; i++) {
    if (i === sorted.length || magnitudeOf(sorted[i]) - magnitudeOf(sorted[i - 1]) > maximumShift) {
      const sum = sumInto(unit, sorted.slice(start, i)) as unknown as QuantityImpl
      if (signDigits(sum.digits) !== 0) sums.push(sum)
      start = i
    }
  }
  return sums.length === 0 ? unchecked(unit, 0, 0) : sumInto(unit, sums)
}

// The sum of quantities in `unit`, accumulated in locals
const sumInto = <D extends Exponents>(unit: Unit<D>, values: ReadonlyArray<QuantityImpl>): Quantity<D> => {
  const target = unit as unknown as UnitImpl
  // Fast path: plain-number digits, aligned by powers of ten while they stay safe integers
  // (fuses VIM 1.2 kind tracking into the single pass to halve memory traffic)
  let kind = unit.kind
  let digits: Digits = 0
  let exponent = 0
  let i = 0
  if (
    values.length > 0 && target.decimal && (values[0].unit as UnitImpl).decimal
  ) {
    const first = values[0]
    if (first.unit !== unit) assertSameDimension(unit, first.unit)
    exponent = exponentIn(first, unit)
    let acc = 0
    const MAX_SAFE = 9007199254740991
    for (; i < values.length; i++) {
      const q = values[i]
      let d = q.digits
      if (typeof d !== "number") break
      let e: number
      if (q.unit === unit) e = q.exponent
      else if (q.unit.dimension === unit.dimension && (q.unit as UnitImpl).decimal) {
        const k = q.unit.kind
        if (k !== undefined && k !== kind) {
          if (kind !== undefined) throw kindMismatch(kind, k)
          kind = k
        }
        e = q.exponent + q.unit.exponent - unit.exponent
      } else break
      if (e !== exponent) {
        if (e > exponent) {
          if (e - exponent > 15) break
          d = d * powersOfTen[e - exponent]
          if (d > MAX_SAFE || d < -MAX_SAFE) break
        } else {
          if (exponent - e > 15) break
          const scaled = acc * powersOfTen[exponent - e]
          if (scaled > MAX_SAFE || scaled < -MAX_SAFE) break
          acc = scaled
          exponent = e
        }
      }
      const r = acc + d
      if (r > MAX_SAFE || r < -MAX_SAFE) break
      acc = r
    }
    if (i === values.length) {
      if (kind !== unit.kind) unit = withKind(unit, kind)
      return unchecked(unit, acc === 0 ? 0 : acc, exponent)
    }
    digits = acc
  }
  for (let j = i; j < values.length; j++) {
    const k = values[j].unit.kind
    if (k === undefined || k === kind) continue
    if (kind !== undefined) throw kindMismatch(kind, k)
    kind = k
  }
  if (kind !== unit.kind) unit = withKind(unit, kind)
  // General path: align exponents, widen to bigint when needed
  for (; i < values.length; i++) {
    const q = values[i]
    if (q.unit !== unit) assertSameDimension(unit, q.unit)
    // A unit with a factor: the rest summed by `add`, in the common unit
    if (!((q.unit as UnitImpl).decimal && target.decimal)) {
      let acc = unchecked(unit, digits, exponent) as unknown as QuantityImpl
      for (; i < values.length; i++) acc = add(acc, values[i], false) as QuantityImpl
      return acc as unknown as Quantity<D>
    }
    // Aligned as two amounts are: a zero total takes the next amount's exponent, however far
    exponent = alignAt(digits, exponent, q.digits, exponentIn(q, unit))
    digits = addDigits(alignedX, alignedY)
  }
  return unchecked(unit, digits, exponent)
}
/**
 * Sums a non-empty collection of quantities of one dimension, in the unit of
 * the first: one quantity allocated for the whole collection.
 *
 * **Details**
 *
 * The collection is non-empty, so that its sum has a unit; `makeReducerSum`
 * sums any collection, empty included, in a unit given.
 *
 * **Gotchas**
 *
 * Past what a quantity holds (an exponent past ±2^50, an exact result past
 * a million digits, a unit's factor past 65,536 bits) it throws
 * `QuantityError` with reason `"out-of-range"`: a total operation has no
 * outcome to give instead.
 *
 * **Example** (A basket)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const EUR = Dimension.make("EUR")
 * const euros = (amount: string) => Quantity.make(BigDecimal.fromStringUnsafe(amount), QuantityUnit.make(EUR))
 *
 * Quantity.format(Quantity.sumAll([euros("12.5"), euros("7.25"), euros("0.25")])) // => "20 EUR"
 * ```
 *
 * @see {@link makeReducerSum} for collections that may be empty
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const sumAll: {
  // The check of the dimension is a bound on D, not a part of the parameter: a parameter's part would be the
  // contextual type of the elements, and an element that is a generic call (multiply) would no longer infer
  // Multiples of one step sum to a multiple of it (D85)
  <D extends Known<D>, N extends string>(
    collection: readonly [MultipleOf<D, N>, ...Array<MultipleOf<D, N>>]
  ): MultipleOf<D, N>
  <D extends Known<D>>(collection: readonly [Quantity<D>, ...Array<Quantity<D>>]): Quantity<D>
  // Last, so that a refusal is told by it, naming its cause
  <const C extends ReadonlyArray<Quantity>>(
    collection: C & NonEmptySameAs<C>
  ): C extends readonly [Quantity<infer D>, ...ReadonlyArray<unknown>] ? Quantity<D> : never
} = (collection: ReadonlyArray<Quantity>): any => makeReducerSum(collection[0].unit).combineAll(collection)

// What sumAll takes, each refusal naming its cause: a list known to be non-empty (a tuple, or an array guarded),
// its dimension known and the same throughout
type NonEmptySameAs<C extends ReadonlyArray<Quantity>> = C extends
  readonly [Quantity<infer D>, ...ReadonlyArray<unknown>] ? readonly [Quantity<D>, ...Array<Quantity<D>>] & SameAs<D, D>
  : C extends readonly [] ? { readonly "no quantity to sum: sumAll takes at least one": C }
  : {
    readonly "an array may be empty, its sum then has no unit: guard it with Array.isReadonlyArrayNonEmpty, or sum it with Quantity.makeReducerSum(unit).combineAll":
      C
  }

/**
 * Computes the structural hash of a quantity, consistent with `Equivalence`:
 * equal values hash equally, whatever unit or digits they are written with.
 *
 * **When to use**
 *
 * Use when you index many freshly computed quantities yourself, for example in
 * a `Map<number, …>` of buckets. `Hash.hash` gives the same number but also
 * records every object it sees in a weak cache, which costs time and garbage
 * collector work for short-lived values; this function does neither.
 *
 * **Example** (Hashing a quantity directly)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal, Hash } from "effect"
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const EUR = Dimension.make("EUR")
 * const a = Quantity.make(BigDecimal.fromStringUnsafe("1.5"), QuantityUnit.make(EUR, 3))
 * const b = Quantity.make(BigDecimal.fromStringUnsafe("1500"), QuantityUnit.make(EUR))
 *
 * Quantity.hash(a) === Quantity.hash(b) // => true
 * Quantity.hash(a) === Hash.hash(a) // => true
 * ```
 *
 * @stability unstable
 * @category instances
 * @since 0.1.0
 */
export const hash = (self: Quantity): number => {
  const impl = self as QuantityImpl
  // The value in its canonical form, so equal values hash equally: for a power of ten, the value in the base unit
  const decimal = (impl.unit as UnitImpl).decimal
  const e = decimal ? strip(impl.digits, impl.exponent + impl.unit.exponent) : canonical(impl)
  const d = strippedDigits
  const h = typeof d === "number" ? Hash.number(d) : Hash.string(d.toString())
  const c = Hash.combine(h, e)
  // An interned dimension carries its hash: no trip through `Hash.hash` and its cache
  const dimension = (self.unit.dimension as unknown as { readonly hash: number }).hash
  return Hash.combine(
    dimension,
    decimal || canonicalDenominator === bigOne ? c : Hash.combine(c, Hash.string(`${canonicalDenominator}`))
  )
}

let canonicalDenominator: bigint = bigOne

// The value of `self` as `n / canonicalDenominator × 10^e` in the base unit, with `n` (in `strippedDigits`)
// without trailing zeros and the denominator reduced and coprime to 10: one form per value. A unit that is a
// power of ten gives the denominator 1, the value in the base unit
// Called for a unit that is not a power of ten (hash and normalize take the decimal path themselves): its
// denominator is coprime to 10 by construction (factoredUnit), and so is what remains of it once reduced
const canonical = (self: QuantityImpl): number => {
  const unit = self.unit as UnitImpl
  let n = toBigInt(self.digits) * unit.numerator
  if (n === BigInt(0)) {
    canonicalDenominator = bigOne
    return strip(0, 0)
  }
  const g = gcd(n, unit.denominator)
  canonicalDenominator = unit.denominator / g
  return strip(demote(n / g), self.exponent + unit.exponent)
}

/**
 * Provides equivalence by denoted value: same dimension and equal amounts
 * once expressed in one unit.
 *
 * @stability unstable
 * @category instances
 * @since 0.1.0
 */
export const Equivalence: Equ.Equivalence<Quantity> = Equ.make((self, that) =>
  self === that ||
  (Dimension.Equivalence(self.unit.dimension, that.unit.dimension) &&
    compareValues(self as QuantityImpl, that as QuantityImpl) === 0)
)

/**
 * Checks whether two quantities denote the same value. Two kinds the types
 * name do not compile together, as in the comparisons; a value of no kind
 * beside one of a kind does.
 *
 * @stability unstable
 * @category predicates
 * @since 0.1.0
 */
export const equals: {
  <T>(that: Quantity & T): <S>(self: Quantity & S & KindsMeet<T, S>) => boolean
  <S, T>(self: Quantity & S, that: Quantity & T & KindsMeet<S, T>): boolean
} = dual(2, Equivalence)

/**
 * Orders quantities by dimension, then by denoted value.
 *
 * **Details**
 *
 * Within one dimension the order is by value whatever the units (`999 €` is
 * less than `1 k€`). Across dimensions it follows `Dimension.Order`, which
 * only makes sorting mixed collections deterministic. The order agrees with
 * `Equivalence`.
 *
 * @see {@link isLessThan} for comparisons checked to share a dimension
 * @stability unstable
 * @category instances
 * @since 0.1.0
 */
export const Order: order.Order<Quantity> = order.make((self, that) =>
  Dimension.Order(self.unit.dimension, that.unit.dimension) || compareValues(self as QuantityImpl, that as QuantityImpl)
)

// One instance shared by every dimension, typed per dimension: sound for combiners returning one of their arguments
const ofDimension =
  (combiner: Combiner.Combiner<Quantity>) => <D extends Exponents>(): Combiner.Combiner<Quantity<D>> =>
    combiner as unknown as Combiner.Combiner<Quantity<D>>

/**
 * A combiner keeping the largest of quantities of one dimension, whatever
 * their units.
 *
 * **When to use**
 *
 * Use to keep the largest quantity through APIs that consume a `Combiner`.
 * The dimension stays in the type, so the combiner only takes quantities of
 * that dimension; each call returns the same instance.
 *
 * **Example** (The longest leg of a trip)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Quantity, QuantitySI } from "@lescommitters/effect-quantity"
 *
 * const { km, mi } = QuantitySI.units
 * const legs = [
 *   Quantity.make(BigDecimal.fromBigInt(12n), km),
 *   Quantity.make(BigDecimal.fromBigInt(8n), mi),
 *   Quantity.make(BigDecimal.fromBigInt(9n), km)
 * ] as const
 * const longest = Quantity.makeCombinerMax<{ readonly m: 1 }>().combine
 *
 * Quantity.format(legs.reduce(longest)) // => "12874.752 m"
 * ```
 *
 * @see {@link max} for comparing two quantities directly
 * @see {@link makeCombinerMin} for keeping the smallest
 * @stability unstable
 * @category instances
 * @since 0.1.0
 */
export const makeCombinerMax: <D extends Exponents>() => Combiner.Combiner<Quantity<D>> = /* @__PURE__ */ ofDimension(
  /* @__PURE__ */ Combiner.max(Order)
)

/**
 * A combiner keeping the smallest of quantities of one dimension, whatever
 * their units.
 *
 * **When to use**
 *
 * Use to keep the smallest quantity through APIs that consume a `Combiner`.
 * The dimension stays in the type; each call returns the same instance.
 *
 * @see {@link min} for comparing two quantities directly
 * @see {@link makeCombinerMax} for keeping the largest
 * @stability unstable
 * @category instances
 * @since 0.1.0
 */
export const makeCombinerMin: <D extends Exponents>() => Combiner.Combiner<Quantity<D>> = /* @__PURE__ */ ofDimension(
  /* @__PURE__ */ Combiner.min(Order)
)

const compareSame = (self: Quantity, that: Quantity): -1 | 0 | 1 => {
  if (self.unit !== that.unit) assertSameKind(self.unit, that.unit)
  return compareValues(self as QuantityImpl, that as QuantityImpl)
}

type Compare = Binary<"boolean">

/**
 * Checks whether the first quantity is less than the second; both must have
 * the same dimension.
 *
 * **Gotchas**
 *
 * Quantities whose dimension is known only at runtime (typed with the wide
 * `Exponents`, as `decode` returns them) are refused at compile time: `refine`
 * them first. Only untyped code can pass two dimensions, a defect.
 *
 * @stability unstable
 * @category predicates
 * @since 0.1.0
 */
export const isLessThan: Compare = dual(2, (self: Quantity, that: Quantity) => compareSame(self, that) < 0)

/**
 * Checks whether the first quantity is less than or equal to the second;
 * both must have the same dimension.
 *
 * @see {@link isLessThan} for the runtime check of dimensions
 * @stability unstable
 * @category predicates
 * @since 0.1.0
 */
export const isLessThanOrEqualTo: Compare = dual(2, (self: Quantity, that: Quantity) => compareSame(self, that) <= 0)

/**
 * Checks whether the first quantity is greater than the second; both must
 * have the same dimension.
 *
 * @see {@link isLessThan} for the runtime check of dimensions
 * @stability unstable
 * @category predicates
 * @since 0.1.0
 */
export const isGreaterThan: Compare = dual(2, (self: Quantity, that: Quantity) => compareSame(self, that) > 0)

/**
 * Checks whether the first quantity is greater than or equal to the second;
 * both must have the same dimension.
 *
 * @see {@link isLessThan} for the runtime check of dimensions
 * @stability unstable
 * @category predicates
 * @since 0.1.0
 */
export const isGreaterThanOrEqualTo: Compare = dual(
  2,
  (self: Quantity, that: Quantity) => compareSame(self, that) >= 0
)

/**
 * Returns the smaller of two quantities of the same dimension, the first
 * when they are equal.
 *
 * @see {@link isLessThan} for the runtime check of dimensions
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const min: Keeping & Binary<"quantity"> = dual(
  2,
  (self: Quantity, that: Quantity) => compareSame(self, that) <= 0 ? self : that
)

/**
 * Returns the larger of two quantities of the same dimension, the first when
 * they are equal.
 *
 * @see {@link isLessThan} for the runtime check of dimensions
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const max: Keeping & Binary<"quantity"> = dual(
  2,
  (self: Quantity, that: Quantity) => compareSame(self, that) >= 0 ? self : that
)

/**
 * Restricts a quantity to an inclusive range of the same dimension: the
 * minimum below it, the maximum above it, the quantity itself (in its own
 * unit) inside. `"out-of-domain"` when the maximum is below the minimum: an
 * empty range has no point to answer with.
 *
 * @see {@link isLessThan} for the runtime check of dimensions
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const clamp: {
  <A extends Exponents, N extends string, T>(
    options: { readonly minimum: MultipleOf<A, N> & T; readonly maximum: MultipleOf<A, N> & T }
  ): <S extends Quantity<A>>(self: S & KindsMeet<T, S>) => Outcome<KeptBoth<S, MultipleOf<A, N>>, "out-of-domain">
  <A extends Exponents, N extends string, S>(
    self: MultipleOf<A, N> & S,
    options: {
      readonly minimum: MultipleOf<A, N> & KindLike<S>
      readonly maximum: MultipleOf<A, N> & KindLike<S>
    }
  ): Outcome<MultipleOf<A, N>, "out-of-domain">
} & WithOptions<"range", "clamped"> = dual(
  2,
  (
    self: Quantity,
    options: { readonly minimum: Quantity; readonly maximum: Quantity }
  ): Outcome<Quantity, "out-of-domain"> => {
    const below = compareSame(self, options.minimum) < 0
    const above = compareSame(self, options.maximum) > 0
    if (compareSame(options.minimum, options.maximum) > 0) return "out-of-domain"
    return below ? options.minimum : above ? options.maximum : self
  }
)

/**
 * Checks whether a quantity lies in an inclusive range of the same
 * dimension.
 *
 * @see {@link isLessThan} for the runtime check of dimensions
 * @stability unstable
 * @category predicates
 * @since 0.1.0
 */
export const between: WithOptions<"range", "boolean"> = dual(
  2,
  (self: Quantity, options: { readonly minimum: Quantity; readonly maximum: Quantity }): boolean =>
    compareSame(self, options.minimum) >= 0 && compareSame(self, options.maximum) <= 0
)

/**
 * Checks whether two quantities of one dimension differ by at most a
 * tolerance of that dimension, exactly: for measurements, where equality is
 * too strict. `"out-of-domain"` when the tolerance is negative.
 *
 * **Details**
 *
 * The comparison is exact (`|self - that| <= tolerance`), in any units of
 * the dimension: `1 m` is within `1 mm` of `1000.5 mm`.
 *
 * **Example** (A tolerance of one millimetre)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const m = Dimension.make("m")
 * const metres = (amount: string) => Quantity.make(BigDecimal.fromStringUnsafe(amount), QuantityUnit.make(m))
 * const millimetres = (amount: string) => Quantity.make(BigDecimal.fromStringUnsafe(amount), QuantityUnit.make(m, -3))
 *
 * Quantity.equalsWithin(metres("1"), millimetres("1000.5"), millimetres("1")) // => true
 * Quantity.equalsWithin(metres("1"), millimetres("1002"), millimetres("1")) // => false
 * ```
 *
 * @see {@link equalsWithinRelative} for a tolerance relative to the values
 * @stability unstable
 * @category predicates
 * @since 0.1.0
 */
export const equalsWithin: {
  <D extends Exponents, T, U>(
    that: Quantity<D> & T,
    tolerance: Quantity<D> & U & KindsMeet<T, U>
  ): <S>(self: Quantity<D> & S & SameAs<D, D> & KindsMeet<T, S> & KindsMeet<U, S>) => Outcome<boolean, "out-of-domain">
  <D extends Exponents, S, T, U>(
    self: Quantity<D> & S & SameAs<D, D>,
    that: Quantity<D> & T & KindsMeet<S, T>,
    tolerance: Quantity<D> & U & KindsMeet<S, U> & KindsMeet<T, U>
  ): Outcome<boolean, "out-of-domain">
} = dual(3, (self: Quantity, that: Quantity, tolerance: Quantity): Outcome<boolean, "out-of-domain"> => {
  const difference = abs(add(self as QuantityImpl, that as QuantityImpl, true))
  const within = compareSame(difference, tolerance) <= 0
  return sign(tolerance) < 0 ? "out-of-domain" : within
})

/**
 * Which of Knuth's two relations a relative tolerance is measured by
 * (*The Art of Computer Programming* 4.2.2): `"approximately"` equal, the
 * rate of the larger magnitude, or `"essentially"` equal, of the smaller.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Relation = "approximately" | "essentially"

/**
 * Checks whether two quantities of one dimension differ by at most a rate
 * of their magnitude, exactly: `1 %` accepts `100 m` and `101 m`.
 * `"out-of-domain"` when the rate is negative.
 *
 * **Details**
 *
 * By default the two are approximately equal, in Knuth's sense (*The Art of
 * Computer Programming* 4.2.2): `|self - that| <= rate × max(|self|, |that|)`,
 * which is also Python's `math.isclose`. With `"essentially"` the rate is of
 * the smaller magnitude: `|self - that| <= rate × min(|self|, |that|)`. The
 * comparison is exact, and two zeros are equal within any rate.
 *
 * **Example** (Within one percent)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const m = QuantityUnit.make(Dimension.make("m"))
 * const metres = (amount: string) => Quantity.make(BigDecimal.fromStringUnsafe(amount), m)
 * const percent = (amount: string) =>
 *   Quantity.make(BigDecimal.fromStringUnsafe(amount), QuantityUnit.make(Dimension.dimensionless, -2))
 *
 * Quantity.equalsWithinRelative(metres("100"), metres("101"), percent("1")) // => true
 * Quantity.equalsWithinRelative(metres("100"), metres("103"), percent("1")) // => false
 * ```
 *
 * @see {@link equalsWithin} for an absolute tolerance
 * @stability unstable
 * @category predicates
 * @since 0.1.0
 */
export const equalsWithinRelative: {
  <D extends Exponents, T>(
    that: Quantity<D> & T,
    rate: Quantity<{}>,
    relation?: Relation
  ): <S>(self: Quantity<D> & S & SameAs<D, D> & KindsMeet<T, S>) => Outcome<boolean, "out-of-domain">
  <D extends Exponents, S, T>(
    self: Quantity<D> & S & SameAs<D, D>,
    that: Quantity<D> & T & KindsMeet<S, T>,
    rate: Quantity<{}>,
    relation?: Relation
  ): Outcome<boolean, "out-of-domain">
} = dual(
  (args) => isQuantity(args[2]),
  (
    self: Quantity,
    that: Quantity,
    rate: Quantity,
    relation: Relation = "approximately"
  ): Outcome<boolean, "out-of-domain"> => {
    if (relation !== "approximately" && relation !== "essentially") {
      throw new QuantityError({ message: `no relation ${String(relation)}` })
    }
    const difference = abs(add(self as QuantityImpl, that as QuantityImpl, true)) as QuantityImpl
    const a = abs(self)
    const b = abs(that)
    const reference = relation === "approximately" ? (max as any)(a, b) : (min as any)(a, b)
    const within = compareSame(difference, multiply(reference, rate) as Quantity) <= 0
    return sign(rate) < 0 ? "out-of-domain" : within
  }
)

// `self` written in `unit` of its dimension, without trailing zeros; the conversion is known to be exact
const inUnit = (self: QuantityImpl, unit: Unit): Quantity => {
  // The register is read once the conversion has filled it
  const converted = convertDigits(self.digits, self.exponent, self.unit as UnitImpl, unit as UnitImpl)!
  const e = strip(convertedDigits, converted)
  // in another unit, of the same kind (VIM 1.2)
  return unchecked(kept(unit, self.unit), strippedDigits, e)
}

/**
 * Writes a quantity in its canonical form, the one equality and hashing
 * use: in the base unit of its dimension with no trailing zeros, when the
 * value has a finite decimal there; otherwise in the base unit divided by
 * the smallest integer that gives it one (`0.5 km/h` is `1.25` of
 * `m/s × 1/9`), so that nothing is rounded.
 *
 * **Example** (5 % of 1000 €)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const EUR = QuantityUnit.make(Dimension.make("EUR"))
 * const percent = QuantityUnit.make(Dimension.dimensionless, -2)
 * const fee = Quantity.multiply(
 *   Quantity.make(BigDecimal.fromBigInt(1000n), EUR),
 *   Quantity.make(BigDecimal.fromBigInt(5n), percent)
 * )
 *
 * BigDecimal.format(fee.amount) // => "5000"
 * BigDecimal.format(Quantity.normalize(fee).amount) // => "50"
 * Quantity.format(fee) // => "50 EUR"
 * ```
 *
 * @stability unstable
 * @category converting
 * @since 0.1.0
 */
export const normalize = <D extends Exponents>(self: Quantity<D>): Quantity<D> => {
  const impl = self as unknown as QuantityImpl
  if ((impl.unit as UnitImpl).decimal) {
    const e = strip(impl.digits, impl.exponent + impl.unit.exponent)
    // in the base unit, of the same kind (VIM 1.2)
    return unchecked(kept(uncheckedUnit(self.unit.dimension, 0), self.unit), strippedDigits, e)
  }
  const e = canonical(impl)
  const unit = factoredUnit(self.unit.dimension, 0, bigOne, canonicalDenominator)
  return unchecked(kept(unit, self.unit), strippedDigits, e)
}

/**
 * Writes a quantity with the prefix that reads best: among the vocabulary's
 * units that are a power of ten of its dimension's base unit (`mm`, `m`, `km`
 * for metres; `€`, `k€` for euros), the largest in which the amount is at
 * least one, else the base unit. The choice depends on the value only, never
 * on the unit it is held in: `5280 ft` and `1609.344 m` both become
 * `1.609344 km`, never `1 mi`.
 *
 * **Details**
 *
 * The value is unchanged (the result is `Equal` to `self`). Without such a
 * unit in the vocabulary, returns the `normalize`d quantity.
 *
 * **Example** (Kilo-euros when they read better)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal, Result } from "effect"
 * import { Quantity, QuantityCodec, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const vocabulary = QuantityCodec.vocabulary({ EUR: { "€": 0, "k€": 3 } })
 * const amount = Quantity.make(BigDecimal.fromBigInt(1500n), vocabulary.units["€"])
 *
 * QuantityUnit.Equivalence(Quantity.toCompact(amount, vocabulary).unit, vocabulary.units["k€"]) // => true
 * // a codec writes the value alone: `compact` writes it so
 * QuantityCodec.encode(amount, QuantityCodec.codec(vocabulary, { unit: "compact", write: "fraction" })) // => Result.succeed("1.5 k€")
 * ```
 *
 * @stability unstable
 * @category converting
 * @since 0.1.0
 */
export const toCompact: {
  (vocabulary: Encoder | Decoder): <D extends Exponents>(self: Quantity<D>) => Quantity<D>
  <D extends Exponents>(self: Quantity<D>, vocabulary: Encoder | Decoder): Quantity<D>
} = dual(2, (self: QuantityImpl, vocabulary: Encoder | Decoder): Quantity => {
  const unit = compactUnit(lexiconOf(vocabulary), self)
  return unit === undefined ? normalize(self) : inUnit(self, unit)
})

// The largest of the vocabulary's units of factor 10^k in which the amount is at least one; none for zero, or when
// no such unit keeps it at least one: the base unit then (TW22). Each unit is the one its first symbol writes, so a
// factor named twice (`L`, `l`) is chosen once
const compactUnit = (lexicon: Lexicon, self: QuantityImpl): Unit | undefined => {
  const unit = pick(compactChoices(viewFor(lexicon, self.unit.kind), self.unit.dimension), self).one.unit
  return unit.exponent === 0 ? undefined : unit
}

// The units `compactUnit` chooses among for a dimension, one of each, largest first, a factor's earliest candidate
// kept: the vocabulary's units of factor 10^k, in its order; without one, the prefixed numerators of the plainest
// composition; then the base unit, which zero and an amount reaching none are written in. Each is named by the
// vocabulary (vocabularyToken). They depend on the codec and the dimension only: found once for each

const compactChoices = (lexicon: Lexicon, dimension: Dimension.Dimension): Choices => {
  const byDimension = lexicon.compact ??= new Map()
  const cached = byDimension.get(dimension)
  if (cached !== undefined) return cached
  const found: Array<Unit> = []
  const add = (unit: Unit) => {
    // A factor already found keeps its earliest unit
    if (!found.some((one) => one.exponent === unit.exponent)) found.push(unit)
  }
  let named = false
  for (const [, unit] of lexicon.names) {
    if (!Dimension.Equivalence(unit.dimension, dimension)) continue
    const impl = unit as UnitImpl
    if (impl.numerator !== BigInt(1) || impl.denominator !== BigInt(1)) continue
    named = true
    add(unit)
  }
  // No symbol of the dimension: the plainest composition of its base unit takes one prefix, in its numerator (NIST SP
  // 811 6.2.5: `10 MV/m`, not `10 kV/mm`), among the symbols of the numerator's units; the writer composes the unit.
  // A square or cube of one base dimension is a power of its symbol (`ms^2`), any other a pair
  if (!named && !Dimension.isDimensionless(dimension)) {
    const exponents = dimension.exponents
    const square = exponents.length === 1 && (exponents[0][1] === 2 || exponents[0][1] === 3) ? exponents[0] : undefined
    const pair = square === undefined ? plainestPair(lexicon, uncheckedUnit(dimension, 0)) : undefined
    const numerator = square !== undefined
      ? { name: square[0], scale: 0, i: square[1] }
      : pair !== undefined
      ? { name: undefined, scale: pair.a.exponent, i: pair.i }
      : undefined
    if (numerator !== undefined) {
      for (const [, unit] of (lexicon.whole ?? lexicon).names) {
        const of = unit.dimension.exponents
        const fits = numerator.name === undefined
          ? Dimension.Equivalence(unit.dimension, pair!.a.dimension)
          : of.length === 1 && of[0][0] === numerator.name && of[0][1] === 1
        if (!fits || unit.exponent === numerator.scale) continue
        const impl = unit as UnitImpl
        if (impl.numerator !== BigInt(1) || impl.denominator !== BigInt(1)) continue
        const candidate = uncheckedUnit(dimension, (unit.exponent - numerator.scale) * numerator.i)
        // in a view, only a unit written in a text it admits (quantity-spec D88: not `kN·m`, which names no kind)
        if (composedToken(lexicon, candidate) !== undefined) add(candidate)
      }
    }
  }
  // The base unit is a candidate whether or not a symbol names it (`5 m^3`, not `5000 L`); a symbol naming it comes
  // first, so that it writes it
  add(uncheckedUnit(dimension, 0))
  // Only units the codec reads (TW21): within its bound on a unit's power of ten, or the vocabulary's own (TR20)
  const bound = Math.max(lexicon.notation.read.maximumExponent, lexicon.largestScale)
  // Largest first; a stable sort keeps the order found among equal factors, of which there is one each
  const rungs = found.filter((unit) => Math.abs(unit.exponent) <= bound).sort((a, b) => b.exponent - a.exponent)
    .map((unit) => rung(unit, () => vocabularyToken(lexicon, unit)))
  const base = rungs.find((one) => one.one.unit.exponent === 0)!
  return internal.remember(byDimension, parsedLimit, dimension, {
    rungs,
    zero: base,
    none: base,
    decimal: true,
    precision: precisionFor(lexicon.notation, dimension)
  })
}

/**
 * Totals quantities of any dimensions: one sum per dimension, in the unit the
 * dimension first appears in, in order of first appearance.
 *
 * **When to use**
 *
 * Use to total quantities of mixed dimensions, such as an invoice in several
 * currencies; `makeReducerSum` is for one dimension.
 *
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const sumByDimension = (quantities: Iterable<Quantity>): Array<Quantity> => {
  const totals: Array<Quantity> = []
  for (const q of quantities) {
    let i = 0
    while (i < totals.length && !Dimension.Equivalence(totals[i].unit.dimension, q.unit.dimension)) i++
    totals[i] = i === totals.length ? q : add(totals[i] as QuantityImpl, q as QuantityImpl, false)
  }
  return totals
}

// ---------------------------------------------------------------------------
// Writing quantities
// ---------------------------------------------------------------------------

// Writes `digits × 10^exponent` with the notation's separators
// Writes `digits × 10^exponent` with the notation's separators, building only the result
// Integer digits in the notation's groups: of three, or Indian (two, then the last three)
const groupDigits = (integer: string, notation: Notation): string => {
  const group = notation.group
  const size = integer.length
  if (group === "" || size <= 3) return integer
  let out: string
  if (notation.grouping === "indian") {
    const head = size - 3
    let end = head % 2 || 2
    out = integer.slice(0, end)
    for (; end < head; end += 2) out += group + integer.slice(end, end + 2)
    return out + group + integer.slice(head)
  }
  let end = size % 3 || 3
  out = integer.slice(0, end)
  for (; end < size; end += 3) out += group + integer.slice(end, end + 3)
  return out
}

// The whole part and the fraction's text of a safe-integer amount at a negative exponent (-15 at least), by exact
// integer arithmetic: registers, read once `splitAmount` has returned
let splitWhole = 0
let splitFraction = ""
const twoDigits: ReadonlyArray<string> = Array.from({ length: 100 }, (_, i) => i < 10 ? `0${i}` : `${i}`)

const splitAmount = (digits: number, exponent: number): void => {
  const magnitude = digits < 0 ? -digits : digits
  const p = powersOfTen[-exponent]
  // No correction is needed: when magnitude/p falls short of an integer n, it falls short by 1/p at least, more than
  // half an ulp there (below n·2^-53 < 1/p, since magnitude <= 2^53), so the rounded quotient never reaches n; and
  // whole·p <= magnitude stays exact
  const whole = Math.trunc(magnitude / p)
  const fraction = magnitude - whole * p
  splitWhole = whole
  splitFraction = exponent === -2
    ? twoDigits[fraction]
    : fraction >= powersOfTen[-exponent - 1]
    ? `${fraction}`
    : `${fraction}`.padStart(-exponent, "0")
}

// Called with a group only: an amount without one is written by plainAmount
const writeAmount = (digits: Digits, exponent: number, notation: Notation): string => {
  if (typeof digits === "number" && exponent < 0 && exponent >= -15) {
    // Whole and fractional parts by exact integer arithmetic: only the whole part is sliced, into groups
    splitAmount(digits, exponent)
    const integer = groupDigits(`${splitWhole}`, notation)
    return digits < 0
      ? `-${integer}${notation.decimal}${splitFraction}`
      : `${integer}${notation.decimal}${splitFraction}`
  }
  // Zero rounded to tens or more is written once: `0`, not `00`
  if (exponent > 0 && signDigits(digits) === 0) return "0"
  // The text holds at least `|exponent|` digits, zeros or decimals: one past what the codec reads is refused before
  // any is written (`1e1073741824 m` would build a billion characters)
  if (Math.abs(exponent) >= notation.read.maximumLength) {
    throw new QuantityError({
      message: `the text is more than ${
        Math.abs(exponent)
      } characters long, more than the ${notation.read.maximumLength} the codec reads`,
      reason: "out-of-range"
    })
  }
  const negative = digits < 0
  const text = String(negative ? -digits : digits)
  const length = text.length
  // Digits before the decimal point, taken from `text`, then zeros
  const whole = exponent >= 0 ? length : length + exponent
  let out = negative ? "-" : ""
  if (whole <= 0) {
    out += "0"
  } else {
    // The integer digits, padded with the exponent's zeros, in chunks of three after the first
    const integer = exponent > 0 ? text + "0".repeat(exponent) : whole === length ? text : text.slice(0, whole)
    out += groupDigits(integer, notation)
  }
  if (exponent < 0) {
    out += notation.decimal
    for (let i = whole; i < 0; i++) out += "0"
    out += whole <= 0 ? text : text.slice(whole)
  }
  return out
}

// Past this power of ten in its normal form, a value has no canonical text: its plain digits would be too many to write
const textExponentBound = 1_000_000

// The canonical text of the number `n/d · 10^e`: its decimal in plain digits when it has one, else `p/q` in lowest
// terms (ℚ's normal form); never a computer notation such as `1e+20`
const canonicalNumber = (n: bigint, d: bigint, e: number): string => {
  if (n === bigZero) return "0"
  const sign = n < bigZero ? "-" : ""
  if (n < bigZero) n = -n
  const g = gcd(n, d)
  n /= g
  d /= g
  // the normal form q·10^e: the denominator's 2s and 5s become powers of ten (a quantity's unit has a denominator
  // coprime to 10, but a point's coordinate is counted in its scale's degrees, 5/9 K for Fahrenheit's)
  while (d % bigTwo === bigZero) {
    d /= bigTwo
    n *= bigFive
    e--
  }
  while (d % bigFive === bigZero) {
    d /= bigFive
    n *= bigTwo
    e--
  }
  let digits = n.toString()
  let end = digits.length
  while (end > 0 && digits.charCodeAt(end - 1) === 48) end--
  const zeros = digits.length - end
  digits = digits.slice(0, end)
  e += zeros
  if (Math.abs(e) > textExponentBound) {
    return invalid(
      `a canonical text with an exponent past ${textExponentBound}: too many digits to write`,
      "out-of-range"
    )
  }
  if (d !== bigOne) {
    // no finite decimal: p/q, the power of ten folded into p or q and the fraction reduced
    let p = BigInt(digits)
    let q = d
    if (e >= 0) p *= tenTo(e)
    else q *= tenTo(-e)
    const h = gcd(p, q)
    return `${sign}${p / h}/${q / h}`
  }
  if (e >= 0) return sign + digits + "0".repeat(e)
  const k = -e
  return sign + (digits.length > k
    ? `${digits.slice(0, digits.length - k)}.${digits.slice(digits.length - k)}`
    : `0.${"0".repeat(k - digits.length)}${digits}`)
}

/**
 * The canonical number of a quantity counted in a unit of its dimension: exact, in plain digits or `p/q` in lowest
 * terms (a point's coordinate on its scale).
 *
 * @internal
 */
export const canonicalAmount = (self: Quantity, unit: Unit): string =>
  canonicalNumber(
    self.amount.value * self.unit.numerator * unit.denominator,
    self.unit.denominator * unit.numerator,
    self.unit.exponent - self.amount.scale - unit.exponent
  )

/**
 * Formats a quantity as the canonical text of its value, which depends on the
 * value only: its amount in the base unit of its dimension, in plain decimal
 * digits, or `p/q` in lowest terms when it has no finite decimal, then the
 * dimension; a dimensionless quantity as its number alone. So `1 km` is
 * `1000 m`, `1 km/h` is `5/18 m·s^-1` and `12.5 %` is `0.125`.
 *
 * **Details**
 *
 * A value whose normal form `q·10^e` has `|e|` past 1,000,000 has no text: it
 * throws `QuantityError`.
 *
 * @see {@link encode} for text in a vocabulary's units, that `decode` reads back
 * @stability unstable
 * @category converting
 * @since 0.1.0
 */
const canonicalDecimalNumber = (n: number, e: number): string => {
  if (n === 0) return "0"
  const sign = n < 0 ? "-" : ""
  if (n < 0) n = -n
  while (n % 10 === 0) {
    n /= 10
    e++
  }
  const digits = String(n)
  if (e >= 0) return sign + digits + "0".repeat(e)
  const k = -e
  return sign + (digits.length > k
    ? `${digits.slice(0, digits.length - k)}.${digits.slice(digits.length - k)}`
    : `0.${"0".repeat(k - digits.length)}${digits}`)
}

export const format = (self: Quantity): string => {
  const impl = self as QuantityImpl
  const unit = impl.unit as UnitImpl
  const amount =
    typeof impl.digits === "number" && unit.decimal && Math.abs(impl.exponent + unit.exponent) <= textExponentBound - 16
      ? canonicalDecimalNumber(impl.digits, impl.exponent + unit.exponent)
      : canonicalNumber(
        self.amount.value * self.unit.numerator,
        self.unit.denominator,
        self.unit.exponent - self.amount.scale
      )
  return Dimension.isDimensionless(unit.dimension) ? amount : `${amount} ${Dimension.format(unit.dimension)}`
}

const writeWith = (lexicon: Lexicon, self: Quantity): Result.Result<string, QuantityError> => {
  const q = self as QuantityImpl
  const fastUnits = lexicon.fastWriteUnits
  if (fastUnits !== undefined && typeof q.digits === "number") {
    const slot = (((q.unit.dimension as unknown as { readonly hash: number }).hash >>> 0) ^ (q.unit.exponent * 5)) & 15
    if (fastUnits[slot] === q.unit) {
      const e0 = q.exponent + lexicon.fastWriteExpDeltas![slot]
      const d = q.digits * lexicon.fastWriteMuls![slot]
      if (e0 >= -15 && e0 <= 0 && Number.isSafeInteger(d)) {
        let text: string
        if (d % 10 !== 0) {
          text = lexicon.fastWriteDigits!(d, e0) + lexicon.fastWriteTails![slot]
        } else {
          const e = strip(d, e0)
          text = lexicon.fastWriteDigits!(strippedDigits, e) + lexicon.fastWriteTails![slot]
        }
        if (text.length <= lexicon.notation.read.maximumLength) return Result.succeed(text)
      }
    }
  }
  // A writer's refusal is a value (a failure, `non-terminating` for one), never a crash: no stack trace is captured
  // for it, the most of a refusal's cost (6 µs → 0.2 µs). Restored before returning, whatever happens
  const limit = Error.stackTraceLimit
  Error.stackTraceLimit = 0
  // A direct try: no closure or options object on the way
  try {
    const text = writeQuantity(lexicon, self)
    // A value with no finite decimal in its unit, the writer's usual refusal, is returned rather than thrown
    if (typeof text !== "string") return Result.fail(text)
    // Never a text the codec's own reader refuses for its length
    const maximum = lexicon.notation.read.maximumLength
    return text.length > maximum
      ? Result.fail(
        new QuantityError({
          message: `the text is ${text.length} characters long, more than the ${maximum} the codec reads`,
          reason: "out-of-range"
        })
      )
      : Result.succeed(text)
  } catch (error) {
    // The writers throw only QuantityError: their dimension arithmetic goes through withinDimension, and the range
    // checked when a value is made keeps every text and integer far below the host's limits
    return Result.fail(error as QuantityError)
  } finally {
    Error.stackTraceLimit = limit
  }
}

const tokenOf = (lexicon: Lexicon, unit: Unit): string | undefined => {
  const names = lexicon.names
  for (let i = 0; i < names.length; i++) {
    if (UnitEquivalence(names[i][1], unit)) return names[i][0]
  }
  return undefined
}

// The unit the notation writes `self` in

// A writer gives the text, or its refusal of a value with no finite decimal in the unit written; it throws its other
// refusals (a codec that cannot name the unit), which are of the codec rather than of the value
export type Writer = (self: QuantityImpl) => string | QuantityError

const writeQuantity = (lexicon: Lexicon, self: Quantity): string | QuantityError =>
  (lexicon.writer ??= interpretedWriter(lexicon))(self as QuantityImpl)

const interpretedWriter = (lexicon: Lexicon): Writer => lexicon.interpreted ??= makeWriter(lexicon)

// A unit's identity as a key: units equal by `UnitEquivalence` have equal keys
const unitKey = (unit: Unit): string =>
  `${dimensionKey(unit.dimension)}|${unit.exponent}|${unit.numerator}/${unit.denominator}`

const powerExponents = [1, -1, 2, -2, 3, -3] as const

// The powers of the symbols of one dimension by unit, in the vocabulary's order
const powerIndex = (lexicon: Lexicon): Map<string, Array<readonly [string, number]>> => {
  if (lexicon.powers !== undefined) return lexicon.powers
  const index = new Map<string, Array<readonly [string, number]>>()
  for (const [symbol, unit] of lexicon.names) {
    if (pureName(unit) === undefined) continue
    for (const j of powerExponents) {
      const key = unitKey(raiseUnit(unit, j))
      const entries = index.get(key)
      if (entries === undefined) index.set(key, [[symbol, j]])
      else entries.push([symbol, j])
    }
  }
  return lexicon.powers = index
}

// The one dimension of a symbol of one dimension at a positive power (`km`, `h`, `L`, `ha`, `mol`), else undefined:
// composed units are written of these only, so that each dimension is named by one symbol (`km/h^2`, not `kV^3/J`)
const pureName = (unit: Unit): string | undefined => {
  let found: string | undefined = undefined
  for (const [name, exponent] of unit.dimension.exponents) {
    if (found !== undefined || exponent <= 0) return undefined
    found = name
  }
  return found
}

const power = (symbol: string, exponent: number): string => exponent === 1 ? symbol : `${symbol}^${exponent}`

// A unit written as a power of one symbol or a product or quotient of two (`km^2`, `km/h^2`, `mol/L`), symbols of one
// dimension each, two of different dimensions; a coherent unit keeps its normal form. Lookups in the symbols' powers:
// linear
// Called for compact candidates only (vocabularyToken): each a power or a pair of the vocabulary's symbols by construction
// In a view, only texts it admits (quantity-spec D88): none, then
const composedToken = (lexicon: Lexicon, unit: Unit): string | undefined => {
  const decimal = (unit as UnitImpl).decimal
  const index = powerIndex(lexicon.whole ?? lexicon)
  const admit = lexicon.admit
  // A unit whose factor is a power of ten is always written exactly in its base unit: composed only as a positive
  // power (`km^2`) or of two symbols (`mol/L`), never a negative power (`mm^-2` for `km/L`)
  for (const [symbol, j] of index.get(unitKey(unit)) ?? []) {
    if (j !== 1 && (j > 0 || !decimal) && admit(power(symbol, j))) return power(symbol, j)
  }
  return plainestPair(lexicon, unit)?.text
}

// A symbol that is coherent (factor one), and one that names a base unit (`m`, `kg`, `s`)
const coherent = (unit: Unit): boolean => unit.exponent === 0 && (unit as UnitImpl).decimal
const baseSymbol = (symbol: string, unit: Unit): boolean =>
  coherent(unit) && pureName(unit) === symbol &&
  unit.dimension.exponents.length === 1 && unit.dimension.exponents[0][1] === 1

// The plainest pair `a^i/b^k` or `a^i·b^j`, or power `a^i` of an inverse symbol, writing `unit` (quantity-spec TW23): `a` a symbol of a dimension, at the
// first power when of several base dimensions, `b` of one base dimension at a positive power, another than `a`'s
// (`V/m`, `J/kg`, `mol/L`, `kW·m^3`; never `N/J`, `m/mL`, `kN^3/L`). The fewest symbols that are not coherent first
// (`kW·m^3`, not `MW·L`), then the smallest `i + |j|`, then no prefix in the denominator (NIST SP 811 6.2.5: `MV/m`,
// not `V/µm`; `km/s`, not `m/ms`), then the most that name base units, then the vocabulary's order
const plainestPair = (
  lexicon: Lexicon,
  unit: Unit
): { readonly first: string; readonly a: Unit; readonly i: number; readonly text: string } | undefined => {
  const whole = lexicon.whole ?? lexicon
  const index = powerIndex(whole)
  // in a view, only writings it admits compete (quantity-spec D88)
  const admit = lexicon.admit
  let best: { readonly first: string; readonly a: Unit; readonly i: number; readonly text: string } | undefined
  let bestScore = Infinity
  for (const [first, a] of whole.names) {
    // the first symbol of any dimension (`V`, `Wh`), the second, from the index, of one base dimension (`m`, `h`)
    if (Dimension.isDimensionless(a.dimension)) continue
    // a power of a symbol of one base dimension at a negative power, one symbol (`GHz^2`, quantity-spec D70), ranked
    // with the pairs, before those of the same first symbol
    const own = a.dimension.exponents
    if (own.length === 1 && own[0][1] < 0) {
      for (let i = 2; i <= 3; i++) {
        if (!UnitEquivalence(raiseUnit(a, i), unit)) continue
        const score = (coherent(a) ? 0 : 1) * 1000 + i * 100 + 2
        if (score < bestScore && admit(power(first, i))) {
          bestScore = score
          best = { first, a, i, text: power(first, i) }
        }
      }
    }
    // a symbol of several base dimensions at the first power only (`MV/m`, never `kN^3/L`)
    for (let i = 1; i <= (pureName(a) === undefined ? 1 : 3); i++) {
      const rest = index.get(unitKey(divideUnit(unit, raiseUnit(a, i))))
      if (rest === undefined) continue
      for (const [second, j] of rest) {
        const b = lexicon.tokens.get(second)!
        // the other dimension: two symbols of one say nothing one alone could not (`k€^2/€`, `m/mL`)
        if (Dimension.Equivalence(a.dimension, b.dimension) || pureName(a) === pureName(b)) continue
        const score = ((coherent(a) ? 0 : 1) + (coherent(b) ? 0 : 1)) * 1000 + (i + Math.abs(j)) * 100 +
          (j < 0 && !coherent(b) ? 10 : 0) + 2 - (baseSymbol(first, a) ? 1 : 0) - (baseSymbol(second, b) ? 1 : 0)
        const text = j < 0 ? `${power(first, i)}/${power(second, -j)}` : `${power(first, i)}·${power(second, j)}`
        if (score < bestScore && admit(text)) {
          bestScore = score
          best = { first, a, i, text }
        }
      }
    }
  }
  return best
}

// A number of dimension one, written alone where the codec reads an amount alone; with no special name for one
const alone = (lexicon: Lexicon): undefined =>
  lexicon.notation.read.unitless
    ? undefined
    : invalid("the codec reads no amount without a unit, and a number has no unit to write", "unreadable")

// How the vocabulary writes a unit the codec chose without naming it, a base unit or a compact candidate (quantity-spec
// D78): no token for the unit one, else its symbol, else a composition (a compact candidate: a power or a pair of the
// vocabulary's symbols by construction), else the base unit's normal form, where it reads back
const vocabularyToken = (lexicon: Lexicon, unit: Unit): string | undefined => {
  // The unit one is not written (SI Brochure 5.4.7): a number of dimension one is written alone, never by a special
  // name for one (`rad`, `sr` say which quantity is meant, which a number does not), where the codec reads it so
  if (coherent(unit) && Dimension.isDimensionless(unit.dimension)) return alone(lexicon)
  const token = tokenOf(lexicon, unit)
  if (token !== undefined) return token
  // a kind no symbol names, by a writing of its kind (quantity-spec D88: `N·m`)
  if (lexicon.ofKind && coherent(unit)) {
    const text = plainestPair(lexicon, unit)?.text
    if (text !== undefined) return text
  }
  if (!coherent(unit)) {
    // a compact candidate, added only where it is written (compactChoices)
    return composedToken(lexicon, unit)!
  }
  // The normal form reads back when each of its names is a token for that very base dimension, its exponents
  // within the reader's bound
  for (const [name, exponent] of unit.dimension.exponents) {
    if (Math.abs(exponent) > maximumUnitExponent) {
      return invalid(`the unit ${formatUnit(unit)} has an exponent past what the codec reads`, "out-of-range")
    }
    const named = lexicon.tokens.get(name)
    if (
      named === undefined || named.exponent !== 0 || !(named as UnitImpl).decimal ||
      !Dimension.Equivalence(named.dimension, dimensionNamed(name))
    ) {
      return invalid(`the vocabulary cannot write the unit ${formatUnit(unit)}`, "unreadable")
    }
  }
  return Dimension.format(unit.dimension)
}

// Digits without separators: the common case, with no grouping work at all
const plainAmount = (decimal: string) => (digits: Digits, exponent: number): string => {
  if (exponent === 0) return String(digits)
  if (typeof digits === "number" && exponent < 0 && exponent >= -15) {
    // Whole and fractional parts by exact integer arithmetic: no digit string to slice
    splitAmount(digits, exponent)
    return digits < 0 ? `-${splitWhole}${decimal}${splitFraction}` : `${splitWhole}${decimal}${splitFraction}`
  }
  const negative = digits < 0
  const text = String(negative ? -digits : digits)
  const sign = negative ? "-" : ""
  if (exponent > 0) return signDigits(digits) === 0 ? "0" : sign + text + "0".repeat(exponent)
  const whole = text.length + exponent
  return whole > 0
    ? sign + text.slice(0, whole) + decimal + text.slice(whole)
    : sign + "0" + decimal + "0".repeat(-whole) + text
}

// A symbol's unit, or a unit written of symbols (`km/h`), as the vocabulary reads it
// The unit a symbol names when written: the encoder's, which a pair writes only where its decoder reads the symbol as
// that very unit (quantity-spec D74); undefined otherwise
const writtenUnit = (lexicon: Lexicon, token: string): Unit | undefined => {
  if (lexicon.encoder === undefined) return namedUnit(lexicon, token)
  const unit = namedUnit(lexicon.encoder, token)
  const read = namedUnit(lexicon, token)
  return unit !== undefined && read !== undefined && UnitEquivalence(read, unit) ? unit : undefined
}

const namedUnit = (lexicon: Lexicon, token: string): Unit | undefined => {
  const unit = lexicon.tokens.get(token)
  if (unit !== undefined) return unit
  const parsed = parseUnit(token, lexicon)
  return Result.isSuccess(parsed) ? parsed.success : undefined
}

// The unit a codec prefers for the dimension of `unit`, else `unit` itself
// A dimension in its normal form (`m·s^-1`), as units are keyed when written
// Refused through the codec's own failure, so that its message reads as the codec's others
const checkChoiceKey = (dimension: string, fail: (message: string) => never): Dimension.Dimension => {
  if (dimension === dimensionlessKey) return Dimension.dimensionless
  const parsed = Dimension.parse(dimension)
  if (Result.isFailure(parsed) || Dimension.format(parsed.success) !== dimension) {
    return fail(
      `invalid dimension ${
        JSON.stringify(dimension)
      } in unit: a key of unit is a dimension as Dimension.format writes it (m, m·s^-1), not a unit`
    )
  }
  return parsed.success
}

// A unit a value may be written in: one of it, and its token, named when first written (a name may fail: a unit the
// vocabulary cannot write fails where it is written, not where the codec is made)
interface Rung {
  readonly one: QuantityImpl
  readonly name: () => string | undefined
  written: Written | undefined
}

// A unit written: the unit, its token, and what follows the amount, joined once
export interface Written {
  readonly unit: UnitImpl
  readonly token: string | undefined
  readonly tail: string
}

const rung = (unit: Unit, name: () => string | undefined): Rung => ({
  one: unchecked(unit, 1, 0) as QuantityImpl,
  name,
  written: undefined
})

// The lexicon a value of a kind, or of none, is written with (quantity-spec D88): never in a text naming another kind.
// A value of a kind in the texts naming it, where the codec has some (`Sv` though `Gy` writes its unit, `N·m`); a
// value of no kind, or of a kind with none, in the texts naming no kind (`s^-1`, not `Hz`). A codec naming no
// kind writes every value with its own lexicon
const viewFor = (lexicon: Lexicon, kind: string | undefined): Lexicon => {
  const kinds = lexicon.kinds
  if (kinds === undefined) return lexicon
  if (kind === undefined) return lexicon.plainView ??= makeView(lexicon, (text) => !kinds.has(text), undefined)
  const views = lexicon.views ??= new Map()
  const cached = views.get(kind)
  if (cached !== undefined) return cached
  let named = false
  for (const k of kinds.values()) named ||= k === kind
  return internal.remember(
    views,
    parsedLimit,
    kind,
    named ? makeView(lexicon, (text) => kinds.get(text) === kind, kind) : viewFor(lexicon, undefined)
  )
}

// A view's symbols: the lexicon's it admits (every symbol, \`Sv\` though \`Gy\` writes its unit), in its order
const makeView = (lexicon: Lexicon, admit: (text: string) => boolean, kind: string | undefined): Lexicon => {
  const names = lexicon.names.filter(([text]) => admit(text))
  const view = new Lexicon(lexicon.dimensions, lexicon.tokens, names, lexicon.notation, lexicon)
  view.encoder = lexicon.encoder
  view.admit = admit
  view.ofKind = kind !== undefined
  view.kind = kind
  view.whole = lexicon
  return view
}

// A text a codec's preferred unit may be written in for the view's values: one naming their kind, or none
const admitted = (lexicon: Lexicon, text: string): boolean => {
  const kind = lexicon.kinds?.get(text)
  return kind === undefined || kind === lexicon.kind
}

const writtenOf = (lexicon: Lexicon, rung: Rung): Written => {
  if (rung.written !== undefined) return rung.written
  const token = rung.name()
  return rung.written = {
    unit: rung.one.unit as UnitImpl,
    token,
    tail: token === undefined ? "" : lexicon.notation.space + token
  }
}

// The units a codec writes a dimension's values in, largest first, a function of the value alone (quantity-spec D78):
// one for the base unit and a symbol preferred; a ladder's (D73) or compact's (TW22) chosen by magnitude. Zero, and an
// amount reaching none, have their own; `decimal` when every one is a power of ten of the base unit
export interface Choices {
  readonly rungs: ReadonlyArray<Rung>
  readonly zero: Rung
  readonly none: Rung
  readonly decimal: boolean
  readonly precision: Precision | undefined
}

const single = (lexicon: Lexicon, one: Rung, dimension: Dimension.Dimension): Choices => ({
  rungs: [one],
  zero: one,
  none: one,
  decimal: true,
  precision: precisionFor(lexicon.notation, dimension)
})

// The largest unit a value's magnitude reaches; zero and an amount reaching none have theirs
const pick = (choices: Choices, self: QuantityImpl): Rung => {
  const rungs = choices.rungs
  if (rungs.length === 1) return rungs[0]
  if (signDigits(self.digits) === 0) return choices.zero
  // Held in a power of ten, the amount reaches 10^k when its order of magnitude, its digits' count less one with the
  // exponents, is k or more
  if (choices.decimal && (self.unit as UnitImpl).decimal) {
    const order = digitCount(absDigits(self.digits)) - 1 + self.exponent + self.unit.exponent
    for (const one of rungs) if (order >= one.one.unit.exponent) return one
    return choices.none
  }
  const magnitude = unchecked(self.unit, absDigits(self.digits), self.exponent) as QuantityImpl
  for (const one of rungs) if (compareValues(magnitude, one.one) >= 0) return one
  return choices.none
}

// The choices of a codec for a dimension, found once: by its unit option, `base`, `compact`, or a map (a symbol, a
// ladder; a dimension it leaves out, or none of whose symbols a pair's decoder reads alike (D74), in the base unit)

const choicesOf = (lexicon: Lexicon, dimension: Dimension.Dimension): Choices => {
  const choice = lexicon.notation.unit
  if (choice === "compact") return compactChoices(lexicon, dimension)
  const byDimension = lexicon.choices ??= new Map()
  const cached = byDimension.get(dimension)
  if (cached !== undefined) return cached
  const base = uncheckedUnit(dimension, 0)
  const inBase = single(lexicon, rung(base, () => vocabularyToken(lexicon, base)), dimension)
  const key = dimensionKey(dimension)
  // Own properties only: a dimension may be named like a prototype property
  const entry = choice === "base" || !Object.hasOwn(choice, key) ? undefined : choice[key]
  let choices = inBase
  if (typeof entry === "string") {
    // A symbol preferred is written as the codec names it, the codec's reader reading it (TW22, D73)
    const unit = admitted(lexicon, entry) ? writtenUnit(lexicon, entry) : undefined
    if (unit !== undefined) choices = single(lexicon, rung(unit, () => entry), dimension)
  } else if (entry !== undefined) {
    // A ladder's units, largest first, each with the symbol listed; its symbols checked when the codec was made
    const rungs = entry.flatMap((symbol) => {
      const unit = admitted(lexicon, symbol) ? writtenUnit(lexicon, symbol) : undefined
      return unit === undefined ? [] : [rung(unit, () => symbol)]
    }).sort((a, b) => compareValues(b.one, a.one))
    if (rungs.length > 0) {
      const smallest = rungs[rungs.length - 1]
      choices = {
        rungs,
        // zero in the base unit when listed, as `compact` writes it; an amount reaching none in the smallest
        zero: rungs.find((one) => coherent(one.one.unit)) ?? smallest,
        none: smallest,
        decimal: rungs.every(({ one }) => {
          const impl = one.unit as UnitImpl
          return impl.numerator === BigInt(1) && impl.denominator === BigInt(1)
        }),
        precision: inBase.precision
      }
    }
  }
  return internal.remember(byDimension, parsedLimit, dimension, choices)
}

// A writer assembled once per codec from the pieces its options need
const makeWriter = (lexicon: Lexicon): Writer => {
  const notation = lexicon.notation
  // A vocabulary or a decoder writes nothing: how an amount with no finite decimal is written is the codec's to
  // state (quantity-spec D79); types refuse one, this is for a value typed away
  if (notation.write === undefined) {
    invalid(
      `a vocabulary writes nothing: make a codec stating its write, "fraction" or a precision (quantity-spec D79)`
    )
  }
  const digitsOf = notation.group === ""
    ? plainAmount(notation.decimal)
    : (digits: Digits, exponent: number) => writeAmount(digits, exponent, notation)
  const amountOf = (digits: Digits, exponent: number, precision: Decimals | undefined): string => {
    if (precision === undefined) {
      // `strip` fills the register first; reading it in the same argument list would see the old value
      const e = strip(digits, exponent)
      return digitsOf(strippedDigits, e)
    }
    const scale = precision.scale
    const k = exponent + scale
    // Plain-number digits padded by a power of ten need no division
    const padded = typeof digits === "number" && k >= 0 && k < 16 ? digits * powersOfTen[k] : NaN
    const rounded = Number.isSafeInteger(padded) ? padded : divideShifted(digits, k, 1, precision.mode)
    const minimum = precision.minimum
    if (minimum === undefined || minimum >= scale) return digitsOf(rounded, -scale)
    // Trailing zeros dropped down to the minimum number of decimals
    const e = strip(rounded, -scale)
    return e > -minimum ? digitsOf(shift(strippedDigits, e + minimum), -minimum) : digitsOf(strippedDigits, e)
  }
  // Each dimension's choices for values of no kind, at hand for this writer
  const choices = new Map<Dimension.Dimension, Choices>()
  const plain = viewFor(lexicon, undefined)
  const space = notation.space
  const before = notation.position === "before"
  const parentheses = notation.negative === "parentheses"
  // A unit before the amount, or negatives in parentheses: the sign moves out of the amount
  const layout = (amount: string, token: string | undefined): string => {
    const negative = amount.charCodeAt(0) === 45
    const magnitude = negative ? amount.slice(1) : amount
    // Its digits would run into the amount's
    if (before && space === "" && token !== undefined && isDigitCode(token.charCodeAt(token.length - 1))) {
      return invalid(
        `the unit ${token} ends with a digit: it cannot be written before the amount without a space`,
        "unreadable"
      )
    }
    const text = token === undefined ? magnitude : before ? token + space + magnitude : magnitude + space + token
    return !negative ? text : parentheses ? "(" + text + ")" : "-" + text
  }
  const usual = !before && !parentheses
  return (self) => {
    const from = self.unit as UnitImpl
    const dimension = from.dimension
    // a value of a kind with its kind's view (quantity-spec D88); of none, with the view at hand
    const kind = from.kind
    const view = kind === undefined ? plain : viewFor(lexicon, kind)
    let these = kind === undefined ? choices.get(dimension) : choicesOf(view, dimension)
    if (these === undefined) these = internal.remember(choices, parsedLimit, dimension, choicesOf(plain, dimension))
    let chosen = pick(these, self)
    // A unit chosen by magnitude is that of the amount written, rounded: `999.6 m` to no decimals is `1 km`, not
    // `1000 m`, which would be written `1 km` once read back; an amount rounded to zero goes to the zero's unit.
    // A precision counts decimals of the unit written, so another unit rounds anew: chosen again until the unit
    // is the one of its own rounded amount (6.05 mm to tens is 10 mm, then 0.605 cm to tens is 0 cm, then 0 m)
    const precision = these.precision
    if (precision !== undefined && these.rungs.length > 1) {
      // At most two steps: a compact amount is at least one, and stays so rounded to a scale of zero or more
      for (let step = 0; step < 3; step++) {
        const unit = chosen.one.unit as UnitImpl
        const decimals = decimalsIn(precision, self, unit)
        const rounded = unchecked(unit, roundedIn(self, unit, decimals.scale, decimals.mode), -decimals.scale)
        const again = pick(these, rounded as QuantityImpl)
        if (again === chosen) break
        chosen = again
      }
    }
    const { tail, token: written, unit: target } = writtenOf(view, chosen)
    const decimals = precision === undefined ? undefined : decimalsIn(precision, self, target)
    let amount: string
    inexact = false
    if (from.decimal && target.decimal) {
      amount = amountOf(self.digits, exponentIn(self, target), decimals)
      if (usual && kind === undefined && precision === undefined && these.rungs.length === 1) {
        const slot = (((from.dimension as unknown as { readonly hash: number }).hash >>> 0) ^ (from.exponent * 5)) & 15
        const units = lexicon.fastWriteUnits ??= new Array(16)
        const tails = lexicon.fastWriteTails ??= new Array(16)
        const deltas = lexicon.fastWriteExpDeltas ??= new Array(16)
        const muls = lexicon.fastWriteMuls ??= new Array(16)
        units[slot] = from
        tails[slot] = written === undefined ? "" : tail
        deltas[slot] = from.exponent - target.exponent
        muls[slot] = 1
        lexicon.fastWriteDigits = digitsOf
      }
    } else {
      const e = convertDigits(self.digits, self.exponent, from, target)
      if (e !== undefined) {
        amount = amountOf(convertedDigits, e, decimals)
        if (
          usual && kind === undefined && precision === undefined && these.rungs.length === 1 &&
          target.decimal && from.denominator === 1n && from.numerator <= 100_000n
        ) {
          const slot = (((from.dimension as unknown as { readonly hash: number }).hash >>> 0) ^ (from.exponent * 5)) &
            15
          const units = lexicon.fastWriteUnits ??= new Array(16)
          const tails = lexicon.fastWriteTails ??= new Array(16)
          const deltas = lexicon.fastWriteExpDeltas ??= new Array(16)
          const muls = lexicon.fastWriteMuls ??= new Array(16)
          units[slot] = from
          tails[slot] = written === undefined ? "" : tail
          deltas[slot] = from.exponent - target.exponent
          muls[slot] = Number(from.numerator)
          lexicon.fastWriteDigits = digitsOf
        }
      } else if (decimals !== undefined) {
        amount = amountOf(roundedIn(self, target, decimals.scale, decimals.mode), -decimals.scale, decimals)
      } else {
        // No precision for the dimension: its write is "fraction" (D79), every codec stating one
        amount = fractionOf(self, target)
      }
    }
    // A precision by "unnecessary" writes a value only as it is (D79)
    if (inexact) {
      return new QuantityError({
        message: `${format(self)} is not a multiple of ${decimals!.scale} decimals in ${formatUnit(target)}: it rounds`,
        reason: "inexact"
      })
    }
    if (!usual) return layout(amount, written)
    return written === undefined ? amount : amount + tail
  }
}

/**
 * Writes a quantity as text that `decode` reads back with the same
 * vocabulary, failing with `QuantityError` when the vocabulary cannot name
 * its unit.
 *
 * **Details**
 *
 * The text depends on the value alone, never on the unit it was read or
 * computed in: the codec's `unit` option chooses the unit, the base unit by
 * default. A unit the codec names is written as named; a base unit with its
 * symbol, else its dimension's normal form, which needs every base dimension
 * declared; a compact unit with no symbol as a power of one symbol or two
 * symbols of different dimensions (`ms^2`, `MV/m`), the plainest. Only text
 * the codec's own reader takes is written.
 *
 * **Example** (Round-tripping through a vocabulary)
 *
 * ```ts import.meta.vitest
 * import { Result } from "effect"
 * import { QuantityCodec } from "@lescommitters/effect-quantity"
 *
 * const vocabulary = QuantityCodec.vocabulary({ EUR: { "k€": 3 }, seat: {} })
 *
 * const price = QuantityCodec.decodeUnsafe("1.5 k€/seat", vocabulary)
 * // the base unit by default: the text depends on the value alone
 * const exactly = QuantityCodec.codec(vocabulary, { write: "fraction" })
 * Result.getOrThrow(QuantityCodec.encode(price, exactly)) // => "1500 EUR·seat^-1"
 * const inKilo = QuantityCodec.codec(vocabulary, { unit: { EUR: "k€" }, write: "fraction" })
 * Result.getOrThrow(QuantityCodec.encode(QuantityCodec.decodeUnsafe("2000 EUR", vocabulary), inKilo)) // => "2 k€"
 * ```
 *
 * @see {@link decode} for the inverse operation
 * @stability unstable
 * @category converting
 * @since 0.1.0
 */
export const encode: {
  <D extends string>(
    encoder: Encoder<D> | ReadsOnly
  ): <E extends Exponents>(self: Quantity<E> & Encodable<E, D>) => Result.Result<string, QuantityError>
  <E extends Exponents, D extends string>(
    self: Quantity<E>,
    encoder: (Encoder<D> & Encodable<E, D>) | ReadsOnly
  ): Result.Result<string, QuantityError>
} = dual(
  2,
  (self: Quantity, encoder: Encoder): Result.Result<string, QuantityError> => writeWith(lexiconOf(encoder), self)
)

// A quantity an encoder can write: built from its dimensions, or of dimensions known only at runtime
type Encodable<E, D extends string> = string extends keyof E ? unknown
  : [D] extends [never] ? unknown
  : [Exclude<keyof E, D>] extends [never] ? unknown
  : { readonly "dimensions the encoder does not write": Exclude<keyof E, D> }

// What other internal modules use of this one. They import these aliases, never the declarations: V8 reads an
// exported binding through a checked module cell on every use, even inside its own module, and on hot paths that
// costs inlining (sum ran ~20% slower). Hot paths stay within one module for the same reason.
export const invalid$ = invalid
export const attempt$ = attempt
export const UnitImpl$ = UnitImpl
export type UnitImpl$ = UnitImpl
export const bigOne$ = bigOne
export const tenTo$ = tenTo
export const uncheckedUnit$ = uncheckedUnit
export const maximumFactorBits$ = maximumFactorBits
export const factoredUnit$ = factoredUnit
export const raiseUnit$ = raiseUnit
export const dimensionNamed$ = dimensionNamed
export const powersOfTen$ = powersOfTen
export const demote$ = demote
export const negateDigits$ = negateDigits
export const signDigits$ = signDigits
export const absDigits$ = absDigits
export const divideDigits$ = divideDigits
export const divideShifted$ = divideShifted
export const strip$ = strip
export const QuantityImpl$ = QuantityImpl
export type QuantityImpl$ = QuantityImpl
export const unchecked$ = unchecked
export const digitCount$ = digitCount
export const compareValues$ = compareValues
export const roundedIn$ = roundedIn
export const add$ = add
export const groupDigits$ = groupDigits
export const interpretedWriter$ = interpretedWriter
export const power$ = power
export const alone$ = alone
export const namedUnit$ = namedUnit
export const checkChoiceKey$ = checkChoiceKey
export const writtenOf$ = writtenOf
export const viewFor$ = viewFor
// A quantity whose unit names \`kind\`, or none: the same digits, itself when its unit names it (QuantityKind)
export const ofKind$ = (self: Quantity, kind: string | undefined): Quantity => {
  const impl = self as QuantityImpl
  return impl.unit.kind === kind ? self : unchecked(withKind(impl.unit, kind), impl.digits, impl.exponent)
}
export const choicesOf$ = choicesOf
