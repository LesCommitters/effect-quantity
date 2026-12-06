/**
 * Exact decimal quantities with units and compile-time dimension checks, for Effect.
 *
 * @since 0.1.0
 */

/**
 * Dimensions as exponents of base dimensions, checked at compile time.
 *
 * @since 0.1.0
 */
export * as Dimension from "./Dimension.ts"

/**
 * Exact decimal quantities with units: powers of ten and exact rational factors.
 *
 * @since 0.1.0
 */
export * as Quantity from "./Quantity.ts"

/**
 * Compiles the writers of `Quantity` encoders.
 *
 * @since 0.1.0
 */
export * as QuantityCompiler from "./QuantityCompiler.ts"

/**
 * Points on affine scales, such as temperatures.
 *
 * @since 0.1.0
 */
export * as QuantityPoint from "./QuantityPoint.ts"

/**
 * The SI vocabulary, temperature scales, and `Duration` conversions.
 *
 * @since 0.1.0
 */
export * as QuantitySI from "./QuantitySI.ts"

/**
 * Schemas for dimensions and quantities, and checks on quantities.
 *
 * @since 0.1.0
 */
export * as QuantitySchema from "./QuantitySchema.ts"
