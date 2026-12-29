/**
 * Points on affine scales, such as temperature readings in `°C` or `°F`,
 * kept apart from quantities, which are amounts.
 *
 * **The model**
 *
 * A reading of 20 °C is a point, not an amount: adding two readings
 * (`20 °C + 68 °F`) has no meaning, and "twice as hot as 10 °C" depends on
 * where the scale puts its zero. What is meaningful:
 *
 * - point − point: a `Quantity`, the difference (`30 °C − 20 °C` is `10 K`);
 * - point + quantity: a point (`20 °C + 10 K` is `30 °C`);
 * - comparing points, and converting a point to another scale.
 *
 * A `Scale` is a unit for its degrees and an origin, its zero, as a quantity
 * of the dimension: Celsius has kelvin degrees and its zero at `273.15 K`;
 * Fahrenheit has degrees of `5/9 K` and its zero at `459.67` of those degrees.
 * Converting a point moves its zero; converting a difference does not, which
 * is why points and quantities are different types: the same unit can hold
 * either, and they convert differently.
 *
 * Everything is exact, as in `Quantity`: a conversion whose result has no
 * finite decimal (`100 °F` in Celsius) is `"non-terminating"`, and
 * `convertRounded` rounds explicitly.
 *
 * @stability unstable
 * @since 0.1.0
 */
import * as BigDecimal from "effect/BigDecimal"
import * as Equal from "effect/Equal"
import { dual, identity } from "effect/Function"
import * as Hash from "effect/Hash"
import type { Inspectable } from "effect/Inspectable"
import * as order from "effect/Order"
import type { Pipeable } from "effect/Pipeable"
import { pipeArguments } from "effect/Pipeable"
import { hasProperty } from "effect/Predicate"
import * as Result from "effect/Result"
import * as Dimension from "./Dimension.ts"
import * as unchecked from "./internal/quantity.ts"
import { canonicalAmount } from "./internal/quantity/quantity.ts"
import * as Quantity from "./Quantity.ts"
import * as QuantityUnit from "./QuantityUnit.ts"

type Exponents = Dimension.Exponents

const TypeId = "~effect/QuantityPoint"

const ScaleTypeId = "~effect/QuantityPoint/Scale"

/**
 * Represents an affine scale: a unit for its degrees, an origin (its zero, as
 * a quantity of the dimension), and the symbol its points are written with.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export interface Scale<out D extends Exponents = Exponents> extends Pipeable, Inspectable {
  readonly [ScaleTypeId]: { readonly _D: (_: never) => D }
  readonly unit: QuantityUnit.Unit<D>
  readonly origin: Quantity.Quantity<D>
  readonly symbol: string
  /** The lowest point of the scale, as a quantity from the dimension's zero, if it has one (`0 K`). */
  readonly lowest?: Quantity.Quantity<D> | undefined
}

/**
 * Represents a point on an affine scale: an amount of the scale's degrees
 * from its zero.
 *
 * **Details**
 *
 * Equality, order and hashing compare the point denoted, whatever its scale:
 * `0 °C` and `32 °F` are `Equal`.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export interface Point<out D extends Exponents = Exponents> extends Pipeable, Equal.Equal, Inspectable {
  readonly [TypeId]: { readonly _D: (_: never) => D }
  readonly scale: Scale<D>
  /** The point's distance from its scale's zero, as a quantity. */
  readonly offset: Quantity.Quantity<D>
}

const variance = { _D: identity }

class ScaleImpl {
  readonly unit: QuantityUnit.Unit
  readonly origin: Quantity.Quantity
  readonly symbol: string
  readonly lowest: Quantity.Quantity | undefined
  constructor(
    unit: QuantityUnit.Unit,
    origin: Quantity.Quantity,
    symbol: string,
    lowest: Quantity.Quantity | undefined
  ) {
    this.unit = unit
    this.origin = origin
    this.symbol = symbol
    this.lowest = lowest
  }
  declare readonly [ScaleTypeId]: { readonly _D: (_: never) => any }
  pipe() {
    return pipeArguments(this, arguments)
  }
  toString() {
    return `Scale(${this.symbol})`
  }
  toJSON() {
    return {
      _id: "Scale",
      symbol: this.symbol,
      unit: QuantityUnit.format(this.unit),
      origin: Quantity.format(this.origin)
    }
  }
  [Symbol.for("nodejs.util.inspect.custom")]() {
    return this.toJSON()
  }
}
// The brand, as data on the prototype: the guards test its presence, nothing reads it
Object.defineProperty(ScaleImpl.prototype, ScaleTypeId, { value: variance })

class PointImpl {
  readonly scale: Scale
  readonly offset: Quantity.Quantity
  // The point denoted, worked out once when the point is made: a point too far from its scale's origin to be
  // denoted exactly is refused then, so equality, hashing and order never fail
  readonly denoted: Quantity.Quantity
  constructor(scale: Scale, offset: Quantity.Quantity, denoted?: Quantity.Quantity) {
    this.scale = scale
    this.offset = offset
    this.denoted = denoted ?? unchecked.sum(offset, scale.origin)
  }
  declare readonly [TypeId]: { readonly _D: (_: never) => any };
  [Equal.symbol](that: unknown): boolean {
    return isPoint(that) && Equivalence(this as unknown as Point, that)
  }
  [Hash.symbol](): number {
    return Quantity.hash(absolute(this as unknown as Point))
  }
  pipe() {
    return pipeArguments(this, arguments)
  }
  toString() {
    return `Point(${format(this as unknown as Point)})`
  }
  toJSON() {
    return { _id: "Point", point: format(this as unknown as Point) }
  }
  [Symbol.for("nodejs.util.inspect.custom")]() {
    return this.toJSON()
  }
}
// The brand, as data on the prototype: the guards test its presence, nothing reads it
Object.defineProperty(PointImpl.prototype, TypeId, { value: variance })

/**
 * Checks whether a value is a `Point`.
 *
 * @stability unstable
 * @category guards
 * @since 0.1.0
 */
export const isPoint = (u: unknown): u is Point => hasProperty(u, TypeId)

/**
 * Checks whether a value is a `Scale`.
 *
 * @stability unstable
 * @category guards
 * @since 0.1.0
 */
export const isScale = (u: unknown): u is Scale => hasProperty(u, ScaleTypeId)

/**
 * Creates an affine scale from the unit of its degrees, its zero as a
 * quantity of the dimension, and the symbol its points are written with;
 * optionally its lowest point, as a quantity from the dimension's zero
 * (`0 K` for temperatures): no point of the scale is below it.
 *
 * **Details**
 *
 * Throws `QuantityError` when the origin or the lowest point is not of the
 * unit's dimension (reachable only from untyped code).
 *
 * **Example** (Kelvin, Celsius, and Fahrenheit)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { Dimension, Quantity, QuantityPoint, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const K = QuantityUnit.make(Dimension.make("K"))
 * // 5/9 K: positive amounts define units
 * const fiveKelvin = QuantityUnit.define(Quantity.make(BigDecimal.fromBigInt(5n), K))
 * const nine = QuantityUnit.define(Quantity.make(BigDecimal.fromBigInt(9n), QuantityUnit.one))
 * if (!Quantity.isDefined(fiveKelvin) || !Quantity.isDefined(nine)) throw new Error("not positive")
 * const degreeF = QuantityUnit.divide(fiveKelvin, nine)
 * const zero = { lowest: Quantity.make(BigDecimal.fromBigInt(0n), K) }
 * const kelvin = QuantityPoint.makeScale(K, Quantity.make(BigDecimal.fromBigInt(0n), K), "K", zero)
 * const celsius = QuantityPoint.makeScale(K, Quantity.make(BigDecimal.fromStringUnsafe("273.15"), K), "°C", zero)
 * const fahrenheit = QuantityPoint.makeScale(degreeF, Quantity.make(BigDecimal.fromStringUnsafe("459.67"), degreeF), "°F", zero)
 *
 * const boiling = QuantityPoint.makeUnsafe(BigDecimal.fromBigInt(100n), celsius)
 * const inFahrenheit = QuantityPoint.convert(boiling, fahrenheit)
 * Quantity.isDefined(inFahrenheit) && QuantityPoint.format(inFahrenheit) // => "212 °F"
 * const inKelvin = QuantityPoint.convert(boiling, kelvin)
 * Quantity.isDefined(inKelvin) && QuantityPoint.format(inKelvin) // => "373.15 K"
 * QuantityPoint.make(BigDecimal.fromBigInt(-300n), celsius) // => "out-of-domain"
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const makeScale = <D extends Exponents>(
  unit: QuantityUnit.Unit<D>,
  origin: Quantity.Quantity<NoInfer<D>>,
  symbol: string,
  options?: { readonly lowest?: Quantity.Quantity<NoInfer<D>> | undefined } | undefined
): Scale<D> => {
  const lowest = options?.lowest
  for (const [name, q] of [["origin", origin], ["lowest point", lowest]] as const) {
    if (q !== undefined && !Dimension.equals(q.unit.dimension, unit.dimension)) {
      throw new Quantity.QuantityError({
        message: `the ${name} ${Quantity.format(q)} is not of the dimension of ${QuantityUnit.format(unit)}`
      })
    }
  }
  return new ScaleImpl(unit, origin, symbol, lowest) as unknown as Scale<D>
}

// A point on a scale, its offset from the scale's origin given, unless below the scale's lowest point
const pointIn = (scale: Scale, offset: Quantity.Quantity): Quantity.Outcome<Point, "out-of-domain"> => {
  const point = pointOn(scale, offset)
  return scale.lowest !== undefined && Quantity.Order(absolute(point), scale.lowest) < 0 ? "out-of-domain" : point
}

// A point on a scale, its offset from the scale's origin given
const pointOn = (scale: Scale, offset: Quantity.Quantity): Point => new PointImpl(scale, offset) as unknown as Point

// A point's offset from the origin of a scale of its dimension, in its own unit
const fromOrigin = (self: Point, scale: Scale): Quantity.Quantity => unchecked.subtract(absolute(self), scale.origin)

/**
 * Creates a point from an amount of a scale's degrees: `"out-of-domain"`
 * below the lowest point of a scale that has one (the SI temperature
 * scales have absolute zero: `-300 °C` is no temperature).
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const make = <D extends Exponents>(
  amount: BigDecimal.BigDecimal,
  scale: Scale<D>
): Quantity.Outcome<Point<D>, "out-of-domain"> =>
  pointIn(scale, Quantity.make(amount, scale.unit)) as Quantity.Outcome<Point<D>, "out-of-domain">

/**
 * Creates a point from an amount of a scale's degrees, throwing
 * `QuantityError` below the scale's lowest point.
 *
 * **When to use**
 *
 * Use with constants known to be on their scale.
 *
 * @see {@link make} for points that may be below the scale's lowest point
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const makeUnsafe = <D extends Exponents>(amount: BigDecimal.BigDecimal, scale: Scale<D>): Point<D> => {
  const point = make(amount, scale)
  if (typeof point === "string") {
    throw new Quantity.QuantityError({
      message: `${BigDecimal.format(amount)} ${scale.symbol} is below the lowest point of its scale`
    })
  }
  return point
}

/**
 * The point as a quantity from the dimension's zero: `20 °C` is `293.15 K`.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const absolute = <D extends Exponents>(self: Point<D>): Quantity.Quantity<D> =>
  (self as unknown as PointImpl).denoted as Quantity.Quantity<D>

/**
 * The amount of the scale's degrees the point is at, when it has a finite
 * decimal: a point moved by a quantity in another unit may not (`0 °C` moved
 * by `1` degree Fahrenheit is at `5/9` degree Celsius).
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const amount = (self: Point): Quantity.Outcome<BigDecimal.BigDecimal, "non-terminating"> => {
  const offset = unchecked.convert(self.offset, self.scale.unit)
  return typeof offset === "string" ? offset : offset.amount
}

/**
 * The difference between two points of one dimension, a quantity: `30 °C`
 * minus `68 °F` is `10 K`.
 *
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const difference: {
  <E extends Exponents>(
    that: Point<E>
  ): <D extends Exponents>(self: Point<D> & Dimension.SameAs<E, D>) => Quantity.Quantity<D>
  <D extends Exponents, E extends Exponents>(
    self: Point<D>,
    that: Point<E> & Dimension.SameAs<D, E>
  ): Quantity.Quantity<D>
} = dual(2, (self: Point, that: Point): Quantity.Quantity => {
  // Same scale: the offsets alone, in the scale's unit
  if (self.scale === that.scale) return unchecked.subtract(self.offset, that.offset)
  return unchecked.sum(
    unchecked.subtract(self.offset, that.offset),
    unchecked.subtract(self.scale.origin, that.scale.origin)
  )
})

/**
 * Moves a point by a quantity of its dimension: `20 °C` moved by `10 K` is
 * `30 °C`; `"out-of-domain"` below the scale's lowest point.
 *
 * @stability unstable
 * @category math
 * @since 0.1.0
 */
export const translate: {
  <E extends Exponents>(
    by: Quantity.Quantity<E>
  ): <D extends Exponents>(self: Point<D> & Dimension.SameAs<E, D>) => Quantity.Outcome<Point<D>, "out-of-domain">
  <D extends Exponents, E extends Exponents>(
    self: Point<D>,
    by: Quantity.Quantity<E> & Dimension.SameAs<D, E>
  ): Quantity.Outcome<Point<D>, "out-of-domain">
} = dual(
  2,
  (self: Point, by: Quantity.Quantity): Quantity.Outcome<Point, "out-of-domain"> =>
    pointIn(self.scale, unchecked.sum(self.offset, by))
)

/**
 * Expresses a point on another scale of its dimension, exactly:
 * `"non-terminating"` when its amount has no finite decimal there (`100 °F`
 * in Celsius; `format` still writes it there, `340/9 °C`), `"out-of-domain"`
 * below that scale's lowest point.
 *
 * @stability unstable
 * @category converting
 * @since 0.1.0
 */
export const convert: {
  <E extends Exponents>(
    scale: Scale<E>
  ): <D extends Exponents>(
    self: Point<D> & Dimension.SameAs<E, D>
  ) => Quantity.Outcome<Point<D>, "non-terminating" | "out-of-domain">
  <D extends Exponents, E extends Exponents>(
    self: Point<D>,
    scale: Scale<E> & Dimension.SameAs<D, E>
  ): Quantity.Outcome<Point<D>, "non-terminating" | "out-of-domain">
} = dual(
  2,
  (self: Point, scale: Scale): Quantity.Outcome<Point, "non-terminating" | "out-of-domain"> => {
    if (self.scale === scale) return self
    if (scale.origin.unit === scale.unit) {
      const denoted = (self as unknown as PointImpl).denoted
      const absInScale = unchecked.convert(denoted, scale.unit)
      if (typeof absInScale === "string") return absInScale
      const offset = unchecked.subtract(absInScale, scale.origin)
      if (scale.lowest === undefined || scale.lowest === self.scale.lowest) {
        return new PointImpl(scale, offset, denoted) as unknown as Point
      }
      return pointIn(scale, offset)
    }
    const offset = unchecked.convert(fromOrigin(self, scale), scale.unit)
    return typeof offset === "string" ? offset : pointIn(scale, offset)
  }
)

/**
 * Expresses a point on another scale of its dimension, rounded to `scale`
 * decimals of its degrees with `mode`: `"out-of-domain"` when the rounded
 * point is below that scale's lowest point (`-459.67 °F` to whole degrees).
 *
 * @stability unstable
 * @category converting
 * @since 0.1.0
 */
export const convertRounded: {
  <E extends Exponents>(
    scale: Scale<E>,
    rounding: Quantity.Rounding
  ): <D extends Exponents>(
    self: Point<D> & Dimension.SameAs<E, D>
  ) => Quantity.Outcome<Point<D>, "out-of-domain" | "out-of-range">
  <D extends Exponents, E extends Exponents>(
    self: Point<D>,
    scale: Scale<E> & Dimension.SameAs<D, E>,
    rounding: Quantity.Rounding
  ): Quantity.Outcome<Point<D>, "out-of-domain" | "out-of-range">
} = dual(
  3,
  (
    self: Point,
    scale: Scale,
    rounding: Quantity.Rounding
  ): Quantity.Outcome<Point, "out-of-domain" | "out-of-range"> => {
    const offset = unchecked.convertRounded(fromOrigin(self, scale), scale.unit, rounding)
    return Quantity.isDefined(offset) ? pointIn(scale, offset) : offset
  }
)

/**
 * Provides equivalence by the point denoted, whatever its scale.
 *
 * @stability unstable
 * @category instances
 * @since 0.1.0
 */
export const Equivalence = (self: Point, that: Point): boolean =>
  self === that || Quantity.equals(absolute(self), absolute(that))

/**
 * Orders points by dimension, then by the point denoted.
 *
 * @stability unstable
 * @category instances
 * @since 0.1.0
 */
export const Order: order.Order<Point> = order.make((self, that) => Quantity.Order(absolute(self), absolute(that)))

/**
 * Checks whether a point is below another of its dimension, on any scales.
 *
 * @stability unstable
 * @category predicates
 * @since 0.1.0
 */
export const isLessThan: {
  <E extends Exponents>(that: Point<E>): <D extends Exponents>(self: Point<D> & Dimension.SameAs<E, D>) => boolean
  <D extends Exponents, E extends Exponents>(self: Point<D>, that: Point<E> & Dimension.SameAs<D, E>): boolean
} = dual(2, (self: Point, that: Point): boolean => Order(self, that) < 0)

/**
 * Checks whether a point is above another of its dimension, on any scales.
 *
 * @stability unstable
 * @category predicates
 * @since 0.1.0
 */
export const isGreaterThan: {
  <E extends Exponents>(that: Point<E>): <D extends Exponents>(self: Point<D> & Dimension.SameAs<E, D>) => boolean
  <D extends Exponents, E extends Exponents>(self: Point<D>, that: Point<E> & Dimension.SameAs<D, E>): boolean
} = dual(2, (self: Point, that: Point): boolean => Order(self, that) > 0)

/**
 * Checks whether a point is below or at another of its dimension, on any scales.
 *
 * @stability unstable
 * @category predicates
 * @since 0.3.4
 */
export const isLessThanOrEqualTo: {
  <E extends Exponents>(that: Point<E>): <D extends Exponents>(self: Point<D> & Dimension.SameAs<E, D>) => boolean
  <D extends Exponents, E extends Exponents>(self: Point<D>, that: Point<E> & Dimension.SameAs<D, E>): boolean
} = /* @__PURE__ */ order.isLessThanOrEqualTo(Order) as any

/**
 * Checks whether a point is above or at another of its dimension, on any scales.
 *
 * @stability unstable
 * @category predicates
 * @since 0.3.4
 */
export const isGreaterThanOrEqualTo: {
  <E extends Exponents>(that: Point<E>): <D extends Exponents>(self: Point<D> & Dimension.SameAs<E, D>) => boolean
  <D extends Exponents, E extends Exponents>(self: Point<D>, that: Point<E> & Dimension.SameAs<D, E>): boolean
} = /* @__PURE__ */ order.isGreaterThanOrEqualTo(Order) as any

/**
 * Returns the lower of two points of one dimension, on any scales: the first when they are at the same
 * place (`20 °C` and `68 °F`).
 *
 * @stability unstable
 * @category math
 * @since 0.3.4
 */
export const min: {
  <E extends Exponents>(that: Point<E>): <D extends Exponents>(self: Point<D> & Dimension.SameAs<E, D>) => Point<D>
  <D extends Exponents, E extends Exponents>(self: Point<D>, that: Point<E> & Dimension.SameAs<D, E>): Point<D>
} = /* @__PURE__ */ order.min(Order) as any

/**
 * Returns the higher of two points of one dimension, on any scales: the first when they are at the same
 * place (`20 °C` and `68 °F`).
 *
 * @stability unstable
 * @category math
 * @since 0.3.4
 */
export const max: {
  <E extends Exponents>(that: Point<E>): <D extends Exponents>(self: Point<D> & Dimension.SameAs<E, D>) => Point<D>
  <D extends Exponents, E extends Exponents>(self: Point<D>, that: Point<E> & Dimension.SameAs<D, E>): Point<D>
} = /* @__PURE__ */ order.max(Order) as any

/**
 * Checks whether a point lies between two points of its dimension, the bounds included, on any scales.
 *
 * **Example** (A comfortable room)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal } from "effect"
 * import { QuantityPoint, QuantitySI } from "@lescommitters/effect-quantity"
 *
 * const at = (amount: string, scale: QuantityPoint.Scale<{ readonly K: 1 }>) =>
 *   QuantityPoint.makeUnsafe(BigDecimal.fromStringUnsafe(amount), scale)
 * const comfortable = { minimum: at("19", QuantitySI.celsius), maximum: at("72", QuantitySI.fahrenheit) }
 *
 * QuantityPoint.between(at("68", QuantitySI.fahrenheit), comfortable) // => true
 * QuantityPoint.between(at("23", QuantitySI.celsius), comfortable) // => false
 * ```
 *
 * @stability unstable
 * @category predicates
 * @since 0.4.0
 */
export const between: {
  <E extends Exponents>(
    options: { readonly minimum: Point<E>; readonly maximum: Point<E> }
  ): <D extends Exponents>(self: Point<D> & Dimension.SameAs<E, D>) => boolean
  <D extends Exponents, E extends Exponents>(
    self: Point<D>,
    options: { readonly minimum: Point<E>; readonly maximum: Point<E> } & Dimension.SameAs<D, E>
  ): boolean
} = /* @__PURE__ */ order.isBetween(Order) as any

const clampTo = /* @__PURE__ */ order.clamp(Order)
const above = /* @__PURE__ */ order.isGreaterThan(Order)

/**
 * Returns the point of a range nearest to a point: the point itself when it is in the range, else the bound it
 * passed. `"out-of-domain"` when the range is empty, its minimum above its maximum.
 *
 * @stability unstable
 * @category math
 * @since 0.4.0
 */
export const clamp: {
  <E extends Exponents>(
    options: { readonly minimum: Point<E>; readonly maximum: Point<E> }
  ): <D extends Exponents>(self: Point<D> & Dimension.SameAs<E, D>) => Quantity.Outcome<Point<D>, "out-of-domain">
  <D extends Exponents, E extends Exponents>(
    self: Point<D>,
    options: { readonly minimum: Point<E>; readonly maximum: Point<E> } & Dimension.SameAs<D, E>
  ): Quantity.Outcome<Point<D>, "out-of-domain">
} = dual(
  2,
  (
    self: Point,
    options: { readonly minimum: Point; readonly maximum: Point }
  ): Quantity.Outcome<Point, "out-of-domain"> =>
    above(options.minimum, options.maximum) ? "out-of-domain" : clampTo(self, options)
)

/**
 * Checks whether two points of one dimension are at the same place, on any scales (`20 °C` and `68 °F`).
 *
 * @stability unstable
 * @category predicates
 * @since 0.3.4
 */
export const equals: {
  <E extends Exponents>(that: Point<E>): <D extends Exponents>(self: Point<D> & Dimension.SameAs<E, D>) => boolean
  <D extends Exponents, E extends Exponents>(self: Point<D>, that: Point<E> & Dimension.SameAs<D, E>): boolean
} = /* @__PURE__ */ dual(2, Equivalence) as any

/**
 * Formats a point as the canonical text of its coordinate on its scale, or on
 * another scale of its dimension, then that scale's symbol (`20 °C`): the
 * coordinate exact, in plain digits, or `p/q` in lowest terms when it has no
 * finite decimal (`0 °C` moved by `1` degree Fahrenheit is `5/9 °C`; `100 °F`
 * on Celsius is `340/9 °C`), so nothing is rounded.
 *
 * @stability unstable
 * @category converting
 * @since 0.1.0
 */
export const format = (self: Point, scale?: Scale | undefined): string =>
  scale === undefined || scale === self.scale
    ? `${canonicalAmount(self.offset, self.scale.unit)} ${self.scale.symbol}`
    : `${canonicalAmount(fromOrigin(self, scale), scale.unit)} ${scale.symbol}`

// A coordinate as `format` writes it: plain digits, or a fraction of integers
const coordinate = /^(-?\d+(?:\.\d+)?)(?:\/(\d+))?$/

/**
 * Reads a point written on one of the given scales (`20 °C`, `340/9 °C`): its
 * coordinate in plain digits or as a fraction of integers, one space, then the
 * scale's symbol. It reads back every text {@link format} writes, to the same
 * point; a text naming no scale given, written otherwise, or below the
 * scale's lowest point is a `QuantityError`.
 *
 * **Example** (Reading a temperature back)
 *
 * ```ts import.meta.vitest
 * import { Result } from "effect"
 * import { QuantityPoint, QuantitySI } from "@lescommitters/effect-quantity"
 *
 * const scales = [QuantitySI.celsius, QuantitySI.fahrenheit]
 * const point = Result.getOrThrow(QuantityPoint.parse("212 °F", scales))
 * QuantityPoint.format(point, QuantitySI.celsius) // => "100 °C"
 * ```
 *
 * @stability unstable
 * @category converting
 * @since 0.1.0
 */
export const parse = (text: string, scales: Iterable<Scale>): Result.Result<Point, Quantity.QuantityError> => {
  const fail = (message: string) => Result.fail(new Quantity.QuantityError({ message, input: text }))
  const space = text.indexOf(" ")
  const symbol = text.slice(space + 1)
  let scale: Scale | undefined
  for (const s of scales) {
    if (s.symbol === symbol) scale = s
  }
  if (space < 0 || scale === undefined) return fail(`no scale written ${JSON.stringify(symbol)}`)
  const match = coordinate.exec(text.slice(0, space))
  if (match === null) return fail(`a coordinate is plain digits or p/q: ${JSON.stringify(text.slice(0, space))}`)
  const numerator = BigDecimal.fromStringUnsafe(match[1])
  let unit = scale.unit
  if (match[2] !== undefined) {
    const denominator = QuantityUnit.define(Quantity.make(BigDecimal.fromStringUnsafe(match[2]), QuantityUnit.one))
    if (!Quantity.isDefined(denominator)) return fail("a fraction's denominator is not zero")
    unit = QuantityUnit.divide(unit, denominator)
  }
  const point = pointIn(scale, Quantity.make(numerator, unit))
  return Quantity.isDefined(point) ? Result.succeed(point) : fail(`below the lowest point of ${scale.symbol}`)
}
