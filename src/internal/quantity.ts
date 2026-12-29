import * as Quantity from "../Quantity.ts"
import type * as QuantityUnit from "../QuantityUnit.ts"
import { convertAndSubtract$ } from "./quantity/quantity.ts"

// Quantity operations for generic code that has checked the dimensions already (a schema's declaration, a
// point's scale): the same functions, typed without the compile-time dimension check

type Q = Quantity.Quantity

/** @internal */
export const sum = Quantity.sum as unknown as (self: Q, that: Q) => Q

/** @internal */
export const subtract = Quantity.subtract as unknown as (self: Q, that: Q) => Q

/** @internal */
export const convert = Quantity.convert as unknown as (
  self: Q,
  unit: QuantityUnit.Unit
) => Quantity.Outcome<Q, "non-terminating">

/** @internal */
export const convertRounded = Quantity.convertRounded as unknown as (
  self: Q,
  unit: QuantityUnit.Unit,
  rounding: Quantity.Rounding
) => Quantity.Outcome<Q, "out-of-range">

/** @internal */
export const convertAndSubtract = convertAndSubtract$ as unknown as (
  self: Q,
  unit: QuantityUnit.Unit,
  origin: Q
) => Quantity.Outcome<Q, "non-terminating">

/** @internal */
export const isMultipleOf = Quantity.isMultipleOf as unknown as (self: Q, step: Q) => boolean
