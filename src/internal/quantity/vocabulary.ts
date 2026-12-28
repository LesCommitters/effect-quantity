// Quantity, internal: vocabulary. The public module is src/Quantity.ts, which re-exports what it states
import { dual } from "effect/Function"
import type { Inspectable } from "effect/Inspectable"
import type { Pipeable } from "effect/Pipeable"
import { hasProperty } from "effect/Predicate"
import * as Result from "effect/Result"
import * as Dimension from "../../Dimension.ts"
import * as internal from "../../internal/dimension.ts"
import {
  type groupSeparators$ as groupSeparators,
  type Notation,
  plain$ as plain,
  type unitSeparators$ as unitSeparators
} from "./codec.ts"
import {
  attempt$ as attempt,
  bigOne$ as bigOne,
  type Choices,
  dimensionNamed$ as dimensionNamed,
  type Exponents,
  factoredUnit$ as factoredUnit,
  formatUnit,
  invalid$ as invalid,
  maximumFactorBits$ as maximumFactorBits,
  type Quantity,
  type QuantityError,
  tenTo$ as tenTo,
  uncheckedUnit$ as uncheckedUnit,
  type Unit,
  UnitEquivalence,
  type UnitImpl$ as UnitImpl,
  type Writer
} from "./quantity.ts"

// ---------------------------------------------------------------------------
// Vocabularies
// ---------------------------------------------------------------------------

const VocabularyTypeId = "~effect/Quantity/Vocabulary"

/**
 * The vocabulary that units are read and written with: base dimensions, each
 * with its symbols, and dimensionless symbols such as `%`.
 *
 * **Details**
 *
 * A vocabulary is made by `vocabulary`, or by `makeVocabulary` for a
 * definition known only at runtime; both reject inconsistent definitions, so
 * every `Vocabulary` value is consistent. `units` holds each symbol's unit and
 * each dimension's base unit, typed for a literal definition.
 *
 * A vocabulary reads (`decode`), but writes nothing by itself: how an amount
 * with no finite decimal is written is a choice, so a codec states it
 * (`codec(vocabulary, { write: "fraction" })`, quantity-spec D79).
 *
 * @see {@link vocabulary} for the definition and its checks
 * @see {@link parseUnit} for the accepted syntax
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export interface Vocabulary<Units extends UnitTable = any> extends Decoder<Units, PlainMarks> {
  readonly dimensions: ReadonlyArray<string>
}

/**
 * What a codec is made from, or merged: a vocabulary, which reads, or a
 * codec, which reads and writes.
 *
 * @stability unstable
 * @category models
 * @since 0.3.0
 */
export type CodecBase<Units extends UnitTable = any, M extends Marks = any> = Decoder<Units, M> & {
  readonly dimensions: ReadonlyArray<string>
}

/**
 * What `merge` gives: a codec when either side writes, its `write` the
 * merge's; else a vocabulary, which only reads.
 *
 * @stability unstable
 * @category models
 * @since 0.3.0
 */
export type Merged<S, T, Units extends UnitTable, M extends Marks> = S extends Encoder<any, any> ? Codec<Units, M>
  : T extends Encoder<any, any> ? Codec<Units, M>
  : Vocabulary<Units>

/**
 * The tokens of a vocabulary and their units.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type UnitTable = { readonly [token: string]: Unit }

/**
 * The base dimensions of a table of units: those its quantities are built
 * from.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type DimensionsOf<Units> = {
  [K in keyof Units]: Units[K] extends Unit<infer E> ? keyof E & string : never
}[keyof Units]

/**
 * How amounts are marked in text: the decimal and group separators, the
 * grouping, the space before or after the unit, where the unit goes, and how
 * negatives are written. An encoder and a decoder that agree on them can be
 * composed.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export interface Marks {
  readonly decimal: "." | ","
  readonly group: typeof groupSeparators[number]
  readonly grouping: "thousands" | "indian"
  readonly space: typeof unitSeparators[number]
  readonly position: "after" | "before"
  readonly negative: "minus" | "parentheses"
}

/**
 * The marks of a vocabulary: `.` for decimals, no groups, a space, the unit
 * after the amount, a minus sign.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export interface PlainMarks extends Marks {
  readonly decimal: "."
  readonly group: ""
  readonly grouping: "thousands"
  readonly space: " "
  readonly position: "after"
  readonly negative: "minus"
}

declare const EncoderVariance: unique symbol
declare const DecoderVariance: unique symbol

/**
 * Writes quantities as text: `encode` with it. It writes any quantity built
 * from its dimensions `D`, so an encoder of more dimensions stands for one of
 * fewer: `Encoder` is contravariant in `D`. `Encoder`, that is
 * `Encoder<never>`, is the type of every encoder: dimensions known only at
 * runtime are `never`, and `encode` checks them when it runs.
 *
 * @see {@link encoder} for making one
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export interface Encoder<D extends string = never, M extends Marks = any> extends Pipeable, Inspectable {
  readonly [VocabularyTypeId]: typeof VocabularyTypeId
  readonly [EncoderVariance]: { readonly _Dimensions: (_: D) => void; readonly _Marks: M }
}

/**
 * Reads quantities from text: `decode` with it. What it reads is built from
 * its units' dimensions, so a decoder of fewer units stands for one of more:
 * `Decoder` is covariant in its units.
 *
 * @see {@link decoder} for making one
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export interface Decoder<Units extends UnitTable = UnitTable, M extends Marks = any> extends Pipeable, Inspectable {
  readonly [VocabularyTypeId]: typeof VocabularyTypeId
  readonly [DecoderVariance]: { readonly _Marks: M }
  readonly units: Units
}

/**
 * An encoder and a decoder of the same units and marks: what one writes, the
 * other reads back.
 *
 * @see {@link codec} for making one
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export interface Codec<Units extends UnitTable = any, M extends Marks = any>
  extends Encoder<EncodedDimensions<Units>, M>, Decoder<Units, M>
{
  readonly dimensions: ReadonlyArray<string>
}

// The dimensions an encoder of these units writes: never, when they are known only at runtime
export type EncodedDimensions<Units> = string extends keyof Units ? never : DimensionsOf<Units>

/**
 * The dimensions of what a decoder reads: built from its dimensions, with
 * exponents known only at runtime (some of them zero, so absent). `refine`
 * gives them their exact type.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Decoded<Units> = string extends keyof Units ? Exponents
  : { readonly [K in DimensionsOf<Units>]: number }

/**
 * The definition of a vocabulary: each base dimension name, or derived
 * dimension in normal form, maps its symbols to their powers of ten or to
 * exact factors written as text; the key `"1"` holds dimensionless symbols.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export interface VocabularyDefinition {
  readonly [dimension: string]: { readonly [symbol: string]: number | string }
}

// oxlint-disable-next-line typescript/no-unsafe-declaration-merging
interface Lexicon extends Omit<Vocabulary, "pipe"> {}

// A lexicon that is no view writes in every text it names
const admitsAll = (_: string): boolean => true

// The vocabulary's own representation: its tokens, its names for writing, and its parse caches
// oxlint-disable-next-line typescript/no-unsafe-declaration-merging
class Lexicon extends internal.Value {
  readonly dimensions: ReadonlyArray<string>
  readonly units: { readonly [token: string]: Unit }
  // Tokens to units: dimension names and symbols, which are distinct
  readonly tokens: ReadonlyMap<string, Unit>
  // Units to tokens for writing, symbols first
  readonly names: ReadonlyArray<readonly [string, Unit]>
  // Parse results by input, bounded, made on the first read: units and quantities are immutable, so they are shared
  parsedUnits: Map<string, Result.Result<Unit, QuantityError>> | undefined = undefined
  parsedQuantities: Map<string, Result.Result<Quantity, QuantityError>> | undefined = undefined
  // The texts last read and their results, in pairs: a small cache that needs no hashing
  recent: Array<unknown> | undefined = undefined
  // 4-slot direct-mapped unit cache for readSimple (handles interleaved polymorphic streams without thrashing)
  lastUnitTexts: Array<string | undefined> | undefined = undefined
  lastUnits: Array<Unit | undefined> | undefined = undefined
  // 4-slot direct-mapped writer fast path (handles interleaved units and bypasses Error.stackTraceLimit try/finally)
  fastWriteUnits: Array<Unit | undefined> | undefined = undefined
  fastWriteTails: Array<string> | undefined = undefined
  fastWriteExpDeltas: Array<number> | undefined = undefined
  fastWriteMuls: Array<number> | undefined = undefined
  fastWriteDigits: ((digits: number | bigint, exponent: number) => string) | undefined = undefined
  // Tokens by their lower case, for codecs reading units in any case; made on first use
  folded: Map<string, Unit> | undefined = undefined
  // A pair's encoder: the units its symbols name when written (writtenUnit); undefined for one codec
  encoder: Lexicon | undefined = undefined
  // The powers of its symbols (`a^j`, `j` in ±1, ±2, ±3) by unit, for writing composite units; made on first use
  powers: Map<string, Array<readonly [string, number]>> | undefined = undefined
  // The kinds unit texts name (withKinds): `Gy` absorbed dose, `N·m` moment of force
  kinds: ReadonlyMap<string, string> | undefined = undefined
  // The lexicons values are written with by their kind (quantity-spec D88, viewFor): of a kind, of none; made on first use
  views: Map<string, Lexicon> | undefined = undefined
  plainView: Lexicon | undefined = undefined
  // In a view: the texts it writes in, whether they name its kind (else none), its kind, and the lexicon whose symbols
  // compose units
  admit: (text: string) => boolean = admitsAll
  ofKind = false
  kind: string | undefined = undefined
  whole: Lexicon | undefined = undefined
  // How numbers are written and read, and its pattern for amounts
  readonly notation: Notation
  readonly largestScale: number
  // Built on first use: a codec pays only for what it does
  pattern: RegExp | undefined = undefined
  writer: Writer | undefined = undefined
  // The interpreted writer, kept apart so that a compiled writer can fall back on it
  interpreted: Writer | undefined = undefined
  // The units its writer chooses among by dimension, and those `compact` chooses among (choicesOf, compactChoices)
  choices: Map<Dimension.Dimension, Choices> | undefined = undefined
  compact: Map<Dimension.Dimension, Choices> | undefined = undefined
  constructor(
    dimensions: ReadonlyArray<string>,
    tokens: ReadonlyMap<string, Unit>,
    names: ReadonlyArray<readonly [string, Unit]>,
    notation: Notation,
    // Shared with the vocabulary a codec derives from
    from?: Lexicon
  ) {
    super()
    this.dimensions = dimensions
    this.tokens = tokens
    this.names = names
    this.notation = notation
    if (from !== undefined) {
      this.units = from.units
      this.largestScale = from.largestScale
      this.kinds = from.kinds
    } else {
      this.units = Object.fromEntries(tokens)
      let largest = 0
      for (const [, unit] of tokens) largest = Math.max(largest, Math.abs(unit.exponent))
      this.largestScale = largest
    }
  }
  declare readonly [VocabularyTypeId]: typeof VocabularyTypeId
  override toString() {
    return `Vocabulary(${this.names.map(([name]) => name).join(", ")})`
  }
  toJSON() {
    return {
      _id: "Vocabulary",
      units: Object.fromEntries(this.names.map(([name, unit]) => [name, formatUnit(unit)]))
    }
  }
}
// The brand, as data on the prototype: the guards test its presence, nothing reads it
Object.defineProperty(Lexicon.prototype, VocabularyTypeId, { value: VocabularyTypeId })

// The lexicon behind a vocabulary; refuses, clearly, a plain object passed by untyped code
const lexiconOf = (vocabulary: Encoder | Decoder): Lexicon =>
  vocabulary instanceof Lexicon ? vocabulary : invalid("expected a Vocabulary made by QuantityCodec.vocabulary")

const parsedLimit = 1024

const cachedLength = 256

const unitsCache = (lexicon: Lexicon): Map<string, Result.Result<Unit, QuantityError>> =>
  lexicon.parsedUnits ??= new Map()

const quantitiesCache = (lexicon: Lexicon): Map<string, Result.Result<Quantity, QuantityError>> =>
  lexicon.parsedQuantities ??= new Map()

const dimensionlessKey = "1"

// A token of a vocabulary: a valid name that is not only digits, which digit groups would make ambiguous
// Characters of numbers and their layout: digits, signs, marks, parentheses, fraction characters, spaces; and the
// invisible ones (controls, formats such as a soft hyphen or a direction mark, variation selectors), which would let
// `m\u00ad` look like `m` yet read as another unit
const numberCharacters = /[\p{Nd}\p{No}\s.,'’+\-−–×()\p{Cc}\p{Cf}\ufe00-\ufe0f\u{e0100}-\u{e01ef}]/u

const numberLike = (symbol: string): boolean => numberCharacters.test(symbol)

const isToken = (name: string): boolean => Dimension.isValidName(name) && !/^\d+$/.test(name)

// The unit of a factor written `"1609.344"` or `"1/3"`; undefined when the text is not a positive one
const vocabularyFactor = (dimension: Dimension.Dimension, text: string): Unit | undefined => {
  const fraction = /^(\d{1,1000})\/(\d{1,1000})$/.exec(text)
  if (fraction !== null) {
    const n = BigInt(fraction[1])
    const d = BigInt(fraction[2])
    return n > BigInt(0) && d > BigInt(0) ? factoredUnit(dimension, 0, n, d) : undefined
  }
  const decimal = /^(\d{1,1000})(?:\.(\d{1,1000}))?$/.exec(text)
  if (decimal === null) return undefined
  const decimals = decimal[2] ?? ""
  const n = BigInt(decimal[1] + decimals)
  return n > BigInt(0) ? factoredUnit(dimension, -decimals.length, n, bigOne) : undefined
}

// A key naming a derived dimension in normal form, `m^3` or `kg·m·s^-2`, rather than a base dimension
const isDerivedKey = (name: string): boolean => name.includes("·") || name.includes("^")

const derivedDimension = (
  name: string,
  dimensions: ReadonlyArray<string>,
  fail: (message: string) => never
): Dimension.Dimension => {
  const parsed = Dimension.parse(name)
  if (Result.isFailure(parsed) || Dimension.format(parsed.success) !== name) {
    return fail(`the derived dimension ${JSON.stringify(name)} must be written in normal form`)
  }
  for (const [base] of parsed.success.exponents) {
    if (!dimensions.includes(base)) {
      fail(`the derived dimension ${JSON.stringify(name)} uses ${JSON.stringify(base)}, not a declared dimension`)
    }
  }
  return parsed.success
}

const buildVocabulary = (definition: VocabularyDefinition): Lexicon => {
  const fail = (message: string): never => invalid(`Invalid Vocabulary: ${message}`)
  if (typeof definition !== "object" || definition === null) fail("expected a record of dimensions")
  const entries = Object.entries(definition)
  const dimensions: Array<string> = []
  const tokens = new Map<string, Unit>()
  for (const [name] of entries) {
    if (name === dimensionlessKey || isDerivedKey(name)) continue
    if (!isToken(name)) fail(`invalid dimension name ${JSON.stringify(name)}`)
    // A dimension name is also its base unit's symbol: none reads as part of an amount
    if (numberLike(name)) {
      fail(`dimension name ${JSON.stringify(name)} holds a character of numbers or an invisible one`)
    }
    dimensions.push(name)
    tokens.set(name, uncheckedUnit(dimensionNamed(name), 0))
  }
  const names: Array<readonly [string, Unit]> = []
  for (const [name, symbols] of entries) {
    if (typeof symbols !== "object" || symbols === null) {
      fail(`dimension ${JSON.stringify(name)} must map its symbols to powers of ten or factors`)
    }
    const dimension = name === dimensionlessKey
      ? Dimension.dimensionless
      : isDerivedKey(name)
      ? derivedDimension(name, dimensions, fail)
      : dimensionNamed(name)
    for (const [symbol, scale] of Object.entries(symbols)) {
      const quoted = JSON.stringify(symbol)
      if (!isToken(symbol)) fail(`invalid symbol ${quoted}`)
      // Next to an amount, such a symbol reads as part of it: `5e3` for 5 of `e3`, `CO2 5` with the unit before
      if (numberLike(symbol)) {
        fail(`symbol ${quoted} holds a character of numbers or an invisible one: it would read as part of an amount`)
      }
      if (tokens.has(symbol)) {
        fail(
          dimensions.includes(symbol)
            ? `symbol ${quoted} is also a dimension name`
            : `symbol ${quoted} is defined twice`
        )
      }
      let unit: Unit
      if (typeof scale === "string") {
        const factor = vocabularyFactor(dimension, scale)
        if (factor === undefined) {
          fail(
            `the factor of ${quoted} must be a positive decimal or fraction such as "1609.344" or "1/3", received ${
              JSON.stringify(scale)
            }`
          )
        }
        unit = factor!
      } else {
        // A declared unit's factor is bounded as every unit's, its power of ten at four bits a digit
        if (!Number.isSafeInteger(scale) || Math.abs(scale) * 4 > maximumFactorBits) {
          fail(`the power of ten of ${quoted} must be an integer within ±${maximumFactorBits / 4}, received ${scale}`)
        }
        unit = uncheckedUnit(dimension, scale)
      }
      // Several symbols may name one unit: all are read, the first is written
      names.push([symbol, unit])
      tokens.set(symbol, unit)
    }
  }
  for (const name of dimensions) names.push([name, tokens.get(name)!])
  // The micro sign and the Greek mu are one prefix to readers: each spelling reads, the declared one is written
  for (const [symbol, unit] of names) {
    const other = symbol.includes("µ") ? symbol.replaceAll("µ", "μ") : symbol.replaceAll("μ", "µ")
    if (other !== symbol && !tokens.has(other)) tokens.set(other, unit)
  }
  return new Lexicon(dimensions, tokens, names, plain)
}

// Compile-time checks of a literal definition; wide types pass on to the runtime checks
type InvalidName<N> = N extends string ? string extends N ? never
  : N extends "" | `${string}${internal.Reserved}${string}` ? N
  : AllDigits<N> extends true ? N
  : never
  : never

type Digit = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9"

// Only digits, as `/^\d+$/` reads them: such a name would read as an amount
type AllDigits<S extends string> = S extends `${infer C}${infer R}` ?
  C extends Digit ? R extends "" ? true : AllDigits<R>
  : false
  : false

// A key naming a derived dimension in normal form, and its dimension, read at compile time
type DerivedKey<K> = K extends `${string}${"·" | "^"}${string}` ? K : never

type ParseFactor<S extends string> = S extends `${infer N}^${infer E extends number}` ? { readonly [_ in N]: E }
  : { readonly [_ in S]: 1 }

type ParseDimension<S extends string> = S extends `${infer H}·${infer R}` ?
  Dimension.Multiply<ParseFactor<H>, ParseDimension<R>>
  : ParseFactor<S>

type FactorNames<S extends string> = S extends `${infer H}·${infer R}` ? FactorName<H> | FactorNames<R> : FactorName<S>

type FactorName<S extends string> = S extends `${infer N}^${string}` ? N : S

type BaseKeys<V> = Exclude<keyof V, typeof dimensionlessKey | DerivedKey<keyof V>> & string

export type DimensionOfKey<K> = K extends typeof dimensionlessKey ? {}
  : K extends DerivedKey<K> ? ParseDimension<K & string>
  : { readonly [_ in K & string]: 1 }

// Base names used by derived keys but not declared
type Undeclared<V> = Exclude<FactorNames<DerivedKey<keyof V> & string>, BaseKeys<V>>

type Symbols<V> = { [K in keyof V]: keyof V[K] & string }[keyof V]

type Owners<V, S> = { [K in keyof V]: S extends keyof V[K] ? K : never }[keyof V]

type IsUnion<T, U = T> = T extends unknown ? [U] extends [T] ? false : true : never

type Repeated<V> = { [S in Symbols<V>]: true extends IsUnion<Owners<V, S>> ? S : never }[Symbols<V>]

type NotInteger<V> = {
  [K in keyof V]: {
    [S in keyof V[K]]: V[K][S] extends number
      ? `${V[K][S]}` extends `${string}.${string}` | `${string}e${string}` ? S & string
      : internal.TooLong<`${V[K][S]}`> extends true ? S & string
      : never
      : never
  }[keyof V[K]]
}[keyof V]

// A factor written as text: a positive decimal or fraction of digits
type IsFactor<S extends string> = S extends `${infer N}/${infer D}` ?
  [AllDigits<N>, AllDigits<D>] extends [true, true] ?
    D extends `${"0"}${string}` ? false : N extends `${"0"}${string}` ? false : true
  : false
  : S extends `${infer I}.${infer F}` ? [AllDigits<I>, AllDigits<F>] extends [true, true] ? true : false
  : AllDigits<S> extends true ? S extends `${"0"}${string}` ? false : true
  : false

type NotFactor<V> = {
  [K in keyof V]: {
    [S in keyof V[K]]: V[K][S] extends string ? string extends V[K][S] ? never
      : IsFactor<V[K][S]> extends true ? never
      : S & string
      : never
  }[keyof V[K]]
}[keyof V]

export type Problem<K extends string, V> = [V] extends [never] ? unknown : { readonly [_ in K]: V }

/**
 * The compile-time checks `vocabulary` puts on a literal definition; each
 * problem shows as a required property naming it.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type VocabularyCheck<V> =
  & Problem<"invalid dimension name", InvalidName<Exclude<keyof V, typeof dimensionlessKey | DerivedKey<keyof V>>>>
  & Problem<"derived dimension using an undeclared dimension", Undeclared<V>>
  & Problem<"invalid symbol", InvalidName<Symbols<V>>>
  & Problem<"symbol defined twice", Repeated<V>>
  & Problem<"symbol is also a dimension name", Symbols<V> & keyof V>
  & Problem<"power of ten that is not an integer", NotInteger<V>>
  & Problem<"factor that is not a positive decimal or fraction", NotFactor<V>>

/**
 * The units of a literal definition: each symbol's and each dimension's base
 * unit, typed with its dimension.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type VocabularyUnits<V> =
  & {
    readonly [S in Symbols<V>]: Unit<DimensionOfKey<Owners<V, S>>>
  }
  & { readonly [K in BaseKeys<V>]: Unit<{ readonly [_ in K]: 1 }> }

/**
 * Checks whether a value is a `Vocabulary`.
 *
 * @stability unstable
 * @category guards
 * @since 0.1.0
 */
export const isVocabulary = (u: unknown): u is Vocabulary => hasProperty(u, VocabularyTypeId)

/**
 * Defines a vocabulary: each base dimension with its symbols and their
 * powers of ten or exact factors, and dimensionless symbols under `"1"`.
 *
 * **Details**
 *
 * A symbol sits under its dimension, so it cannot use an undeclared one, and
 * dimension names cannot repeat. For a literal definition, the remaining
 * inconsistencies do not compile: an invalid name, a symbol defined twice or
 * equal to a dimension name, or a power of ten that is not an integer. A
 * definition known only at runtime is checked when the vocabulary is made, by
 * `makeVocabulary`.
 *
 * A key is a base dimension, `"1"` for dimensionless symbols, or a derived
 * dimension in normal form whose names are declared base dimensions:
 * `"m^3": { L: "0.001" }`, `"kg·m·s^-2": { N: 0 }`, `"m·s^-1": { kmh: "5/18" }`.
 * Its symbols are units of that dimension, typed as such.
 *
 * A symbol maps to a power of ten of the base unit (`"k€": 3`), or to an
 * exact factor written as text, a positive decimal or fraction:
 * `mi: "1609.344"`, `h: "3600"`, `third: "1/3"`. A factor that is not a
 * positive decimal or fraction does not compile.
 *
 * Several symbols for one unit are aliases (`$` and `US$`): all are read,
 * and the first is written, unless a codec's `unit` choice names another.
 *
 * **Example** (Lengths and durations with factors)
 *
 * ```ts import.meta.vitest
 * import { Equal } from "effect"
 * import { QuantityCodec } from "@lescommitters/effect-quantity"
 *
 * const Travel = QuantityCodec.vocabulary({ m: { km: 3, mi: "1609.344" }, s: { min: "60", h: "3600" } })
 *
 * Equal.equals(QuantityCodec.decodeUnsafe("1 mi", Travel), QuantityCodec.decodeUnsafe("1609.344 m", Travel)) // => true
 * Equal.equals(QuantityCodec.decodeUnsafe("90 min", Travel), QuantityCodec.decodeUnsafe("1.5 h", Travel)) // => true
 * ```
 *
 * **Example** (A billing vocabulary)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal, Result } from "effect"
 * import { Quantity, QuantityCodec, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const Billing = QuantityCodec.vocabulary({
 *   EUR: { "€": 0, "k€": 3, "ct": -2 },
 *   seat: {},
 *   "1": { "%": -2, "bp": -4 }
 * })
 *
 * const price = Quantity.make(BigDecimal.fromStringUnsafe("12.5"), Billing.units["k€"])
 * // written by a codec, which states how (D79), from its value: in the base unit by default, or the one it names
 * QuantityCodec.encode(price, QuantityCodec.codec(Billing, { write: "fraction" })) // => Result.succeed("12500 €")
 * QuantityCodec.encode(price, QuantityCodec.codec(Billing, { unit: { EUR: "k€" }, write: "fraction" })) // => Result.succeed("12.5 k€")
 * QuantityUnit.format(Billing.units.seat) // => "seat"
 * ```
 *
 * @see {@link makeVocabulary} for a definition known only at runtime
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const vocabulary = <const V extends VocabularyDefinition>(
  definition: V & VocabularyCheck<V>
): Vocabulary<VocabularyUnits<V>> => buildVocabulary(definition) as unknown as Vocabulary<VocabularyUnits<V>>

/**
 * Makes a vocabulary from a definition known only at runtime, failing with
 * `QuantityError` when it is inconsistent.
 *
 * **Details**
 *
 * Runs the checks `vocabulary` makes at compile time: valid names, no symbol
 * defined twice or equal to a dimension name, integer powers of ten,
 * positive factors, and derived dimensions in normal form over declared
 * names.
 *
 * **Example** (A vocabulary read from configuration)
 *
 * ```ts import.meta.vitest
 * import { Result } from "effect"
 * import { QuantityCodec } from "@lescommitters/effect-quantity"
 *
 * const definition: QuantityCodec.VocabularyDefinition = JSON.parse(`{ "EUR": { "€": 0, "k€": 1.5 } }`)
 * const result = QuantityCodec.makeVocabulary(definition)
 * Result.isFailure(result) // => true
 * ```
 *
 * @see {@link vocabulary} for a literal definition, checked at compile time
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const makeVocabulary = (definition: VocabularyDefinition): Result.Result<Vocabulary<UnitTable>, QuantityError> =>
  attempt(() => buildVocabulary(definition) as unknown as Vocabulary<UnitTable>)

// The definition a lexicon was built from: its dimensions, then each symbol under its dimension
const definitionOf = (lexicon: Lexicon): { [dimension: string]: { [symbol: string]: number | string } } => {
  const definition: { [dimension: string]: { [symbol: string]: number | string } } = {}
  for (const dimension of lexicon.dimensions) definition[dimension] = {}
  for (const [token, unit] of lexicon.tokens) {
    if (lexicon.dimensions.includes(token)) continue
    const dimension = Dimension.isDimensionless(unit.dimension) ? dimensionlessKey : Dimension.format(unit.dimension) // Its exact factor: a power of ten as its exponent, any other as a reduced fraction (`3600`, `1609344/1000`)
    ;(definition[dimension] ??= {})[token] = (unit as UnitImpl).decimal ? unit.exponent : factorText(unit)
  }
  return definition
}

// A unit's factor as a reduced fraction of integers, its power of ten included
const factorText = (unit: Unit): string => {
  let p = unit.numerator
  let q = unit.denominator
  if (unit.exponent >= 0) p *= tenTo(unit.exponent)
  else q *= tenTo(-unit.exponent)
  let a = p
  let b = q
  while (b !== BigInt(0)) [a, b] = [b, a % b]
  return q / a === BigInt(1) ? `${p / a}` : `${p / a}/${q / a}`
}

const sameNotation = (x: Notation, y: Notation): boolean =>
  x === y || (
    x.decimal === y.decimal && x.group === y.group && x.grouping === y.grouping && x.space === y.space &&
    x.position === y.position && x.negative === y.negative && sameOptions(x.unit, y.unit) &&
    sameOptions(x.read, y.read)
  )

// Options compared by their own fields, whatever their order; undefined fields are as absent ones
const sameOptions = (x: unknown, y: unknown): boolean => {
  if (x === y) return true
  if (typeof x !== "object" || typeof y !== "object" || x === null || y === null) return false
  const keys = (o: object) => Object.keys(o).filter((k) => (o as Record<string, unknown>)[k] !== undefined)
  const kx = keys(x)
  if (kx.length !== keys(y).length) return false
  return kx.every((k) =>
    Object.hasOwn(y, k) && sameOptions((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k])
  )
}

// Tokens of different units that differ only by letter case: a codec reading in any case cannot tell them apart
// A symbol's case-folded key: upper then lower case, so that every symbol of one capital (`ς` and `σ` of `Σ`, `ß`
// and `ss` of `SS`, `ı` and `i` of `I`) folds alike, and reading any of them is seen as ambiguous
const caseKey = (token: string): string => token.toUpperCase().toLowerCase()

const caseCollision = (tokens: ReadonlyMap<string, Unit>): string | undefined => {
  const seen = new Map<string, readonly [string, Unit]>()
  for (const [token, unit] of tokens) {
    const key = caseKey(token)
    const other = seen.get(key)
    if (other !== undefined && other[1] !== unit && !UnitEquivalence(other[1], unit)) {
      return `${JSON.stringify(other[0])} and ${JSON.stringify(token)} differ only by case`
    }
    if (other === undefined) seen.set(key, [token, unit])
  }
  return undefined
}

const mergeLexicons = (self: Lexicon, that: Lexicon): Lexicon => {
  const fail = (message: string): never => invalid(`Invalid Vocabulary: ${message}`)
  // The one conflict rebuilding would hide: a symbol naming two units
  for (const [token, unit] of that.tokens) {
    const other = self.tokens.get(token)
    if (other !== undefined && other !== unit && !UnitEquivalence(other, unit)) {
      fail(`symbol ${JSON.stringify(token)} names ${formatUnit(other)} and ${formatUnit(unit)}`)
    }
  }
  // Both write a unit a codec chooses unnamed (the base unit, compact's powers of ten: quantity-spec TV4, D78): with
  // the same symbol, else the result would depend on the order of the merge. A unit of another factor is written only
  // by a codec naming it. Units keyed by their canonical text: equal units need not be one object once interning stops
  const written = (lexicon: Lexicon): Map<string, string> => {
    const firsts = new Map<string, string>()
    for (const [name, unit] of lexicon.names) {
      if (unit.numerator !== unit.denominator) continue
      const key = formatUnit(unit)
      if (!firsts.has(key)) firsts.set(key, name)
    }
    return firsts
  }
  const ours = written(self)
  for (const [unit, name] of written(that)) {
    const own = ours.get(unit)
    if (own !== undefined && own !== name) {
      fail(`${JSON.stringify(own)} and ${JSON.stringify(name)} both write ${unit}`)
    }
  }
  // Notations compared without their `write`; the one written by one side only is the merge's (quantity-spec D79)
  const chosen = sameNotation(self.notation, plain)
    ? that.notation
    : sameNotation(that.notation, plain) || sameNotation(self.notation, that.notation)
    ? self.notation
    : fail("the two codecs write numbers differently")
  const [ws, wt] = [self.notation.write, that.notation.write]
  if (ws !== undefined && wt !== undefined && !sameOptions(ws, wt)) fail("the two codecs write amounts differently")
  const write = ws ?? wt
  const notation = chosen.write === write ? chosen : { ...chosen, write }
  const definition = definitionOf(self)
  for (const [dimension, symbols] of Object.entries(definitionOf(that))) {
    definition[dimension] = { ...definition[dimension], ...symbols }
  }
  // Every other rule (aliases, symbols named as dimensions) is checked as for any definition
  const merged = buildVocabulary(definition)
  const collision = notation.read.anyCase ? caseCollision(merged.tokens) : undefined
  if (collision !== undefined) fail(`units are read in any case, but ${collision}`)
  if (self.kinds !== undefined || that.kinds !== undefined) {
    const kinds = new Map(self.kinds)
    for (const [text, kind] of that.kinds ?? []) {
      const other = kinds.get(text)
      if (other !== undefined && other !== kind) fail(`${JSON.stringify(text)} names the kinds ${other} and ${kind}`)
      kinds.set(text, kind)
    }
    merged.kinds = kinds
  }
  return notation === plain ? merged : new Lexicon(merged.dimensions, merged.tokens, merged.names, notation, merged)
}

// Symbols both literal vocabularies type, with units of different dimensions; runtime ones are checked at runtime
type Conflicts<A, B> = string extends keyof A ? never : string extends keyof B ? never : {
  [K in keyof A & keyof B]: [A[K]] extends [B[K]] ? [B[K]] extends [A[K]] ? never : K : K
}[keyof A & keyof B]

/**
 * Unites two vocabularies, or codecs, never resolving a conflict silently.
 *
 * **When to use**
 *
 * Use to compose vocabularies defined apart, such as a finance one and a
 * physics one.
 *
 * **Details**
 *
 * The result reads and writes the tokens of both. A symbol defined by both
 * must name the same unit, and the result must be a consistent vocabulary:
 * otherwise `merge` fails, naming the conflict. A codec's notation is kept;
 * two codecs with different notations conflict. Merging is commutative,
 * associative, and idempotent, and the empty vocabulary is its identity.
 *
 * **Gotchas**
 *
 * Spreading two definitions, `{ ...a, ...b }`, is not a merge: the last
 * dimension's symbols replace the first's, silently.
 *
 * **Example** (Composing vocabularies)
 *
 * ```ts import.meta.vitest
 * import { Result } from "effect"
 * import { Quantity, QuantityCodec } from "@lescommitters/effect-quantity"
 *
 * const Finance = QuantityCodec.vocabulary({ EUR: { "€": 0, "k€": 3 } })
 * const Physics = QuantityCodec.vocabulary({ m: { km: 3 } })
 * const Both = Result.getOrThrow(QuantityCodec.merge(Finance, Physics))
 * const price = QuantityCodec.decodeUnsafe("2 k€/km", Both)
 *
 * Quantity.format(price) // => "2 EUR·m^-1"
 * Result.isFailure(QuantityCodec.merge(Finance, QuantityCodec.vocabulary({ EUR: { "k€": 6 } }))) // => true
 * ```
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const merge: {
  <B extends UnitTable, MB extends Marks, T extends CodecBase<B, MB>>(
    that: T & CodecBase<B, MB>
  ): <A extends UnitTable, MA extends Marks, S extends CodecBase<A, MA>>(
    self: S & CodecBase<A, MA> & Problem<"symbols of other dimensions", Conflicts<A, B>> & MarksConflict<MA, MB>
  ) => Result.Result<Merged<S, T, A & B, MergedMarks<MA, MB>>, QuantityError>
  <
    A extends UnitTable,
    MA extends Marks,
    S extends CodecBase<A, MA>,
    B extends UnitTable,
    MB extends Marks,
    T extends CodecBase<B, MB>
  >(
    self: S & CodecBase<A, MA>,
    that: T & CodecBase<B, MB> & Problem<"symbols of other dimensions", Conflicts<A, B>> & MarksConflict<MA, MB>
  ): Result.Result<Merged<S, T, A & B, MergedMarks<MA, MB>>, QuantityError>
} = dual(
  2,
  (self: CodecBase, that: CodecBase): Result.Result<any, QuantityError> =>
    attempt(() => mergeLexicons(lexiconOf(self), lexiconOf(that)))
)

// The marks of a merge: those of a side that is not plain, else plain
type MergedMarks<MA extends Marks, MB extends Marks> = [MA] extends [PlainMarks] ? MB : MA

// Two codecs that write numbers differently cannot be merged: known at compile time when both marks are
type MarksConflict<MA extends Marks, MB extends Marks> = Marks extends MA ? unknown
  : Marks extends MB ? unknown
  : [MA] extends [PlainMarks] ? unknown
  : [MB] extends [PlainMarks] ? unknown
  : Problem<
    "the two codecs write numbers differently",
    { [K in keyof Marks]: [MA[K]] extends [MB[K]] ? [MB[K]] extends [MA[K]] ? never : K : K }[keyof Marks]
  >

// What other internal modules use of this one. They import these aliases, never the declarations: V8 reads an
// exported binding through a checked module cell on every use, even inside its own module, and on hot paths that
// costs inlining (sum ran ~20% slower). Hot paths stay within one module for the same reason.
export const Lexicon$ = Lexicon
export type Lexicon$ = Lexicon
export const lexiconOf$ = lexiconOf
export const parsedLimit$ = parsedLimit
export const cachedLength$ = cachedLength
export const unitsCache$ = unitsCache
export const quantitiesCache$ = quantitiesCache
export const dimensionlessKey$ = dimensionlessKey
export const caseKey$ = caseKey
export const caseCollision$ = caseCollision
