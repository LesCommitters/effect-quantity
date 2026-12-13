/**
 * Kinds of quantity in the types: quantities of one dimension that mean
 * different things, such as a torque and an energy (both `N·m`), an absorbed
 * dose and a dose equivalent (both `J/kg`), or a net and a gross price (both
 * `EUR`).
 *
 * **The model**
 *
 * A value of a kind is a quantity whose unit names the kind
 * (`QuantityUnit.withKind`): `Quantity` refuses to add, subtract, compare or
 * round two kinds at run time (VIM 1.2), keeps the kind through conversions
 * and scaling, and gives a product or a quotient none. This module puts the
 * kind in the type as well, so that mixing two kinds does not compile, with
 * these operations or with `Quantity`'s own.
 *
 * - A kind is declared once, with a name and the unit its bare amounts are
 *   read in, and optionally a step (`Quantity.step`) its values are
 *   multiples of. It makes values (`Net("1200")`), checks quantities
 *   (`Net.check`), and maps them within its dimension (`Net.map`).
 * - The operations are the same for every kind, and take values of one kind:
 *   `sum`, `subtract`, `min`, `max`, `negate`, `times`, `convert`, `Order`,
 *   `Equivalence`. They never leave the kind's step.
 * - A value of a kind is a `Quantity`: any `Quantity` function takes it.
 *   `forget` drops its kind, and another kind's `check` takes the quantity
 *   then: crossing kinds is explicit.
 *
 * Values are the quantities themselves: no wrapper is allocated, and
 * `Equal` is the quantities' (the values, kind or not).
 *
 * **Example** (net and gross prices)
 *
 * ```ts import.meta.vitest
 * import { Dimension, Quantity, QuantityKind, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const euro = QuantityUnit.make(Dimension.make("EUR"))
 * const Net = QuantityKind.make("NetPrice", euro)
 * const Gross = QuantityKind.make("GrossPrice", euro)
 *
 * const total = QuantityKind.sum(Net("1200"), Net("300"))
 * Quantity.format(total) // => "1500 EUR"
 * total.unit.kind // => "NetPrice"
 * // QuantityKind.sum(total, Gross("1")) does not compile, nor Quantity.sum
 * Gross.check(QuantityKind.forget(total)).unit.kind // => "GrossPrice"
 * ```
 *
 * @stability unstable
 * @since 0.5.1
 */
import * as BigDecimal from "effect/BigDecimal"
import { dual } from "effect/Function"
import type * as Ordering from "effect/Ordering"
import * as Dimension from "./Dimension.ts"
import * as unchecked from "./internal/quantity.ts"
import { type KindTypeId, ofKind$ as ofKind } from "./internal/quantity/quantity.ts"
import * as Quantity from "./Quantity.ts"
import * as QuantityUnit from "./QuantityUnit.ts"

type Exponents = Dimension.Exponents

// The kind in the type only: a value of a kind is a quantity whose unit names it

// The quantity of a kind's value: a multiple of the kind's step when it has one
type Of<D extends Exponents, N extends string> = [N] extends [never] ? Quantity.Quantity<D>
  : Quantity.MultipleOf<D, N>

// A kind's name, a literal: a name known only as `string` would make every kind one
type KindName<K extends string> = string extends K ? { readonly "a kind is named by a string literal": K } : unknown

// What checking a quantity adds: nothing when its type proves the kind's step, else `"inexact"`
type Checked<K extends string, D extends Exponents, N extends string, Q> = Q extends Of<D, N> ? Kinded<K, D, N>
  : Kinded<K, D, N> | "inexact"

// What mapping gives: the function's reasons, and its quantity checked
type Mapped<K extends string, D extends Exponents, N extends string, R> = R extends Quantity.Quantity<D>
  ? Checked<K, D, N, R>
  : R

/**
 * An amount, exactly: text (`"12.50"`), a `bigint`, or a `BigDecimal`. Never
 * a `number`, which may already be inexact (`0.1`).
 *
 * @stability unstable
 * @category models
 * @since 0.5.1
 */
export type Amount = string | bigint | BigDecimal.BigDecimal

/**
 * Represents a value of a kind: a quantity whose unit names the kind, a
 * multiple of the kind's step when it has one.
 *
 * **Details**
 *
 * A value of a kind is a `Quantity`, which every `Quantity` function takes;
 * a `Quantity` is no value of a kind (`check` makes one). Two kinds are told
 * apart by the types, and by `Quantity` at run time; `Equal` is the
 * quantities'.
 *
 * @stability unstable
 * @category models
 * @since 0.5.1
 */
export type Kinded<K extends string, D extends Exponents = Exponents, N extends string = never> =
  & Of<D, N>
  & {
    readonly [KindTypeId]: { readonly _K: (_: never) => K; readonly _D: (_: never) => D; readonly _N: (_: never) => N }
  }

/**
 * Represents a kind: its name, its unit, its step if any; it makes, checks
 * and maps the values of the kind.
 *
 * **Details**
 *
 * A kind is a function: `Net("1200")` is 1200 of its unit, and
 * `Net("1.2", kiloEuro)` 1.2 k€. It throws `QuantityError` on text that is no
 * amount, or on an amount off the kind's step: amounts written in the
 * program. A quantity from elsewhere (read, computed) is checked with
 * `check`, which returns `"inexact"` off the step.
 *
 * @stability unstable
 * @category models
 * @since 0.5.1
 */
export interface Kind<K extends string, D extends Exponents, N extends string = never> {
  (amount: Amount, unit?: QuantityUnit.Unit<D>): Kinded<K, D, N>
  /** The kind's name. */
  readonly name: K
  /** The unit bare amounts are read in, naming the kind. */
  readonly unit: QuantityUnit.Unit<D>
  /** The step the kind's values are multiples of, if any. */
  readonly step: Quantity.Step<D, N> | undefined
  /**
   * The quantity as a value of the kind, or `"inexact"` when it is off the
   * step; never `"inexact"` when its type proves the step (a rounding to it).
   * A quantity of another kind is refused: `forget` its kind first.
   */
  readonly check: <Q extends Quantity.Quantity<D>>(quantity: Q) => Checked<K, D, N, Q>
  /**
   * A value of the kind whose quantity a function of the dimension gives,
   * checked again: the function's reason, or `"inexact"` off the step.
   */
  readonly map: {
    (f: (quantity: Of<D, N>) => Of<D, N>): (self: Kinded<K, D, N>) => Kinded<K, D, N>
    <R extends Quantity.Outcome<Quantity.Quantity<D>>>(
      f: (quantity: Of<D, N>) => R
    ): (self: Kinded<K, D, N>) => Mapped<K, D, N, R>
    (self: Kinded<K, D, N>, f: (quantity: Of<D, N>) => Of<D, N>): Kinded<K, D, N>
    <R extends Quantity.Outcome<Quantity.Quantity<D>>>(
      self: Kinded<K, D, N>,
      f: (quantity: Of<D, N>) => R
    ): Mapped<K, D, N, R>
  }
  /** Checks whether a value is a value of this kind. */
  readonly is: (u: unknown) => u is Kinded<K, D, N>
}

const error = (message: string) => new Quantity.QuantityError({ message })

/**
 * Checks whether a value is a value of some kind: a quantity whose unit
 * names one.
 *
 * @stability unstable
 * @category guards
 * @since 0.5.1
 */
export const isKinded = (u: unknown): u is Kinded<string> => Quantity.isQuantity(u) && u.unit.kind !== undefined

/**
 * The quantity of a value of a kind, its kind dropped: the same value, in
 * the same unit naming no kind.
 *
 * @stability unstable
 * @category getters
 * @since 0.5.1
 */
export const forget = <K extends string, D extends Exponents, N extends string>(self: Kinded<K, D, N>): Of<D, N> =>
  ofKind(self, undefined) as never

// An amount as a decimal; a number, from untyped code, is refused
const decimalOf = (amount: Amount): BigDecimal.BigDecimal | undefined => {
  if (typeof amount === "string") {
    const decimal = BigDecimal.fromString(amount)
    return decimal._tag === "Some" ? decimal.value : undefined
  }
  if (typeof amount === "bigint") return BigDecimal.fromBigInt(amount)
  return BigDecimal.isBigDecimal(amount) ? amount : undefined
}

/**
 * Creates a kind from its name and the unit its bare amounts are read in;
 * optionally a step, which its values are multiples of.
 *
 * **Details**
 *
 * The kind covers the unit's dimension: its values may be in any unit of it.
 * Two kinds of one name are one kind: name each kind once.
 *
 * **Example** (prices in cents)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantityKind, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const euro = QuantityUnit.make(Dimension.make("EUR"))
 * const Cent = Quantity.step("Cent", Quantity.make(BigDecimal.fromStringUnsafe("0.01"), euro))
 * const Price = QuantityKind.make("Price", euro, { step: Cent })
 *
 * Quantity.format(QuantityKind.times(Price("0.15"), 3)) // => "0.45 EUR"
 * Price.check(Quantity.make(BigDecimal.fromStringUnsafe("0.155"), euro)) // => "inexact"
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.5.1
 */
export const make = <const K extends string, D extends Exponents, N extends string = never>(
  name: K & KindName<K>,
  unit: QuantityUnit.Unit<D>,
  options?: { readonly step?: Quantity.Step<NoInfer<D>, N> | undefined } | undefined
): Kind<K, D, N> => {
  const step = options?.step
  const check = (quantity: Quantity.Quantity): Quantity.Quantity | "inexact" => {
    // the dimension and the kind, checked by the types, are checked again for untyped code
    if (!Dimension.Equivalence(quantity.unit.dimension, unit.dimension)) {
      throw error(`a ${name} is a quantity of ${Dimension.format(unit.dimension)}, not ${String(quantity)}`)
    }
    const other = quantity.unit.kind
    if (other !== undefined && other !== name) throw error(`a ${other} is not a ${name}: forget its kind first`)
    return step !== undefined && !unchecked.isMultipleOf(quantity, step) ? "inexact" : ofKind(quantity, name)
  }
  const kind = (amount: Amount, of?: QuantityUnit.Unit): Quantity.Quantity => {
    const decimal = decimalOf(amount)
    if (decimal === undefined) throw error(`a ${name} is an amount, not ${String(amount)}`)
    const r = check(Quantity.make(decimal, of ?? unit))
    if (r === "inexact") throw error(`a ${name} is a multiple of ${Quantity.format(step!)}, not ${String(amount)}`)
    return r
  }
  const self = Object.assign(kind, {
    unit: QuantityUnit.withKind(unit, name),
    step,
    check,
    // the function's quantity checked again: of the kind, of none (a product), or of another kind, refused
    map: dual(2, (x: Quantity.Quantity, f: (q: Quantity.Quantity) => Quantity.Quantity | Quantity.Undefined) => {
      const r = f(x)
      return typeof r === "string" ? r : check(r)
    }),
    is: (u: unknown) => Quantity.isQuantity(u) && u.unit.kind === name
  })
  // a function's own name is read-only: defined, not assigned
  Object.defineProperty(self, "name", { value: name })
  return self as never
}

/**
 * A dual operation on two values of one kind.
 *
 * @stability unstable
 * @category models
 * @since 0.6.0
 */
export interface Binary {
  <K extends string, D extends Exponents, N extends string>(
    that: Kinded<K, D, N>
  ): (self: Kinded<K, D, N>) => Kinded<K, D, N>
  <K extends string, D extends Exponents, N extends string>(
    self: Kinded<K, D, N>,
    that: Kinded<NoInfer<K>, NoInfer<D>, NoInfer<N>>
  ): Kinded<K, D, N>
}

/**
 * The sum of two values of one kind, of the kind (`Quantity.sum`).
 *
 * @stability unstable
 * @category math
 * @since 0.6.0
 */
export const sum: Binary = Quantity.sum as never

/**
 * The difference of two values of one kind, of the kind
 * (`Quantity.subtract`).
 *
 * @stability unstable
 * @category math
 * @since 0.6.0
 */
export const subtract: Binary = Quantity.subtract as never

/**
 * The lesser of two values of one kind (`Quantity.min`).
 *
 * @stability unstable
 * @category math
 * @since 0.6.0
 */
export const min: Binary = Quantity.min as never

/**
 * The greater of two values of one kind (`Quantity.max`).
 *
 * @stability unstable
 * @category math
 * @since 0.6.0
 */
export const max: Binary = Quantity.max as never

/**
 * The opposite of a value of a kind, of the kind (`Quantity.negate`).
 *
 * @stability unstable
 * @category math
 * @since 0.6.0
 */
export const negate: <K extends string, D extends Exponents, N extends string>(
  self: Kinded<K, D, N>
) => Kinded<K, D, N> = Quantity.negate as never

/**
 * A value of a kind times a safe integer, of the kind (`Quantity.times`).
 *
 * @stability unstable
 * @category math
 * @since 0.6.0
 */
export const times: {
  (factor: number): <K extends string, D extends Exponents, N extends string>(self: Kinded<K, D, N>) => Kinded<K, D, N>
  <K extends string, D extends Exponents, N extends string>(self: Kinded<K, D, N>, factor: number): Kinded<K, D, N>
} = Quantity.times as never

/**
 * A value of a kind in another unit of its dimension, of the kind
 * (`Quantity.convert`).
 *
 * @stability unstable
 * @category conversions
 * @since 0.6.0
 */
export const convert: {
  <D extends Exponents>(
    unit: QuantityUnit.Unit<D>
  ): <K extends string, N extends string>(
    self: Kinded<K, D, N>
  ) => Quantity.Outcome<Kinded<K, D, N>, "non-terminating">
  <K extends string, D extends Exponents, N extends string>(
    self: Kinded<K, D, N>,
    unit: QuantityUnit.Unit<NoInfer<D>>
  ): Quantity.Outcome<Kinded<K, D, N>, "non-terminating">
} = Quantity.convert as never

/**
 * The order of the values of one kind, by their quantities.
 *
 * @stability unstable
 * @category instances
 * @since 0.6.0
 */
export const Order: <K extends string, D extends Exponents, N extends string>(
  self: Kinded<K, D, N>,
  that: Kinded<NoInfer<K>, NoInfer<D>, NoInfer<N>>
) => Ordering.Ordering = Quantity.Order as never

/**
 * The equivalence of the values of one kind: equal quantities, whatever
 * their units.
 *
 * @stability unstable
 * @category instances
 * @since 0.6.0
 */
export const Equivalence: <K extends string, D extends Exponents, N extends string>(
  self: Kinded<K, D, N>,
  that: Kinded<NoInfer<K>, NoInfer<D>, NoInfer<N>>
) => boolean = Quantity.Equivalence as never
