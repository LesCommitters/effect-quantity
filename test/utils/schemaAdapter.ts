// The Schema adapter held to the specification: every case the runner evaluates goes through QuantitySchema too, and
// must give what the library gives directly. Reading and writing through `QuantityFromString` are the codec's; a
// quantity's JSON form returns it, unit and all; an amount in a fixed unit returns it where it is exact; the checks on
// quantities are the comparisons; `DimensionFromString` reads what `Dimension.parse` reads; generated values keep
// what their annotations promise.
import type { QuantityCodec } from "@lescommitters/effect-quantity"
import { Dimension, Quantity, QuantitySchema, QuantityUnit } from "@lescommitters/effect-quantity"
import { BigDecimal, Result, Schema } from "effect"
import { check, same } from "./checks.ts"

const fromString = new WeakMap<object, Schema.Codec<Quantity.Quantity, string>>()

const schemaOf = (codec: QuantityCodec.Codec) => {
  let s = fromString.get(codec)
  if (s === undefined) fromString.set(codec, s = QuantitySchema.QuantityFromString(codec) as any)
  return s!
}

const json = Schema.toCodecJson(QuantitySchema.Quantity)

const metreAmount = QuantitySchema.QuantityFromAmount(QuantityUnit.make(Dimension.make("m")))

/**
 * A text read by a codec, through its schema: the same quantity, or a failure where the codec fails. As a decimal
 * amount, in the JSON form or in a fixed unit, it is read exactly when it is one (`BigDecimal.fromString`, with a digit)
 */
export const schemaRead = (
  codec: QuantityCodec.Codec,
  text: string,
  direct: Result.Result<Quantity.Quantity, Quantity.QuantityError>
): void => {
  const decimal = /\d/.test(text) && BigDecimal.fromString(text)._tag === "Some"
  const parts = Schema.decodeUnknownResult(json)({ amount: text, dimension: "m", scale: 0 })
  check(Result.isSuccess(parts) === decimal, () => `JSON form with the amount ${JSON.stringify(text)}`)
  const amount = Schema.decodeUnknownResult(metreAmount)(text)
  check(Result.isSuccess(amount) === decimal, () => `amount ${JSON.stringify(text)} in metres`)
  const r = Schema.decodeUnknownResult(schemaOf(codec))(text)
  check(
    Result.isSuccess(direct)
      ? Result.isSuccess(r) && same(r.success, direct.success)
      : Result.isFailure(r),
    () => `read ${JSON.stringify(text)}: the schema ${Result.isSuccess(r) ? "reads" : "refuses"} it`
  )
}

/** A quantity written by a codec, through its schema: the same text, or a failure where the codec fails */
export const schemaWrite = (
  codec: QuantityCodec.Codec,
  q: Quantity.Quantity,
  direct: Result.Result<string, Quantity.QuantityError>
): void => {
  const r = Schema.encodeUnknownResult(schemaOf(codec))(q)
  check(
    Result.isSuccess(direct) ? Result.isSuccess(r) && r.success === direct.success : Result.isFailure(r),
    () => `write ${Quantity.format(q)}: the schema gives ${Result.isSuccess(r) ? r.success : "a failure"}`
  )
}

const amounts = new Map<QuantityUnit.Unit, Schema.Codec<Quantity.Quantity, string>>()

const amountIn = (unit: QuantityUnit.Unit) => {
  let s = amounts.get(unit)
  if (s === undefined) {
    s = QuantitySchema.QuantityFromAmount(unit as any) as any
    if (amounts.size < 4096) amounts.set(unit, s!)
  }
  return s!
}

/**
 * A value the library gives, through the schemas: its JSON form read back is it, unit included (within the form's
 * bounds); its amount in its own unit read back is it; in the base unit, it is where that amount is exact
 */
export const schemaValue = (q: Quantity.Quantity): void => {
  const encoded = Schema.encodeUnknownResult(json)(q)
  if (Result.isSuccess(encoded)) {
    const back = Schema.decodeUnknownResult(json)(encoded.success)
    check(Result.isSuccess(back) && same(back.success, q), () => `JSON form of ${Quantity.format(q)} not read back`)
  } else {
    // Refused only past the form's bounds: a thousand digits, or a scale past a thousand
    const a = BigDecimal.normalize(q.amount)
    check(
      Math.abs(a.scale) > 1000 || a.value.toString().replace("-", "").length > 1000 ||
        Math.abs(q.unit.exponent) > 1000 ||
        q.unit.numerator.toString().length > 1000 || q.unit.denominator.toString().length > 1000 ||
        // a fraction is written whole: its power of ten multiplied in
        (q.unit.denominator !== 1n && Math.abs(q.unit.exponent) > 900),
      () => `JSON form of ${Quantity.format(q)} refused`
    )
  }
  // QuantityOf: a quantity is one of its own dimension, and of no other (a dimension's next base added)
  const own = Schema.decodeUnknownResult(QuantitySchema.QuantityOf(q.unit.dimension))(q)
  check(Result.isSuccess(own) && same(own.success, q), () => `${Quantity.format(q)} not a QuantityOf its dimension`)
  const other = Dimension.multiply(q.unit.dimension, Dimension.make("other"))
  check(
    Result.isFailure(Schema.decodeUnknownResult(QuantitySchema.QuantityOf(other))(q)),
    () => `${Quantity.format(q)} a QuantityOf ${Dimension.format(other)}`
  )
  for (const unit of [q.unit, QuantityUnit.make(q.unit.dimension)]) {
    const s = amountIn(unit)
    const text = Schema.encodeUnknownResult(s)(q)
    const exact = Quantity.convert(q as any, unit as any)
    if (Result.isSuccess(text)) {
      const back = Schema.decodeUnknownResult(s)(text.success)
      check(
        Result.isSuccess(back) && Quantity.equals(back.success as any, q as any),
        () => `amount of ${Quantity.format(q)} in ${QuantityUnit.format(unit)}: ${text.success} not read back`
      )
    } else {
      // Refused only where the amount has no finite decimal in the unit, or its text would not be read back
      check(
        !Quantity.isDefined(exact) || Schema.decodeUnknownResult(s)(BigDecimal.format(exact.amount))._tag === "Failure",
        () => `amount of ${Quantity.format(q)} in ${QuantityUnit.format(unit)} refused`
      )
    }
  }
}

/** Two quantities compared: each check on quantities agrees with the sign; of two dimensions, every check fails */
export const schemaCompare = (a: Quantity.Quantity, b: Quantity.Quantity, sign: number | undefined): void => {
  const holds = (filter: any) => Schema.is(QuantitySchema.Quantity.check(filter))(a)
  const one = Dimension.equals(a.unit.dimension, b.unit.dimension)
  const expect = (want: boolean) => one && want
  const pairs: Array<readonly [string, any, boolean]> = [
    ["greater than", QuantitySchema.isGreaterThanQuantity(b), expect(sign === 1)],
    ["at least", QuantitySchema.isGreaterThanOrEqualToQuantity(b), expect(sign !== -1)],
    ["less than", QuantitySchema.isLessThanQuantity(b), expect(sign === -1)],
    ["at most", QuantitySchema.isLessThanOrEqualToQuantity(b), expect(sign !== 1)],
    ["between it and itself", QuantitySchema.isBetweenQuantity({ minimum: b, maximum: b }), expect(sign === 0)],
    [
      "strictly between it and itself",
      QuantitySchema.isBetweenQuantity({ minimum: b, maximum: b, exclusiveMinimum: true, exclusiveMaximum: true }),
      false
    ]
  ]
  for (const [name, filter, want] of pairs) {
    check(holds(filter) === want, () => `${Quantity.format(a)} ${name} ${Quantity.format(b)}: ${!want}`)
  }
  check(
    Schema.is(QuantitySchema.Quantity.check(QuantitySchema.isPositiveQuantity()))(a) === Quantity.isPositive(a),
    () => `${Quantity.format(a)} positive`
  )
  check(
    Schema.is(QuantitySchema.Quantity.check(QuantitySchema.isNonNegativeQuantity()))(a) === !Quantity.isNegative(a),
    () => `${Quantity.format(a)} non-negative`
  )
  // Bounds of another dimension than the input's: every check fails, the dimensionless one included
  for (
    const other of [
      Quantity.multiply(b as any, a as any),
      Quantity.make(BigDecimal.fromStringUnsafe("1"), QuantityUnit.one)
    ]
  ) {
    if (Dimension.equals(other.unit.dimension, a.unit.dimension)) continue
    check(
      !Schema.is(QuantitySchema.Quantity.check(QuantitySchema.isGreaterThanOrEqualToQuantity(other as any)))(a),
      () => `${Quantity.format(a)} compared with ${Quantity.format(other as any)}, of another dimension`
    )
    let thrown = false
    try {
      QuantitySchema.isBetweenQuantity({ minimum: a, maximum: other as any })
    } catch (e) {
      thrown = Quantity.isQuantityError(e)
    }
    check(thrown, () => `bounds ${Quantity.format(a)} and ${Quantity.format(other as any)} of two dimensions accepted`)
  }
  if (!one) {
    let thrown = false
    try {
      QuantitySchema.isBetweenQuantity({ minimum: a, maximum: b })
    } catch (e) {
      thrown = Quantity.isQuantityError(e)
    }
    check(thrown, () => `bounds ${Quantity.format(a)} and ${Quantity.format(b)} of two dimensions accepted`)
  }
}

const dimensionJson = Schema.toCodecJson(QuantitySchema.Dimension)

/** A dimension's text through `DimensionFromString`: what `Dimension.parse` reads; its JSON form returns it */
export const schemaDimension = (text: string): void => {
  const direct = Dimension.parse(text)
  const r = Schema.decodeUnknownResult(QuantitySchema.DimensionFromString)(text)
  check(
    Result.isSuccess(direct)
      ? Result.isSuccess(r) && Dimension.equals(r.success, direct.success)
      : Result.isFailure(r),
    () => `dimension ${JSON.stringify(text)}: the schema ${Result.isSuccess(r) ? "reads" : "refuses"} it`
  )
  if (Result.isSuccess(direct)) {
    const encoded = Schema.encodeUnknownResult(QuantitySchema.DimensionFromString)(direct.success)
    check(
      Result.isSuccess(encoded) && encoded.success === Dimension.format(direct.success),
      () => `dimension ${JSON.stringify(text)} written otherwise`
    )
    const back = Schema.encodeUnknownResult(dimensionJson)(direct.success)
    check(
      Result.isSuccess(back) &&
        Result.isSuccess(Schema.decodeUnknownResult(dimensionJson)(back.success)) &&
        Dimension.equals(
          Result.getOrThrow(Schema.decodeUnknownResult(dimensionJson)(back.success)) as any,
          direct.success
        ),
      () => `dimension ${JSON.stringify(text)}: JSON form not read back`
    )
  }
}
