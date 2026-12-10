// Quantity, internal: codec. The public module is src/Quantity.ts, which re-exports what it states
import { dual } from "effect/Function"
import * as Result from "effect/Result"
import * as Dimension from "../../Dimension.ts"
import {
  absDigits$ as absDigits,
  attempt$ as attempt,
  checkChoiceKey$ as checkChoiceKey,
  digitCount$ as digitCount,
  invalid$ as invalid,
  namedUnit$ as namedUnit,
  type QuantityError,
  type QuantityImpl$ as QuantityImpl,
  roundedIn$ as roundedIn,
  type Rounding,
  type RoundingMode,
  signDigits$ as signDigits,
  tenTo$ as tenTo,
  type Unit,
  UnitEquivalence,
  type UnitImpl$ as UnitImpl
} from "./quantity.ts"
import {
  caseCollision$ as caseCollision,
  type Codec,
  type CodecBase,
  type Decoder,
  dimensionlessKey$ as dimensionlessKey,
  type DimensionOfKey,
  type DimensionsOf,
  type EncodedDimensions,
  type Encoder,
  isVocabulary,
  Lexicon$ as Lexicon,
  lexiconOf$ as lexiconOf,
  type Marks,
  type Problem,
  type UnitTable
} from "./vocabulary.ts"

// ---------------------------------------------------------------------------
// Codecs: notations, writes and reading options
// ---------------------------------------------------------------------------

const spaceSeparators = [" ", "\u00A0", "\u202F", "\u2009"] as const

const groupSeparators = ["", ...spaceSeparators, ".", ",", "'", "’"] as const

const unitSeparators = ["", " ", "\u00A0", "\u202F"] as const

// The options of a codec: `CodecOptions`'s keys
const optionKeys: ReadonlyArray<string> = [
  "decimal",
  "group",
  "grouping",
  "space",
  "position",
  "negative",
  "write",
  "unit",
  "read"
] satisfies ReadonlyArray<keyof CodecOptions>

const roundingModes: ReadonlyArray<RoundingMode> = [
  "ceil",
  "floor",
  "to-zero",
  "from-zero",
  "half-ceil",
  "half-floor",
  "half-to-zero",
  "half-from-zero",
  "half-even",
  "half-odd",
  "unnecessary"
]

/**
 * How a codec writes and reads quantities; every field is optional but
 * `write`, which a codec of a vocabulary states (a codec refined from a codec
 * keeps its own). A key that is none of these is refused, never ignored
 * (quantity-spec D80).
 *
 * **Details**
 *
 * - `decimal`: the decimal separator, `"."` (the default) or `","`.
 * - `group`: the separator of digit groups, none by default.
 * - `grouping`: `"thousands"` (the default), groups of three digits, or
 *   `"indian"`, three digits then groups of two (`12,34,567`). Reading accepts
 *   any space for a space, and `'` or `’` for an apostrophe.
 * - `space`: what separates the amount from its unit, `" "` by default.
 * - `position`: where the unit goes, `"after"` the amount (the default) or
 *   `"before"` it (`€12.50`, `-€12.50`). With no space, a unit ending with a
 *   digit (`m^2`) cannot be written before: `encode` fails.
 * - `negative`: how negative amounts are written: `"minus"` (the default) or
 *   `"parentheses"`, as accountants do (`(12.50 €)`).
 * - `write`: how an amount is written when it has no finite decimal in the
 *   unit written (quantity-spec D79); there is no default. `"fraction"`
 *   writes every amount exactly: a decimal where one is finite, else a
 *   reduced fraction of integers (`1/60 h`, `125/36 m·s^-1`), which the codec
 *   reads back. A `Precision` rounds every amount as it states: `scale`
 *   decimal places by `mode`, keeping at least `minimum` of them (all, by
 *   default), or `significant` digits; the mode `"unnecessary"` rounds
 *   nothing and fails with `"inexact"` where rounding would change the
 *   amount. Or one per dimension, keyed as in `unit`, with `"*"` for every
 *   dimension not named: `{ EUR: { scale: 2, mode: "half-even" }, "*": "fraction" }`.
 * - `unit`: which unit to write in, chosen from the value alone (never from
 *   how it was read or computed: quantity-spec D78): `"base"` (the default,
 *   the dimension's base unit), `"compact"` (as `toCompact`), or a unit to
 *   prefer per dimension, a symbol or symbols combined (checked against the
 *   dimension at compile time), or a ladder of them, such as
 *   `{ EUR: "k€", "m·s^-1": "km/h", m: ["mm", "m", "km"] }`; a dimension
 *   left out is written in its base unit. A base unit is written with its
 *   symbol, else its dimension's normal form (`m·s^-2`); a compact unit the
 *   vocabulary has no symbol for, as a power, product or quotient of its
 *   symbols (`5 ms^2`, `10 MV/m`), the plainest first.
 *
 * **Example** (Minutes written in hours, exactly)
 *
 * ```ts import.meta.vitest
 * import { Result } from "effect"
 * import { QuantityCodec } from "@lescommitters/effect-quantity"
 *
 * const Time = QuantityCodec.vocabulary({ s: { min: "60", h: "3600" } })
 * const minute = QuantityCodec.decodeUnsafe("1 min", Time)
 *
 * const exactly = QuantityCodec.codec(Time, { unit: { s: "h" }, write: "fraction" })
 * const rounded = QuantityCodec.codec(Time, { unit: { s: "h" }, write: { scale: 3, mode: "half-even" } })
 *
 * QuantityCodec.encode(minute, exactly) // => Result.succeed("1/60 h")
 * QuantityCodec.encode(minute, rounded) // => Result.succeed("0.017 h")
 * ```
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export interface CodecOptions<Units = UnitTable> {
  readonly decimal?: "." | "," | undefined
  readonly group?: typeof groupSeparators[number] | undefined
  readonly grouping?: "thousands" | "indian" | undefined
  readonly space?: typeof unitSeparators[number] | undefined
  readonly position?: "after" | "before" | undefined
  readonly negative?: "minus" | "parentheses" | undefined
  readonly write?: Write | undefined
  readonly unit?:
    | "compact"
    | "base"
    // A unit per dimension, or a ladder of them (quantity-spec D73): a symbol, or one written of symbols (`km/h`)
    | { readonly [dimension: string]: UnitText<Units> | ReadonlyArray<UnitText<Units>> }
    | undefined
  readonly read?: ReadOptions | undefined
}

/**
 * How a codec writes an amount with no finite decimal in the unit written
 * (quantity-spec D79): `"fraction"`, exactly, or a `Precision`, rounded as it
 * states; or one per dimension, keyed as in `unit`, with `"*"` for every
 * dimension not named.
 *
 * @stability unstable
 * @category models
 * @since 0.3.0
 */
export type Write =
  | "fraction"
  | Precision
  | { readonly "*": "fraction" | Precision; readonly [dimension: string]: "fraction" | Precision }

/**
 * The options of an encoder: a codec's options but `read`.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type EncoderOptions<Units = UnitTable> = Omit<CodecOptions<Units>, "read">

/**
 * The options of a decoder: the marks it reads, and `read`.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type DecoderOptions = Pick<CodecOptions, keyof Marks | "read">

/**
 * Which forms a codec reads besides the one it writes, and the bounds it
 * reads within; every field is optional, defaulting to `readings.lenient`.
 *
 * **Details**
 *
 * - `scientific`: `5e10`, `5E-2`.
 * - `timesTen`: `1.5×10^3`, `1.5×10³`, also with `·` or `*`.
 * - `plus`: a leading `+`, also in exponents.
 * - `unicodeMinus`: the minus sign `−` (U+2212) for `-`.
 * - `bareFraction`: `.5` without its leading zero.
 * - `trailingPoint`: `5.` with nothing after the decimal separator.
 * - `leadingZeros`: `007`.
 * - `extraSpace`: spaces and tabs around the text and repeated between
 *   amount and unit.
 * - `attachedUnit`: a unit with no space before it, `5€`, when the codec
 *   writes one.
 * - `lookalikes`: any space for a space group separator, `’` for `'`, and
 *   the reverse; an en dash `–` for a minus sign.
 * - `ungrouped`: integer digits without group separators when the codec
 *   groups them.
 * - `unitless`: an amount alone, read as dimensionless.
 * - `unitBefore`: a unit before the amount, `€12.50`, `€ 12.50`, `-€12.50`,
 *   besides after it; always read when the codec writes it there.
 * - `parentheses`: a negative amount in parentheses, around the amount or the
 *   whole text, `(12.50) €`, `(€12.50)`; always read when the codec writes
 *   negatives so. Off in both predefined readings, since it changes the sign.
 * - `anyCase`: units in any letter case, `12 eur` for `12 EUR`. A vocabulary
 *   where two units differ only by case, as `m` and `M`, cannot have it:
 *   `makeCodec` fails. Built by `codec` or `decoder`, a codec of a vocabulary
 *   with any two symbols differing only by case does not compile, even of one
 *   unit, as `L` and `l`: types cannot tell. Off in both predefined readings.
 * - `compound`: an amount in parts of one dimension, units decreasing,
 *   `1 km 200 m`, `5 ft 10 in`, read as their exact sum, in the last unit when
 *   the other parts convert into it exactly (else in one that holds the sum
 *   exactly); a sign only before the first part. Off in both predefined
 *   readings.
 * - `fractions`: an amount written as a fraction of integers, `1/60 h`,
 *   read exactly as `1` of the unit divided by `60`, also as a mixed number
 *   (`1 1/2 h`) or with a fraction character (`½ h`, `1½ h`); always read
 *   when the codec writes fractions (its `write` is `"fraction"` for some
 *   dimension). Off in both predefined readings.
 * - `spaceProduct`: a space between units as their product, as the SI
 *   allows: `9.81 m s^-2`, `5 kW h`. Off in both predefined readings, since
 *   it also reads a repeated symbol (`5 € €`) as a product.
 * - `excessDecimals`: what to do with more decimals than the codec's
 *   precision writes for the dimension, in the unit written: `"keep"` them
 *   (exact, the default), `"reject"` the text, or `"round"` them by the
 *   precision's mode; a precision by `"unnecessary"` rounds nothing, so it
 *   rejects them.
 * - `maximumExponent`: the largest exponent, in absolute value, read in
 *   `e` or `×10` form; larger ones fail rather than build huge numbers.
 * - `maximumLength`: the longest text read, in characters.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export interface ReadOptions {
  readonly excessDecimals?: "keep" | "reject" | "round" | undefined
  readonly scientific?: boolean | undefined
  readonly timesTen?: boolean | undefined
  readonly plus?: boolean | undefined
  readonly unicodeMinus?: boolean | undefined
  readonly bareFraction?: boolean | undefined
  readonly trailingPoint?: boolean | undefined
  readonly leadingZeros?: boolean | undefined
  readonly extraSpace?: boolean | undefined
  readonly attachedUnit?: boolean | undefined
  readonly lookalikes?: boolean | undefined
  readonly ungrouped?: boolean | undefined
  readonly unitless?: boolean | undefined
  readonly unitBefore?: boolean | undefined
  readonly parentheses?: boolean | undefined
  readonly anyCase?: boolean | undefined
  readonly compound?: boolean | undefined
  readonly fractions?: boolean | undefined
  readonly spaceProduct?: boolean | undefined
  readonly maximumExponent?: number | undefined
  readonly maximumLength?: number | undefined
}

/**
 * How a codec rounds the amounts it writes, in the unit written: to a number
 * of decimals ({@link Decimals}) or of significant digits
 * ({@link SignificantDigits}).
 *
 * **Example** (Three significant digits)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal, Result } from "effect"
 * import { Quantity, QuantityCodec, QuantitySI } from "@lescommitters/effect-quantity"
 *
 * const three = QuantityCodec.codec(QuantitySI.vocabulary, { write: { significant: 3, mode: "half-even" } })
 * const write = (s: string) =>
 *   Result.getOrThrow(QuantityCodec.encode(Quantity.make(BigDecimal.fromStringUnsafe(s), QuantitySI.units.m), three))
 * write("12345") // => "12300 m"
 * write("0.012345") // => "0.0123 m"
 * write("9.996") // => "10.0 m"
 * ```
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Precision = Decimals | SignificantDigits

/**
 * How many decimals a codec writes: rounded to `scale` places by `mode`,
 * then trailing zeros dropped down to `minimum` places (none dropped by
 * default).
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export interface Decimals extends Rounding {
  readonly minimum?: number | undefined
}

/**
 * How many significant digits a codec writes (quantity-spec D77): the amount
 * in the unit written, rounded by `mode` at its `significant`-th digit,
 * trailing zeros kept up to it (`1.50 m` at three); a carry drops a decimal
 * (`9.996 m` is `10.0 m`); zero is written with `significant - 1` decimals.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export interface SignificantDigits {
  readonly significant: number
  readonly mode: RoundingMode
}

export type Reading = { readonly [K in keyof ReadOptions]-?: Exclude<ReadOptions[K], undefined> }

/**
 * Predefined reading options: `lenient`, the default, reads what people
 * type; `strict` reads only what the codec writes, refusing excess
 * decimals. Both bound exponents to
 * 10000 and texts to 16384 characters: an amount of ten thousand digits
 * reads.
 *
 * **Example** (Reading only the written form)
 *
 * ```ts import.meta.vitest
 * import { Result } from "effect"
 * import { QuantityCodec } from "@lescommitters/effect-quantity"
 *
 * const Billing = QuantityCodec.vocabulary({ EUR: { "€": 0 } })
 * const strict = QuantityCodec.decoder(Billing, { read: QuantityCodec.readings.strict })
 *
 * Result.isSuccess(QuantityCodec.decode("5 €", strict)) // => true
 * Result.isSuccess(QuantityCodec.decode("5e3 €", strict)) // => false
 * Result.isSuccess(QuantityCodec.decode(" 5€", strict)) // => false
 * ```
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export const readings: {
  readonly lenient: Reading & { readonly maximumExponent: 10000; readonly maximumLength: 16384 }
  readonly strict: Reading & { readonly maximumExponent: 10000; readonly maximumLength: 16384 }
} = {
  lenient: {
    excessDecimals: "keep",
    scientific: true,
    timesTen: true,
    plus: true,
    unicodeMinus: true,
    bareFraction: true,
    trailingPoint: false,
    leadingZeros: true,
    extraSpace: true,
    attachedUnit: true,
    lookalikes: true,
    ungrouped: true,
    unitless: true,
    unitBefore: true,
    parentheses: false,
    anyCase: false,
    compound: false,
    fractions: false,
    spaceProduct: false,
    maximumExponent: 10000,
    maximumLength: 16384
  },
  strict: {
    excessDecimals: "reject",
    scientific: false,
    timesTen: false,
    plus: false,
    unicodeMinus: false,
    bareFraction: false,
    trailingPoint: false,
    leadingZeros: false,
    extraSpace: false,
    attachedUnit: false,
    lookalikes: false,
    ungrouped: false,
    unitless: true,
    unitBefore: false,
    parentheses: false,
    anyCase: false,
    compound: false,
    fractions: false,
    spaceProduct: false,
    maximumExponent: 10000,
    maximumLength: 16384
  }
}

/**
 * Predefined notations, to extend with the options a codec states: its
 * `write`, always, and any other, as `{ ...notations.fr, write: "fraction" }`.
 *
 * **Details**
 *
 * - `en`: `1,234,567.5`
 * - `fr`: `1 234 567,5`, grouped with a narrow no-break space
 * - `de`: `1.234.567,5`
 * - `ch`: `1'234'567.5`
 * - `si`: `1 234 567.5`, grouped with a thin space, as the SI recommends
 * - `in`: `12,34,567.5`, Indian grouping
 *
 * **Gotchas**
 *
 * The same text can mean different amounts in different notations: `5,000`
 * is five thousand in `en` and five in `fr` or `de`; `5.000` is five in `en`
 * and five thousand in `de`. A codec reads its own notation, so read text
 * with the notation it was written in; when that is unknown, the text is
 * ambiguous and no reader can settle it.
 *
 * **Example** (French amounts, to the cent)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal, Result } from "effect"
 * import { Quantity, QuantityCodec } from "@lescommitters/effect-quantity"
 *
 * const Billing = QuantityCodec.vocabulary({ EUR: { "€": 0 } })
 * const invoice = QuantityCodec.codec(Billing, { ...QuantityCodec.notations.fr, write: { scale: 2, mode: "half-even" } })
 * const total = Quantity.make(BigDecimal.fromStringUnsafe("1234.5"), Billing.units["€"])
 *
 * QuantityCodec.encode(total, invoice) // => Result.succeed("1\u202F234,50 €")
 * ```
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
// A refusal of a rounding mode lists the modes
const invalidMode = (mode: unknown): string =>
  `invalid rounding mode ${JSON.stringify(mode)}: one of ${roundingModes.map((m) => JSON.stringify(m)).join(", ")}`

export const notations = {
  en: { decimal: ".", group: "," },
  fr: { decimal: ",", group: "\u202F" },
  de: { decimal: ",", group: "." },
  ch: { decimal: ".", group: "'" },
  si: { decimal: ".", group: "\u2009" },
  in: { decimal: ".", group: ",", grouping: "indian" }
} as const satisfies { readonly [name: string]: CodecOptions }

// The notations' names, for a refusal pointing to them
const notationNames = Object.keys(notations).join(", ")

/**
 * The unit to write each dimension in, keyed by dimension in its normal form: a symbol, or a ladder of symbols, each
 * value written in the largest listed unit keeping its amount at least one (judged on the amount as written, as
 * `compact` judges it), the smallest listed when none does, zero in the base unit when listed (quantity-spec D73).
 *
 * **Example** (Millimetres, metres, kilometres by size)
 *
 * ```ts import.meta.vitest
 * import { QuantityCodec, QuantitySI } from "@lescommitters/effect-quantity"
 * import { Result } from "effect"
 *
 * const codec = Result.getOrThrow(
 *   QuantityCodec.make(QuantitySI.vocabulary, { unit: { m: ["mm", "m", "km"] }, write: "fraction" })
 * )
 * const write = (text: string) => Result.getOrThrow(QuantityCodec.encode(QuantityCodec.decodeUnsafe(text, codec), codec))
 *
 * write("0.25 m") // => "250 mm"
 * write("12 m") // => "12 m"
 * write("2500 m") // => "2.5 km"
 * ```
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type UnitChoice = { readonly [dimension: string]: string | ReadonlyArray<string> }

/** @internal */
export interface Notation {
  readonly decimal: "." | ","
  readonly group: string
  readonly grouping: "thousands" | "indian"
  readonly space: string
  readonly position: "after" | "before"
  readonly negative: "minus" | "parentheses"
  // How it writes an amount with no finite decimal (D79); none for a vocabulary or a decoder, which write nothing
  readonly write: Write | undefined
  readonly unit: "compact" | "base" | UnitChoice
  readonly read: Reading
}

const plain: Notation = {
  decimal: ".",
  group: "",
  grouping: "thousands",
  space: " ",
  position: "after",
  negative: "minus",
  write: undefined,
  unit: "base",
  read: readings.lenient
}

const isPrecision = (value: unknown): value is Precision =>
  typeof value === "object" && value !== null && typeof (value as Precision).mode === "string"

const dimensionKey = (dimension: Dimension.Dimension): string =>
  Dimension.isDimensionless(dimension) ? dimensionlessKey : Dimension.format(dimension)

// The power of ten of the leading digit of n/d, both positive: e with 10^e <= n/d < 10^(e+1)
const leadingPlace = (n: bigint, d: bigint): number => {
  const e = n.toString().length - d.toString().length
  return (e >= 0 ? n < d * tenTo(e) : n * tenTo(-e) < d) ? e - 1 : e
}

// The decimals a precision writes `self` with in `unit`: its own, or those of its significant digits (D77), a carry
// dropping one (`9.996` to three digits is `10.0`), zero at `significant - 1`
const decimalsIn = (precision: Precision, self: QuantityImpl, unit: UnitImpl): Decimals => {
  if (!("significant" in precision)) return precision
  const n = precision.significant
  const mode = precision.mode
  if (signDigits(self.digits) === 0) return { scale: n - 1, mode }
  const from = self.unit as UnitImpl
  const magnitude = BigInt(absDigits(self.digits))
  const place = self.exponent + from.exponent - unit.exponent +
    leadingPlace(magnitude * from.numerator * unit.denominator, from.denominator * unit.numerator)
  const scale = n - 1 - place
  return { scale: digitCount(roundedIn(self, unit, scale, mode)) > n ? scale - 1 : scale, mode }
}

// How a notation writes a dimension (D79): `"fraction"`, a precision, or nothing for one that only reads
const writeFor = (notation: Notation, dimension: Dimension.Dimension): "fraction" | Precision | undefined => {
  const write = notation.write
  if (write === undefined || write === "fraction" || isPrecision(write)) return write
  const key = dimensionKey(dimension)
  return Object.hasOwn(write, key) ? write[key] : write["*"]
}

// The precision a notation writes a dimension with, if any
const precisionFor = (notation: Notation, dimension: Dimension.Dimension): Precision | undefined => {
  const write = writeFor(notation, dimension)
  return write === "fraction" ? undefined : write
}

// Whether a notation writes fractions, for some dimension: then it reads them (a codec reads what it writes)
const writesFractions = (notation: Notation): boolean => {
  const write = notation.write
  return write === "fraction" ||
    (write !== undefined && !isPrecision(write) && Object.values(write).some((w) => w === "fraction"))
}

// The fields that are set, so that an explicit `undefined` keeps the default
const definedOf = <A extends object>(options: A): Partial<A> =>
  Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined)) as Partial<A>

const buildCodec = (lexicon: Lexicon, options: CodecOptions): Lexicon => {
  const fail = (message: string): never => invalid(`Invalid Codec: ${message}`)
  // A codec refined: its own notation is the base, each option given replaces its field
  const base = lexicon.notation
  const notation: Notation = {
    decimal: options.decimal ?? base.decimal,
    group: options.group ?? base.group,
    grouping: options.grouping ?? base.grouping,
    space: options.space ?? base.space,
    position: options.position ?? base.position,
    negative: options.negative ?? base.negative,
    write: options.write ?? base.write,
    unit: options.unit ?? base.unit,
    read: { ...base.read, ...definedOf(options.read ?? {}) } as Reading
  }
  for (const [key, value] of Object.entries(notation.read)) {
    const bound = key === "maximumExponent" || key === "maximumLength"
    if (!(key in readings.lenient)) fail(`unknown reading option ${JSON.stringify(key)}`)
    if (
      key === "excessDecimals"
        ? value !== "keep" && value !== "reject" && value !== "round"
        : bound
        ? !(Number.isSafeInteger(value) && (value as number) >= 0)
        : typeof value !== "boolean"
    ) {
      fail(`invalid reading option ${key}: ${JSON.stringify(value)}`)
    }
  }
  if (notation.decimal !== "." && notation.decimal !== ",") {
    fail(`invalid decimal separator ${JSON.stringify(notation.decimal)}`)
  }
  if (!(groupSeparators as ReadonlyArray<string>).includes(notation.group)) {
    fail(`invalid group separator ${JSON.stringify(notation.group)}`)
  }
  if (notation.grouping !== "thousands" && notation.grouping !== "indian") {
    fail(`invalid grouping ${JSON.stringify(notation.grouping)}`)
  }
  if (notation.position !== "after" && notation.position !== "before") {
    fail(`invalid position ${JSON.stringify(notation.position)}`)
  }
  if (notation.negative !== "minus" && notation.negative !== "parentheses") {
    fail(`invalid negative ${JSON.stringify(notation.negative)}`)
  }
  if (notation.group === notation.decimal) {
    fail(`the group and decimal separators are both ${JSON.stringify(notation.decimal)}`)
  }
  if (!(unitSeparators as ReadonlyArray<string>).includes(notation.space)) {
    fail(`invalid space ${JSON.stringify(notation.space)}`)
  }
  const checkPrecision = (precision: Precision): void => {
    if ("significant" in precision) {
      // Significant digits (D77): a count of at least one, with no scale nor minimum
      const n = precision.significant
      if (!(Number.isSafeInteger(n) && n >= 1)) fail(`invalid number of significant digits ${n}`)
      if ("scale" in precision || "minimum" in precision) fail("significant digits with a scale or a minimum")
      if (!roundingModes.includes(precision.mode)) fail(invalidMode(precision.mode))
      return
    }
    if (!Number.isSafeInteger(precision.scale)) fail(`invalid precision scale ${precision.scale}`)
    if (!roundingModes.includes(precision.mode)) fail(invalidMode(precision.mode))
    const minimum = precision.minimum
    if (minimum !== undefined && !(Number.isSafeInteger(minimum) && minimum <= precision.scale)) {
      fail(`the minimum number of decimals ${minimum} must be an integer of at most ${precision.scale}`)
    }
    // A compact unit holds an amount of at least one: rounded to tens or coarser it may become zero, written in the
    // base unit, where it is no longer zero: no unit would write the value the same way twice
    if (notation.unit === "compact" && precision.scale < 0) {
      fail(`a compact unit rounds to whole units or finer, not to a precision of scale ${precision.scale}`)
    }
  }
  // Only the options there are, as for a reading (quantity-spec D80): another key is refused, never ignored. The
  // ones withdrawn for `write` (D79) say so, since ignoring them would write otherwise than asked
  for (const key of Object.keys(options)) {
    if (optionKeys.includes(key)) continue
    fail(
      key === "fractions" || key === "precision"
        ? `${key} is withdrawn: write states it ("fraction", or a precision)`
        : `unknown option ${JSON.stringify(key)}`
    )
  }
  // D79: `"fraction"`, a precision, or one per dimension with `"*"` for the others
  const write = notation.write
  const checkWrite = (value: unknown, of: string): void => {
    if (value === "fraction") return
    if (!isPrecision(value)) fail(`invalid write${of}: ${JSON.stringify(value)}, neither "fraction" nor a precision`)
    checkPrecision(value as Precision)
  }
  if (write === undefined || write === "fraction" || isPrecision(write)) {
    if (write !== undefined) checkWrite(write, "")
  } else if (typeof write !== "object" || write === null) fail(`invalid write ${JSON.stringify(write)}`)
  else {
    if (!Object.hasOwn(write, "*")) fail(`a write per dimension states "*" for the dimensions it does not name`)
    for (const [key, value] of Object.entries(write)) {
      // Keys are written as dimensions are, so that writing finds them
      const parsed = key === dimensionlessKey || key === "*" ? undefined : Dimension.parse(key)
      if (parsed !== undefined && (Result.isFailure(parsed) || Dimension.format(parsed.success) !== key)) {
        fail(`invalid dimension ${JSON.stringify(key)} in write`)
      }
      checkWrite(value, ` for ${JSON.stringify(key)}`)
    }
  }
  const unit = notation.unit
  if (typeof unit === "object") {
    for (const [dimension, entry] of Object.entries(unit)) {
      // A symbol, or a ladder of them (D73): not empty, each unit listed once
      const tokens: ReadonlyArray<unknown> = Array.isArray(entry) ? entry : [entry]
      if (tokens.length === 0) fail(`an empty list of units for ${JSON.stringify(dimension)}`)
      const listed: Array<Unit> = []
      for (const token of tokens) {
        if (typeof token !== "string") fail(`invalid unit choice for ${JSON.stringify(dimension)}`)
        // Written next to the amount, a unit starting like a number reads as more of it (`5 1/s`, `51/s`)
        if (/^[\p{Nd}\p{No}+\-−–.,'’()]/u.test(token as string)) {
          fail(`the unit ${JSON.stringify(token)} starts like a number; write it with negative powers (\`s^-1\`)`)
        }
        const preferred = namedUnit(lexicon, token as string)
        if (preferred === undefined) fail(`unknown unit ${JSON.stringify(token)}`)
        const expected = checkChoiceKey(dimension, fail)
        if (!Dimension.Equivalence(preferred!.dimension, expected)) {
          fail(`${JSON.stringify(token)} is not a unit of ${JSON.stringify(dimension)}${keyHint}`)
        }
        if (listed.some((u) => UnitEquivalence(u, preferred!))) fail(`${JSON.stringify(token)}: a unit listed already`)
        listed.push(preferred!)
      }
    }
  } else if (unit !== "compact" && unit !== "base") {
    // `as-is` included: the unit a value was written in is no writing of the value (quantity-spec D78)
    fail(`invalid unit choice ${JSON.stringify(unit)}`)
  }
  const collision = notation.read.anyCase ? caseCollision(lexicon.tokens) : undefined
  if (collision !== undefined) fail(`units are read in any case, but ${collision}`)
  return new Lexicon(lexicon.dimensions, lexicon.tokens, lexicon.names, notation, lexicon)
}

// A unit choice's key is a dimension: said wherever a key is refused, a unit given as one being the usual slip
const keyHint = ": a key of unit is a dimension as Dimension.format writes it (m, m·s^-1), not a unit"

type Decimal<O> = O extends { readonly decimal: infer D } ? D : "."

// The marks a codec has once options are applied to those of its base
type MarksOf<M extends Marks, O> = {
  readonly [K in keyof Marks]: K extends keyof O ? [Exclude<O[K], undefined>] extends [never] ? M[K]
    : Exclude<O[K], undefined> & Marks[K]
    : M[K]
}

// A number option that may not be valid: known only at runtime, or a literal that is negative or not an integer
type NotNatural<N> = N extends number ? number extends N ? "known only at runtime"
  : `${N}` extends `-${string}` | `${string}.${string}` | `${string}e${string}` ? "not a non-negative integer"
  : never
  : never
type NotInteger_<N> = N extends number ? number extends N ? "known only at runtime"
  : `${N}` extends `${string}.${string}` | `${string}e${string}` ? "not an integer"
  : never
  : never
type BadPrecision<P> = P extends { readonly mode: unknown } ?
    | NotNatural<P extends { readonly significant: infer N } ? N : never>
    | NotInteger_<P extends { readonly scale: infer S } ? S : never>
    | NotNatural<P extends { readonly minimum: infer M } ? M : never>
    | (P extends { readonly scale: infer S extends number; readonly minimum: infer M extends number } ?
      AtMost<M, S> extends true ? never : "a minimum above the scale"
      : never)
  : { [K in keyof P]: BadPrecision<P[K]> }[keyof P]

// A write's problems: its precisions', and a per-dimension write without `*` (D79)
type BadWrite<P> = P extends "fraction" ? never
  : P extends { readonly mode: unknown } ? BadPrecision<P>
  :
    | ("*" extends keyof P ? never : "no \"*\" for the dimensions it does not name")
    | { [K in keyof P]: P[K] extends "fraction" ? never : BadPrecision<P[K]> }[keyof P]

// Whether a natural literal is at most an integer literal, counted up to 64
type Count<N extends number, T extends Array<0> = []> = T["length"] extends N ? T
  : T["length"] extends 64 ? never
  : Count<N, [...T, 0]>
type AtMost<M extends number, S extends number> = `${S}` extends `-${string}` ? false
  : [Count<S>] extends [never] ? false
  : Count<S> extends [...Count<M>, ...Array<0>] ? true
  : false

// What `write` and `unit` say of dimensions must be about the vocabulary's: checked against its units
// Symbols that differ only by letter case: a codec reading units in any case could not tell them apart
type CaseCollisions<Units> = {
  [K in keyof Units & string]: {
    [J in Exclude<keyof Units & string, K>]: Lowercase<J> extends Lowercase<K> ? K : never
  }[
    Exclude<keyof Units & string, K>
  ]
}[keyof Units & string]

type UnitsCheck<Units, O> =
  & Problem<
    "symbols differ only by case: build a codec reading units in any case with makeCodec",
    O extends { readonly read: { readonly anyCase: true } } ? CaseCollisions<Units> : never
  >
  & Problem<
    "a key of unit is a dimension written as Dimension.format writes it (m, m·s^-1), not a unit",
    O extends { readonly unit: infer P } ? P extends string ? never : NotDimensionKeys<Units, P> : never
  >
  & Problem<
    "preferred unit of another dimension",
    O extends { readonly unit: infer P } ? P extends string ? never
      : MismatchedPreferences<Units, Omit<P, NotDimensionKeys<Units, P>>>
      : never
  >
  & Problem<
    "preferred unit not written of the vocabulary's symbols with ·, / and ^n: build the codec with makeCodec",
    O extends { readonly unit: infer P } ? P extends string ? never : UnreadPreferences<Units, P> : never
  >
  & Problem<
    "write for a dimension not of the vocabulary: build the codec with makeCodec",
    O extends { readonly write: infer P } ? P extends { readonly mode: unknown } | "fraction" | undefined ? never
      : Exclude<keyof P, DimensionsOf<Units> | typeof dimensionlessKey | "*">
      : never
  >

// Keys naming no dimension of the vocabulary: neither dimensionless, nor derived (`·`, `^`), nor a base one
type NotDimensionKeys<Units, P> = Exclude<
  keyof P & string,
  DimensionsOf<Units> | typeof dimensionlessKey | `${string}${"·" | "^"}${string}`
>

// A ladder's units, each of the dimension
type MismatchedPreferences<Units, P> = {
  [K in keyof P]: MismatchedSymbol<Units, K, P[K] extends ReadonlyArray<infer S> ? S : P[K]>
}[keyof P]

// The unit's dimension is the key's, a base, derived (`m^3`, `m·s^-1`) or dimensionless one
type MismatchedSymbol<Units, K, S> = string extends S ? never :
  S extends string ? [TextDimension<Units, S>] extends [never] ? never :
    Dimension.IsSame<AsExponentsOf<TextDimension<Units, S>>, AsExponentsOf<DimensionOfKey<K>>> extends true ? never
    : K
  : K

// The units of a choice not written of the vocabulary's symbols
type UnreadPreferences<Units, P> = {
  [K in keyof P]: (P[K] extends ReadonlyArray<infer S> ? S : P[K]) extends infer S ?
    S extends string ? string extends S ? never : [TextDimension<Units, S>] extends [never] ? S : never
    : never
    : never
}[keyof P]

/**
 * A unit a codec may prefer: one of the vocabulary's symbols, or a unit
 * written of them with `·`, `/` and integer powers `^n` (`km/h`, `mm·h/s`,
 * `m^3`), checked when the codec is typed.
 *
 * @stability unstable
 * @category models
 * @since 0.2.0
 */
export type UnitText<Units> = (keyof Units & string) | (string & {})

// The dimension of a unit written of symbols, as the type reads it: symbols joined by `·`, at most one `/` (as the
// reader: `m/s/s` is refused), each at an integer power; never for any other text (makeCodec reads every unit its
// vocabulary reads)
type TextDimension<Units, S extends string> = S extends `${infer N}/${infer D}` ?
  [ProductDimension<Units, N>, ProductDimension<Units, D>] extends
    [infer A extends Dimension.Exponents, infer B extends Dimension.Exponents] ? Dimension.Divide<A, B>
  : never
  : ProductDimension<Units, S>

type ProductDimension<Units, S extends string> = S extends `${infer A}·${infer B}` ?
  [FactorDimension<Units, A>, ProductDimension<Units, B>] extends
    [infer X extends Dimension.Exponents, infer Y extends Dimension.Exponents] ? Dimension.Multiply<X, Y>
  : never
  : FactorDimension<Units, S>

type FactorDimension<Units, S extends string> = S extends `${infer Symbol}^${infer N extends number}` ?
  Symbol extends keyof Units ? Units[Symbol] extends Unit<infer E> ? Dimension.Pow<AsExponentsOf<E>, N> : never
  : never
  : S extends keyof Units ? Units[S] extends Unit<infer E> ? AsExponentsOf<E> : never
  : never

type AsExponentsOf<T> = T extends Dimension.Exponents ? T : never

/**
 * The compile-time checks `codec`, `encoder` and `decoder` put on their
 * options, so that they cannot fail at runtime; each problem shows as a
 * required property naming it. Options known only at runtime go through
 * `makeCodec`.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type CodecCheck<Units, O> =
  & Problem<
    "group and decimal separators are the same",
    O extends { readonly group: infer G } ? Extract<G, Decimal<O>> : never
  >
  & Problem<
    "write: build the codec with makeCodec",
    O extends { readonly write: infer P } ? BadWrite<Exclude<P, undefined>> : never
  >
  & Problem<
    "reading bound: build the codec with makeCodec",
    O extends { readonly read: infer R } ?
        | NotNatural<R extends { readonly maximumExponent: infer N } ? N : never>
        | NotNatural<R extends { readonly maximumLength: infer N } ? N : never>
      : never
  >
  & Problem<
    "unknown reading options",
    O extends { readonly read: infer R } ? Exclude<keyof R, keyof ReadOptions> : never
  >
  & ([Units] extends [UnitTable] ? string extends keyof Units ? unknown : UnitsCheck<Units, O> : unknown)

/**
 * Derives a codec from a vocabulary or a codec: the same units, written and
 * read with its own separators, `write`, and choice of unit.
 *
 * **Details**
 *
 * Options given replace those of the base, the others are kept. A vocabulary
 * reads with plain marks and writes nothing: a codec of it states its
 * `write` (quantity-spec D79), which one refined from a codec keeps.
 * `encode`, `decode`, and `QuantitySchema.QuantityFromString` take any
 * codec; `decode` takes a vocabulary too. Reading
 * is exact and accepts the variants a person types: any space as a space
 * separator, `'` or `’`, the signs `-`, `−`, and `+`, exponents written `e3`,
 * `×10^3`, or `×10³`, extra spaces, and a unit written without a space.
 * Digit groups must be of three digits after the first; the other
 * convention's separators are rejected rather than guessed.
 *
 * **Gotchas**
 *
 * With a precision as its `write`, writing rounds, so reading back gives the
 * rounded value. Options that could be inconsistent, known only at runtime,
 * do not compile: `makeCodec` takes them.
 *
 * Given an encoder and a decoder, `codec` pairs them: it writes as the
 * encoder and reads as the decoder. They must have the same marks, known at
 * compile time, and the decoder must read every dimension the encoder
 * writes; otherwise the call does not compile.
 *
 * **Example** (Amounts as written in France)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal, Result } from "effect"
 * import { Quantity, QuantityCodec } from "@lescommitters/effect-quantity"
 *
 * const Billing = QuantityCodec.vocabulary({ EUR: { "€": 0, "k€": 3 } })
 * const invoice = QuantityCodec.codec(Billing, {
 *   decimal: ",",
 *   group: " ",
 *   write: { scale: 2, mode: "half-even" }
 * })
 *
 * const total = Quantity.make(BigDecimal.fromStringUnsafe("1234.5"), Billing.units["€"])
 * QuantityCodec.encode(total, invoice) // => Result.succeed("1 234,50 €")
 * QuantityCodec.decodeUnsafe("1 234,5 €", invoice).amount // => BigDecimal.fromStringUnsafe("1234.5")
 * ```
 *
 * @see {@link makeCodec} for options known only at runtime, as a `Result`
 * @see {@link CodecOptions} for the options
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const codec: {
  <D extends string, Units extends UnitTable, ME extends Marks, MD extends Marks>(
    encoder: Encoder<D, ME>,
    decoder: Decoder<Units, MD> & Pairable<D, DimensionsOf<Units>, ME, MD>
  ): Codec<Units, ME>
  <const O extends CodecOptions<any>>(
    options: O & CodecCheck<UnitTable, O>
  ): <Units extends UnitTable, M extends Marks, B extends CodecBase<Units, M>>(
    base: B & CodecBase<Units, M> & UnitsCheck<Units, O> & WriteCheck<B, O>
  ) => Codec<Units, MarksOf<M, O>>
  <Units extends UnitTable, M extends Marks, B extends CodecBase<Units, M>, const O extends CodecOptions<Units>>(
    base: B & CodecBase<Units, M>,
    options: O & CodecCheck<Units, O> & WriteCheck<B, O>
  ): Codec<Units, MarksOf<M, O>>
} = dual(
  (args) => isVocabulary(args[0]),
  (base: CodecBase, options: CodecOptions | Decoder): Codec =>
    (isVocabulary(options)
      ? pairLexicons(lexiconOf(base), lexiconOf(options))
      : writing(buildCodec(lexiconOf(base), options as CodecOptions))) as unknown as Codec
)

// A codec writes as it states (D79): of a vocabulary, which writes nothing, its options state `write`. Options
// typed only at runtime (a `write` that may be undefined) are checked when the codec is made
type WriteCheck<B, O> = B extends Encoder<any, any> ? unknown
  : "write" extends keyof O ? [O["write" & keyof O]] extends [undefined] ? WriteMissing : unknown
  : WriteMissing
type WriteMissing = Problem<
  "a codec states how it writes: write \"fraction\" or a precision (quantity-spec D79)",
  "write"
>

// An encoder and a decoder that compose: the same marks, known at compile time, and every dimension written is read
type Pairable<D extends string, R extends string, ME extends Marks, MD extends Marks> =
  & Problem<
    "marks known only at runtime: build both from one codec",
    Marks extends ME ? "encoder" : Marks extends MD ? "decoder" : never
  >
  & Problem<
    "encoder and decoder marks differ",
    { [K in keyof Marks]: [ME[K]] extends [MD[K]] ? [MD[K]] extends [ME[K]] ? never : K : K }[keyof Marks]
  >
  & Problem<"dimensions written but not read", Exclude<D, R>>

// Writes as the encoder, reads as the decoder: their marks are the same, so the notation's other fields decide
// It writes only the symbols the decoder reads, so that what it writes reads back
const pairLexicons = (encoder: Lexicon, decoder: Lexicon): Lexicon => {
  const names = encoder.names.filter(([name, unit]) => {
    const read = decoder.tokens.get(name)
    return read !== undefined && (read === unit || UnitEquivalence(read, unit))
  })
  const paired = new Lexicon(
    decoder.dimensions,
    decoder.tokens,
    names,
    { ...encoder.notation, read: decoder.notation.read },
    decoder
  )
  paired.encoder = encoder
  return paired
}

/**
 * Derives an encoder: how quantities are written, with the options of a
 * codec but `read`.
 *
 * **Details**
 *
 * The base is a vocabulary or a codec; options given replace its own, the
 * others are kept. The result only writes: `encode` takes it,
 * `decode` does not.
 *
 * **Example** (Writing dollars as in the United States)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal, Result } from "effect"
 * import { Quantity, QuantityCodec } from "@lescommitters/effect-quantity"
 *
 * const Money = QuantityCodec.vocabulary({ USD: { "$": 0 } })
 * const us = QuantityCodec.encoder(Money, { group: ",", space: "", position: "before", write: "fraction" })
 *
 * const price = Quantity.make(BigDecimal.fromStringUnsafe("-1234.5"), Money.units["$"])
 * QuantityCodec.encode(price, us) // => Result.succeed("-$1,234.5")
 * ```
 *
 * @see {@link codec} for writing and reading
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const encoder: {
  <const O extends EncoderOptions<any>>(
    options: O & CodecCheck<UnitTable, O>
  ): <Units extends UnitTable, M extends Marks, B extends CodecBase<Units, M>>(
    base: B & CodecBase<Units, M> & UnitsCheck<Units, O> & WriteCheck<B, O>
  ) => Encoder<EncodedDimensions<Units>, MarksOf<M, O>>
  <Units extends UnitTable, M extends Marks, B extends CodecBase<Units, M>, const O extends EncoderOptions<Units>>(
    base: B & CodecBase<Units, M>,
    options: O & CodecCheck<Units, O> & WriteCheck<B, O>
  ): Encoder<EncodedDimensions<Units>, MarksOf<M, O>>
} = dual(
  (args) => isVocabulary(args[0]),
  (base: CodecBase, options: EncoderOptions): Encoder =>
    writing(buildCodec(lexiconOf(base), options)) as unknown as Encoder
)

/**
 * Derives a decoder: how quantities are read, from the marks and the
 * `read` options.
 *
 * **Details**
 *
 * The base is a vocabulary or a codec; options given replace its own, the
 * others are kept. The result only reads: `decode` takes it,
 * `encode` does not.
 *
 * **Example** (Reading what people type, strictly grouped)
 *
 * ```ts import.meta.vitest
 * import { Result } from "effect"
 * import { QuantityCodec } from "@lescommitters/effect-quantity"
 *
 * const Money = QuantityCodec.vocabulary({ USD: { "$": 0 } })
 * const typed = QuantityCodec.decoder(Money, { group: ",", read: { ungrouped: false } })
 *
 * Result.isSuccess(QuantityCodec.decode("$1,234.50", typed)) // => true
 * Result.isFailure(QuantityCodec.decode("$1234.50", typed)) // => true
 * ```
 *
 * @see {@link makeCodec} for options known only at runtime, as a `Result` (a codec reads too)
 * @see {@link codec} for writing and reading
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const decoder: {
  <const O extends DecoderOptions>(
    options: O & CodecCheck<UnitTable, O>
  ): <Units extends UnitTable, M extends Marks>(base: CodecBase<Units, M>) => Decoder<Units, MarksOf<M, O>>
  <Units extends UnitTable, M extends Marks, const O extends DecoderOptions>(
    base: CodecBase<Units, M>,
    options: O & CodecCheck<Units, O>
  ): Decoder<Units, MarksOf<M, O>>
} = dual(
  (args) => isVocabulary(args[0]),
  (base: Decoder, options: DecoderOptions): Decoder => buildCodec(lexiconOf(base), options) as unknown as Decoder
)

/**
 * Derives a codec from options known only at runtime, such as configuration,
 * failing with `QuantityError` when they are not consistent.
 *
 * **Example** (Options read from configuration)
 *
 * ```ts import.meta.vitest
 * import { Result } from "effect"
 * import { QuantityCodec } from "@lescommitters/effect-quantity"
 *
 * const Money = QuantityCodec.vocabulary({ USD: { "$": 0 } })
 * const scale: number = JSON.parse("2.5")
 *
 * Result.isFailure(QuantityCodec.make(Money, { write: { scale, mode: "half-even" } })) // => true
 * ```
 *
 * @see {@link codec} for options checked at compile time
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const makeCodec = <Units extends UnitTable, M extends Marks>(
  base: CodecBase<Units, M>,
  options: CodecOptions<Units>
): Result.Result<Codec<Units, Marks>, QuantityError> =>
  attempt(() => writing(buildCodec(lexiconOf(base), options as CodecOptions)) as unknown as Codec<Units, Marks>)

// A codec or an encoder writes as it states (D79): one made of a vocabulary without `write` is refused
const writing = (lexicon: Lexicon): Lexicon =>
  lexicon.notation.write === undefined
    ? invalid(`Invalid Codec: a codec states how it writes: write "fraction" or a precision (quantity-spec D79)`)
    : lexicon

// What other internal modules use of this one. They import these aliases, never the declarations: V8 reads an
// exported binding through a checked module cell on every use, even inside its own module, and on hot paths that
// costs inlining (sum ran ~20% slower). Hot paths stay within one module for the same reason.
export const spaceSeparators$ = spaceSeparators
export const groupSeparators$ = groupSeparators
export const unitSeparators$ = unitSeparators
export const roundingModes$ = roundingModes
export const invalidMode$ = invalidMode
export const notationNames$ = notationNames
export const plain$ = plain
export const dimensionKey$ = dimensionKey
export const decimalsIn$ = decimalsIn
export const precisionFor$ = precisionFor
export const writesFractions$ = writesFractions
