/**
 * Kinds of quantity: quantities of one dimension that mean different things,
 * such as a torque and an energy (both `N·m`), an absorbed dose and a dose
 * equivalent (both `J/kg`), or a net and a gross price (both `EUR`).
 *
 * **The model**
 *
 * A dimension does not tell kinds apart: `Quantity` adds `1 N·m` and `1 J`,
 * and finds them equal. A value of a kind is a quantity and the kind's name,
 * equal only to a value of the same kind and quantity (VIM 1.2: only
 * quantities of one kind are compared).
 *
 * - A kind is declared once, with a name and the unit its bare amounts are
 *   read in, and optionally a step (`Quantity.step`) its values are
 *   multiples of. It makes values (`Net("1200")`), checks quantities
 *   (`Net.check`), and maps them within its dimension (`Net.map`).
 * - The operations are the same for every kind, and take values of one kind:
 *   `sum`, `subtract`, `min`, `max`, `negate`, `times`, `convert`, `Order`,
 *   `Equivalence`. They never leave the kind's step. Another kind is refused,
 *   by the types and at run time.
 * - Anything else, a product, a rounding, a change of kind, is a function
 *   of the quantity: `Net.map` keeps the kind and checks the step again;
 *   `forget` and another kind's `check` cross kinds.
 *
 * **Example** (net and gross prices)
 *
 * ```ts import.meta.vitest
 * import { Dimension, Quantity, QuantityKind, QuantityUnit } from "@lescommitters/effect-quantity"
 * import { Equal } from "effect"
 *
 * const euro = QuantityUnit.make(Dimension.make("EUR"))
 * const Net = QuantityKind.make("NetPrice", euro)
 * const Gross = QuantityKind.make("GrossPrice", euro)
 *
 * const total = QuantityKind.sum(Net("1200"), Net("300"))
 * String(total) // => "NetPrice(1500 EUR)"
 * Equal.equals(Net("1"), Gross("1")) // => false
 * // QuantityKind.sum(total, Gross("1")) does not compile
 * Quantity.format(QuantityKind.forget(total)) // => "1500 EUR"
 * ```
 *
 * @stability unstable
 * @since 0.5.1
 */
import * as BigDecimal from "effect/BigDecimal"
import * as Equal from "effect/Equal"
import { dual, identity } from "effect/Function"
import * as Hash from "effect/Hash"
import type { Inspectable } from "effect/Inspectable"
import type * as Ordering from "effect/Ordering"
import type { Pipeable } from "effect/Pipeable"
import { pipeArguments } from "effect/Pipeable"
import { hasProperty } from "effect/Predicate"
import * as Dimension from "./Dimension.ts"
import * as unchecked from "./internal/quantity.ts"
import * as Quantity from "./Quantity.ts"
import type * as QuantityUnit from "./QuantityUnit.ts"

type Exponents = Dimension.Exponents

const TypeId = "~effect/QuantityKind"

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
 * Represents a value of a kind: a quantity and the kind's name.
 *
 * **Details**
 *
 * Equality and hashing include the kind: values of two kinds are never
 * `Equal`, and values of one kind are when their quantities are, whatever
 * their units. A value of a kind is not a `Quantity`: `forget` gives its
 * quantity.
 *
 * @stability unstable
 * @category models
 * @since 0.5.1
 */
export interface Kinded<K extends string, D extends Exponents = Exponents, N extends string = never>
  extends Pipeable, Equal.Equal, Inspectable
{
  readonly [TypeId]: { readonly _K: (_: never) => K; readonly _D: (_: never) => D; readonly _N: (_: never) => N }
  /** The kind's name. */
  readonly kind: K
  /** The quantity, a multiple of the kind's step when it has one. */
  readonly quantity: Of<D, N>
}

/**
 * Represents a kind: its name, its base unit, its step if any; it makes,
 * checks and maps the values of the kind.
 *
 * **Details**
 *
 * A kind is a function: `Net("1200")` is 1200 of its base unit, and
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
  /** The unit bare amounts are read in. */
  readonly unit: QuantityUnit.Unit<D>
  /** The step the kind's values are multiples of, if any. */
  readonly step: Quantity.Step<D, N> | undefined
  /**
   * The quantity as a value of the kind, or `"inexact"` when it is off the
   * step; never `"inexact"` when its type proves the step (a rounding to it).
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

const variance = { _K: identity, _D: identity, _N: identity }

class KindedImpl {
  readonly kind: string
  readonly quantity: Quantity.Quantity
  constructor(kind: string, quantity: Quantity.Quantity) {
    this.kind = kind
    this.quantity = quantity
  }
  declare readonly [TypeId]: { readonly _K: (_: never) => any };
  [Equal.symbol](that: unknown): boolean {
    return isKinded(that) && that.kind === this.kind && Equal.equals(this.quantity, that.quantity)
  }
  [Hash.symbol](): number {
    return Hash.combine(Hash.string(this.kind))(Quantity.hash(this.quantity))
  }
  pipe() {
    return pipeArguments(this, arguments)
  }
  toString() {
    return `${this.kind}(${Quantity.format(this.quantity)})`
  }
  toJSON() {
    return { _id: "QuantityKind", kind: this.kind, quantity: Quantity.format(this.quantity) }
  }
  [Symbol.for("nodejs.util.inspect.custom")]() {
    return this.toJSON()
  }
}
// The brand, as data on the prototype: the guards test its presence, nothing reads it
Object.defineProperty(KindedImpl.prototype, TypeId, { value: variance })

const error = (message: string) => new Quantity.QuantityError({ message })

/**
 * Checks whether a value is a value of some kind.
 *
 * @stability unstable
 * @category guards
 * @since 0.5.1
 */
export const isKinded = (u: unknown): u is Kinded<string> => hasProperty(u, TypeId)

/**
 * The quantity of a value of a kind, which plain `Quantity` operations take.
 *
 * @stability unstable
 * @category getters
 * @since 0.5.1
 */
export const forget = <K extends string, D extends Exponents, N extends string>(self: Kinded<K, D, N>): Of<D, N> =>
  self.quantity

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
 * String(QuantityKind.times(Price("0.15"), 3)) // => "Price(0.45 EUR)"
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
  const check = (quantity: Quantity.Quantity): KindedImpl | "inexact" => {
    // the dimension, checked by the types, is checked again for untyped code
    if (!Dimension.Equivalence(quantity.unit.dimension, unit.dimension)) {
      throw error(`a ${name} is a quantity of ${Dimension.format(unit.dimension)}, not ${String(quantity)}`)
    }
    return step !== undefined && !unchecked.isMultipleOf(quantity, step) ? "inexact" : new KindedImpl(name, quantity)
  }
  const kind = (amount: Amount, of?: QuantityUnit.Unit): KindedImpl => {
    const decimal = decimalOf(amount)
    if (decimal === undefined) throw error(`a ${name} is an amount, not ${String(amount)}`)
    const r = check(Quantity.make(decimal, of ?? unit))
    if (r === "inexact") throw error(`a ${name} is a multiple of ${Quantity.format(step!)}, not ${String(amount)}`)
    return r
  }
  const self = Object.assign(kind, {
    unit,
    step,
    check,
    map: dual(2, (x: unknown, f: (q: Quantity.Quantity) => Quantity.Quantity | Quantity.Undefined) => {
      if (!(x instanceof KindedImpl) || x.kind !== name) throw error(`a ${name} is expected, not ${String(x)}`)
      const r = f(x.quantity)
      return typeof r === "string" ? r : check(r)
    }),
    is: (u: unknown) => isKinded(u) && u.kind === name
  })
  // a function's own name is read-only: defined, not assigned
  Object.defineProperty(self, "name", { value: name })
  return self as never
}

// The quantity of a value of some kind; no kind, from untyped code, is refused
const own = (self: unknown): KindedImpl => {
  // `instanceof`, the fast test of the kinded values this module makes; `isKinded` tests the brand
  if (!(self instanceof KindedImpl)) throw error(`a value of a kind is expected, not ${String(self)}`)
  return self
}

// The kind two values share; two kinds, from untyped code, are refused
const kindOf = (self: unknown, that: unknown): string => {
  const a = own(self), b = own(that)
  if (a.kind !== b.kind) throw error(`a ${a.kind} is not a ${b.kind}`)
  return a.kind
}

const binary = (f: (a: Quantity.Quantity, b: Quantity.Quantity) => Quantity.Quantity) =>
  dual(2, (self: KindedImpl, that: KindedImpl) => new KindedImpl(kindOf(self, that), f(self.quantity, that.quantity)))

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
 * The sum of two values of one kind, of the kind.
 *
 * @stability unstable
 * @category math
 * @since 0.6.0
 */
export const sum: Binary = binary(unchecked.sum) as never

/**
 * The difference of two values of one kind, of the kind.
 *
 * @stability unstable
 * @category math
 * @since 0.6.0
 */
export const subtract: Binary = binary(unchecked.subtract) as never

/**
 * The lesser of two values of one kind.
 *
 * @stability unstable
 * @category math
 * @since 0.6.0
 */
export const min: Binary = binary((a, b) => Quantity.Order(a, b) <= 0 ? a : b) as never

/**
 * The greater of two values of one kind.
 *
 * @stability unstable
 * @category math
 * @since 0.6.0
 */
export const max: Binary = binary((a, b) => Quantity.Order(a, b) >= 0 ? a : b) as never

/**
 * The opposite of a value of a kind, of the kind.
 *
 * @stability unstable
 * @category math
 * @since 0.6.0
 */
export const negate = <K extends string, D extends Exponents, N extends string>(
  self: Kinded<K, D, N>
): Kinded<K, D, N> => {
  const x = own(self)
  return new KindedImpl(x.kind, Quantity.negate(x.quantity)) as never
}

/**
 * A value of a kind times a safe integer, as `Quantity.times`, of the kind.
 *
 * @stability unstable
 * @category math
 * @since 0.6.0
 */
export const times: {
  (factor: number): <K extends string, D extends Exponents, N extends string>(self: Kinded<K, D, N>) => Kinded<K, D, N>
  <K extends string, D extends Exponents, N extends string>(self: Kinded<K, D, N>, factor: number): Kinded<K, D, N>
} = dual(2, (self: unknown, factor: number) => {
  const x = own(self)
  return new KindedImpl(x.kind, Quantity.times(x.quantity, factor as never))
})

/**
 * A value of a kind in another unit of its dimension, as `Quantity.convert`,
 * of the kind.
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
} = dual(2, (self: unknown, unit: QuantityUnit.Unit) => {
  const x = own(self)
  const r = unchecked.convert(x.quantity, unit)
  return Quantity.isDefined(r) ? new KindedImpl(x.kind, r) : r
})

/**
 * The order of the values of one kind, by their quantities.
 *
 * @stability unstable
 * @category instances
 * @since 0.6.0
 */
export const Order = <K extends string, D extends Exponents, N extends string>(
  self: Kinded<K, D, N>,
  that: Kinded<NoInfer<K>, NoInfer<D>, NoInfer<N>>
): Ordering.Ordering => (kindOf(self, that), Quantity.Order(self.quantity, that.quantity))

/**
 * The equivalence of the values of one kind: equal quantities, whatever
 * their units.
 *
 * @stability unstable
 * @category instances
 * @since 0.6.0
 */
export const Equivalence = <K extends string, D extends Exponents, N extends string>(
  self: Kinded<K, D, N>,
  that: Kinded<NoInfer<K>, NoInfer<D>, NoInfer<N>>
): boolean => (kindOf(self, that), Equal.equals(self.quantity, that.quantity))
