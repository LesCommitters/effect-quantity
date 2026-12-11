/**
 * Kinds of quantity: quantities of one dimension that mean different things,
 * such as a torque and an energy (both `N·m`), an absorbed dose and a dose
 * equivalent (both `J/kg`), or a net and a gross price (both `EUR`).
 *
 * **The model**
 *
 * A dimension does not tell kinds apart: `Quantity` adds `1 N·m` and `1 J`,
 * and finds them equal. A kind is declared once, with a name and the unit its
 * bare amounts are read in, and its values are values of their own: a value
 * of a kind is a quantity and the kind's name, equal only to a value of the
 * same kind and quantity (VIM 1.2: only quantities of one kind are compared).
 *
 * - The kind adds, subtracts, compares and scales its own values, which stay
 *   of it; a value of another kind is refused, by the types and at run time.
 * - Converting keeps the kind; so does every unit of the dimension, not only
 *   the base unit (`1.2 k€` of net price is a net price).
 * - A product or a quotient has no kind: forget the kind, compute with
 *   `Quantity`, and give the result its kind again with `from`.
 * - A kind may have a step (`Quantity.step`): its values are then multiples
 *   of it, checked when they are made, and kept by its operations.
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
 * const total = Net.sum(Net("1200"), Net("300"))
 * String(total) // => "NetPrice(1500 EUR)"
 * Equal.equals(Net("1"), Gross("1")) // => false
 * // Net.sum(total, Gross("1")) does not compile
 * Quantity.format(QuantityKind.forget(total)) // => "1500 EUR"
 * ```
 *
 * @stability unstable
 * @since 0.5.1
 */
import * as BigDecimal from "effect/BigDecimal"
import * as Equal from "effect/Equal"
import type * as Equivalence from "effect/Equivalence"
import { dual, identity } from "effect/Function"
import * as Hash from "effect/Hash"
import type { Inspectable } from "effect/Inspectable"
import * as Option from "effect/Option"
import type * as order from "effect/Order"
import type { Pipeable } from "effect/Pipeable"
import { pipeArguments } from "effect/Pipeable"
import { hasProperty } from "effect/Predicate"
import * as Result from "effect/Result"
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
 * Represents a kind: its name, its base unit, its step if any, the
 * constructors of its values, and the operations on them.
 *
 * **Details**
 *
 * A kind is a function: `Net("1200")` is 1200 of its base unit, and
 * `Net("1.2", kiloEuro)` 1.2 k€; it throws `QuantityError` on text that is no
 * amount, or on an amount off the kind's step. `read` returns a `Result`
 * instead, for text from outside the program.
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
  /** A value of the kind, as calling the kind does. */
  readonly make: (amount: Amount, unit?: QuantityUnit.Unit<D>) => Kinded<K, D, N>
  /** A value of the kind, or why the amount is none: text that is no amount, or an amount off the step. */
  readonly read: (amount: Amount, unit?: QuantityUnit.Unit<D>) => Result.Result<Kinded<K, D, N>, Quantity.QuantityError>
  /** The quantity as a value of the kind; throws `QuantityError` when it is off the step. */
  readonly from: (quantity: Quantity.Quantity<D>) => Kinded<K, D, N>
  /** The quantity as a value of the kind, or `"inexact"` when it is off the step. */
  readonly check: (
    quantity: Quantity.Quantity<D>
  ) => Quantity.Outcome<Kinded<K, D, N>, [N] extends [never] ? never : "inexact">
  /** Checks whether a value is a value of this kind. */
  readonly is: (u: unknown) => u is Kinded<K, D, N>
  /** The sum of two values of the kind. */
  readonly sum: Binary<Kinded<K, D, N>>
  /** The difference of two values of the kind. */
  readonly subtract: Binary<Kinded<K, D, N>>
  /** The lesser of two values of the kind. */
  readonly min: Binary<Kinded<K, D, N>>
  /** The greater of two values of the kind. */
  readonly max: Binary<Kinded<K, D, N>>
  /** The opposite of a value of the kind. */
  readonly negate: (self: Kinded<K, D, N>) => Kinded<K, D, N>
  /** A value of the kind times a safe integer, as `Quantity.times`. */
  readonly times: {
    (factor: number): (self: Kinded<K, D, N>) => Kinded<K, D, N>
    (self: Kinded<K, D, N>, factor: number): Kinded<K, D, N>
  }
  /** A value of the kind in another unit of its dimension, as `Quantity.convert`. */
  readonly convert: {
    (unit: QuantityUnit.Unit<D>): (self: Kinded<K, D, N>) => Quantity.Outcome<Kinded<K, D, N>, "non-terminating">
    (self: Kinded<K, D, N>, unit: QuantityUnit.Unit<D>): Quantity.Outcome<Kinded<K, D, N>, "non-terminating">
  }
  /** The order of the kind's values, by their quantities. */
  readonly Order: order.Order<Kinded<K, D, N>>
  /** The equivalence of the kind's values: equal quantities, whatever their units. */
  readonly Equivalence: Equivalence.Equivalence<Kinded<K, D, N>>
}

/**
 * A dual operation on two values of a kind.
 *
 * @stability unstable
 * @category models
 * @since 0.5.1
 */
export interface Binary<A> {
  (that: A): (self: A) => A
  (self: A, that: A): A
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
const decimalOf = (amount: Amount): Option.Option<BigDecimal.BigDecimal> => {
  if (typeof amount === "string") return BigDecimal.fromString(amount)
  if (typeof amount === "bigint") return Option.some(BigDecimal.fromBigInt(amount))
  return BigDecimal.isBigDecimal(amount) ? Option.some(amount) : Option.none()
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
 * String(Price.times(Price("0.15"), 3)) // => "Price(0.45 EUR)"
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
  const error = (message: string) => new Quantity.QuantityError({ message })
  const check = (quantity: Quantity.Quantity): Kinded<K, D, N> | "inexact" => {
    // the dimension, checked by the types, is checked again for untyped code
    if (!Dimension.Equivalence(quantity.unit.dimension, unit.dimension)) {
      throw error(`a ${name} is a quantity of ${Dimension.format(unit.dimension)}, not ${String(quantity)}`)
    }
    if (step !== undefined && !unchecked.isMultipleOf(quantity, step)) return "inexact"
    return new KindedImpl(name, quantity) as never
  }
  const read = (amount: Amount, of?: QuantityUnit.Unit): Result.Result<Kinded<K, D, N>, Quantity.QuantityError> => {
    const decimal = decimalOf(amount)
    if (Option.isNone(decimal)) return Result.fail(error(`a ${name} is an amount, not ${String(amount)}`))
    const r = check(Quantity.make(decimal.value, of ?? unit))
    return r === "inexact"
      ? Result.fail(error(`a ${name} is a multiple of ${Quantity.format(step!)}, not ${String(amount)}`))
      : Result.succeed(r)
  }
  const make = (amount: Amount, of?: QuantityUnit.Unit): Kinded<K, D, N> => {
    const r = read(amount, of)
    if (Result.isFailure(r)) throw r.failure
    return r.success
  }
  // the quantity of a value of this kind; another kind's, or no kind's, is refused for untyped code
  const own = (self: unknown): Quantity.Quantity => {
    // `instanceof`, the fast test of the kinded values this module makes; `isKinded` tests the brand
    if (!(self instanceof KindedImpl) || self.kind !== name) throw error(`a ${name} is expected, not ${String(self)}`)
    return self.quantity
  }
  const of = (quantity: Quantity.Quantity): Kinded<K, D, N> => new KindedImpl(name, quantity) as never
  const binary = (f: (a: Quantity.Quantity, b: Quantity.Quantity) => Quantity.Quantity) =>
    dual(2, (self: unknown, that: unknown) => of(f(own(self), own(that))))
  const self = Object.assign(make, {
    unit,
    step,
    make,
    read,
    from: (quantity: Quantity.Quantity) => {
      const r = check(quantity)
      if (r === "inexact") throw error(`a ${name} is a multiple of ${Quantity.format(step!)}, not ${String(quantity)}`)
      return r
    },
    check,
    is: (u: unknown): u is Kinded<K, D, N> => isKinded(u) && u.kind === name,
    sum: binary(unchecked.sum),
    subtract: binary(unchecked.subtract),
    min: binary((a, b) => Quantity.Order(a, b) <= 0 ? a : b),
    max: binary((a, b) => Quantity.Order(a, b) >= 0 ? a : b),
    negate: (x: unknown) => of(Quantity.negate(own(x))),
    times: dual(2, (x: unknown, factor: number) => of(Quantity.times(own(x), factor as never))),
    convert: dual(2, (x: unknown, to: QuantityUnit.Unit) => {
      const r = unchecked.convert(own(x), to)
      return Quantity.isDefined(r) ? of(r) : r
    }),
    Order: (a: unknown, b: unknown) => Quantity.Order(own(a), own(b)),
    Equivalence: (a: unknown, b: unknown) => Equal.equals(own(a), own(b))
  })
  // a function's own name is read-only: defined, not assigned
  Object.defineProperty(self, "name", { value: name })
  return self as never
}
