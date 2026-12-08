// The Schema adapter held to the specification: every case the runner evaluates goes through QuantitySchema too, and
// must give what the library gives directly. Reading and writing through `QuantityFromString` are the codec's; a
// quantity's JSON form returns it, unit and all; an amount in a fixed unit returns it where it is exact; the checks on
// quantities are the comparisons; `DimensionFromString` reads what `Dimension.parse` reads; generated values keep
// what their annotations promise.
import { Dimension, Quantity, QuantitySchema, QuantitySI } from "@lescommitters/effect-quantity"
import { Arbitrary, BigDecimal, Duration, Effect, Equal, Hash, Result, Schema, SchemaRepresentation } from "effect"
import { inspect } from "node:util"

export const schemaChecks = { support: 0, violations: [] as Array<string> }

const fail = (what: string) => {
  schemaChecks.violations.push(what)
}
const check = (ok: boolean, what: () => string) => {
  schemaChecks.support++
  if (!ok) fail(what())
}

// One quantity and another: the same value in the same unit
const same = (x: Quantity.Quantity, y: Quantity.Quantity): boolean =>
  Quantity.equals(x as any, y as any) && Quantity.UnitEquivalence(x.unit, y.unit)

const fromString = new WeakMap<object, Schema.Codec<Quantity.Quantity, string>>()
const schemaOf = (codec: Quantity.Codec) => {
  let s = fromString.get(codec)
  if (s === undefined) fromString.set(codec, s = QuantitySchema.QuantityFromString(codec) as any)
  return s!
}

const json = Schema.toCodecJson(QuantitySchema.Quantity)
const metreAmount = QuantitySchema.QuantityFromAmount(Quantity.makeUnit(Dimension.make("m")))

/**
 * A text read by a codec, through its schema: the same quantity, or a failure where the codec fails. As a decimal
 * amount, in the JSON form or in a fixed unit, it is read exactly when it is one (`BigDecimal.fromString`, with a digit)
 */
export const schemaRead = (
  codec: Quantity.Codec,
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
  codec: Quantity.Codec,
  q: Quantity.Quantity,
  direct: Result.Result<string, Quantity.QuantityError>
): void => {
  const r = Schema.encodeUnknownResult(schemaOf(codec))(q)
  check(
    Result.isSuccess(direct) ? Result.isSuccess(r) && r.success === direct.success : Result.isFailure(r),
    () => `write ${Quantity.format(q)}: the schema gives ${Result.isSuccess(r) ? r.success : "a failure"}`
  )
}

const amounts = new Map<Quantity.Unit, Schema.Codec<Quantity.Quantity, string>>()
const amountIn = (unit: Quantity.Unit) => {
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
      Math.abs(a.scale) > 1000 || a.value.toString().replace("-", "").length > 1000 || Math.abs(q.unit.scale) > 1000 ||
        q.unit.numerator.toString().length > 1000 || q.unit.denominator.toString().length > 1000 ||
        // a fraction is written whole: its power of ten multiplied in
        (q.unit.denominator !== 1n && Math.abs(q.unit.scale) > 900),
      () => `JSON form of ${Quantity.format(q)} refused`
    )
  }
  for (const unit of [q.unit, Quantity.makeUnit(q.unit.dimension)]) {
    const s = amountIn(unit)
    const text = Schema.encodeUnknownResult(s)(q)
    const exact = Quantity.convert(q as any, unit as any)
    if (Result.isSuccess(text)) {
      const back = Schema.decodeUnknownResult(s)(text.success)
      check(
        Result.isSuccess(back) && Quantity.equals(back.success as any, q as any),
        () => `amount of ${Quantity.format(q)} in ${Quantity.formatUnit(unit)}: ${text.success} not read back`
      )
    } else {
      // Refused only where the amount has no finite decimal in the unit, or its text would not be read back
      check(
        !Quantity.isDefined(exact) || Schema.decodeUnknownResult(s)(BigDecimal.format(exact.amount))._tag === "Failure",
        () => `amount of ${Quantity.format(q)} in ${Quantity.formatUnit(unit)} refused`
      )
    }
  }
}

/**
 * A value as the host shows it: printed, serialised and inspected as its text; its unit and dimension too, each equal
 * only to its own kind; piped through a function, that function's result
 */
export const hostValue = (q: Quantity.Quantity): void => {
  // Long values print as the short ones do: their texts, a thousand digits and more, are not written again here
  const a = BigDecimal.normalize(q.amount)
  if (Math.abs(a.scale - q.unit.scale) > 1000 || a.value.toString(16).length > 800) return
  let text: string
  try {
    text = Quantity.format(q)
  } catch {
    // past what can be written (an exponent past a million): it has no text to print
    return
  }
  const unit = Quantity.formatUnit(q.unit)
  const json = { _id: "Quantity", amount: BigDecimal.format(q.amount), unit }
  check(
    String(q) === `Quantity(${text})` && JSON.stringify(q) === JSON.stringify(json) && inspect(q) === inspect(json),
    () => `${text} prints otherwise`
  )
  const u = q.unit
  const d = u.dimension
  check(
    String(u) === `Unit(${unit})` && JSON.stringify(u) === JSON.stringify({ _id: "Unit", value: unit }) &&
      String(d) === `Dimension(${Dimension.format(d)})` &&
      JSON.stringify(d) === JSON.stringify({ _id: "Dimension", value: Dimension.format(d) }),
    () => `${text}: its unit or dimension prints otherwise`
  )
  check(
    Equal.equals(u, Quantity.makeUnit(d, u.scale)) === (u.numerator === 1n && u.denominator === 1n) &&
      !Equal.equals(u, d) && !Equal.equals(d, u) && Equal.equals(d, Dimension.parseUnsafe(Dimension.format(d))),
    () => `${text}: its unit or dimension equal to another kind of value`
  )
  check(q.pipe((x) => x) === q && d.pipe((x) => x) === d, () => `${text}: piped otherwise`)
  // equal only to its own kind, called as the host calls it (Equal.equals compares hashes first); ordered as itself
  check(
    !(d as any)[Equal.symbol](u) && !(u as any)[Equal.symbol](d) && !(q as any)[Equal.symbol](u) &&
      (d as any)[Equal.symbol](Dimension.parseUnsafe(Dimension.format(d))) &&
      Dimension.Order(d, Dimension.parseUnsafe(Dimension.format(d))) === 0,
    () => `${text}: equal to another kind, or not ordered as itself`
  )
  // a schema's formatter writes its value's text
  check(
    quantityFormatter(q) === text && dimensionFormatter(d) === Dimension.format(d),
    () => `${text}: formatted otherwise by its schema`
  )
}
const quantityFormatter = Schema.toFormatter(QuantitySchema.Quantity)
const dimensionFormatter = Schema.toFormatter(QuantitySchema.Dimension)

/**
 * Reading and writing do not depend on how much was read before: past what any cache keeps (a thousand texts and
 * more), each of 1200 distinct units reads as its dimension, each dimension's text as itself, and each value written
 * in the most compact unit reads back as itself
 */
const volume = (plain: Quantity.Codec): void => {
  const compact = Result.getOrThrow(Quantity.makeCodec(plain as any, { unit: "compact" } as any)) as any
  const compactRounded = Result.getOrThrow(
    Quantity.makeCodec(plain as any, { unit: "compact", precision: { scale: 2, mode: "half-even" } } as any)
  ) as any
  for (let m = 1; m <= 40; m++) {
    for (let s = -15; s <= 15; s++) {
      if (s === 0) continue
      const power = (name: string, n: number) => n === 1 ? name : `${name}^${n}`
      const text = `${power("m", m)}·${power("s", s)}`
      const d = Dimension.parse(text)
      check(Result.isSuccess(d) && Dimension.format(d.success) === text, () => `${text} not read as itself`)
      const q = Quantity.decode(`${m % 2 === 0 ? "0.5" : "1"} ${text}`, plain as any)
      check(
        Result.isSuccess(q) && Result.isSuccess(d) && Dimension.equals((q.success as any).unit.dimension, d.success),
        () => `${text} not read`
      )
      if (!Result.isSuccess(q)) continue
      for (const codec of [compact, compactRounded]) {
        const w = Quantity.encode(q.success as any, codec)
        const back = Result.isSuccess(w) ? Quantity.decode(w.success, plain as any) : undefined
        check(
          back !== undefined && Result.isSuccess(back) && Quantity.equals(back.success as any, q.success as any),
          () => `1 ${text} not written compactly`
        )
      }
    }
  }
}

/**
 * Dimensions whose hashes collide stay distinct, each read as itself every time: `qdgldg` and `a·qcge^2` hash alike
 * (found by search; the check fails first if the hash changes and they no longer collide)
 */
const collidingDimensions = (): void => {
  const [x, y] = ["qdgldg", "a·qcge^2"].map((t) => Dimension.parseUnsafe(t))
  check(Hash.hash(x) === Hash.hash(y), () => "qdgldg and a·qcge^2 no longer collide: search for another pair")
  check(
    !Dimension.equals(x, y) && !Equal.equals(x, y) && Dimension.format(x) === "qdgldg" &&
      Dimension.format(y) === "a·qcge^2" && Dimension.parseUnsafe("a·qcge^2") === y &&
      Dimension.parseUnsafe("qdgldg") === x,
    () => "two dimensions whose hashes collide taken for one another"
  )
}

/**
 * Untyped callers: a plain object passed as a vocabulary is refused with a QuantityError; a host's own error in a
 * definition (a getter that throws) is the host's, and propagates as it is
 */
export const hostMisuse = (q: Quantity.Quantity): void => {
  let refused = false
  try {
    Quantity.encode(q as any, {} as any)
  } catch (e) {
    refused = Quantity.isQuantityError(e)
  }
  check(refused, () => "a plain object written with as a vocabulary")
  const host = new Error("the host's own")
  let propagated: unknown
  try {
    Quantity.makeVocabulary(Object.defineProperty({}, "m", {
      enumerable: true,
      get() {
        throw host
      }
    }) as any)
  } catch (e) {
    propagated = e
  }
  check(propagated === host, () => `a host's error in a definition: ${String(propagated)}`)
}

/**
 * A vocabulary as the host shows it: its names, printed in the order they are serialised; each name a symbol it reads
 * as the unit serialised with it, and every unit it reads named (a symbol read in two spellings is named once)
 */
export const hostVocabulary = (v: Quantity.Vocabulary<any>): void => {
  const reads = v.units as Record<string, Quantity.Unit>
  const shown = (JSON.parse(JSON.stringify(v)) as { units: Record<string, string> }).units
  const named = Object.keys(shown)
  check(String(v) === `Vocabulary(${named.join(", ")})`, () => `${String(v)} prints otherwise`)
  check(
    named.every((name) => reads[name] !== undefined && Quantity.formatUnit(reads[name]) === shown[name]) &&
      Object.values(reads).every((u) => named.some((name) => Quantity.UnitEquivalence(reads[name], u))),
    () => `${String(v)} serialises otherwise`
  )
}

/** The throwing twins: each throws exactly where its Result form fails, and otherwise gives the same value */
export const unsafeTwin = <A>(
  direct: Result.Result<A, unknown>,
  unsafe: () => A,
  same: (x: A, y: A) => boolean,
  what: string
) => {
  let got: A | undefined
  let thrown = false
  try {
    got = unsafe()
  } catch (e) {
    thrown = Quantity.isQuantityError(e)
  }
  check(
    Result.isSuccess(direct) ? got !== undefined && same(got, direct.success) : thrown,
    () => `${what}: the throwing form differs`
  )
}

const second = Dimension.make("s")
const nanosecond = Quantity.makeUnit(second, -9)
const maxNanos = 2n ** 63n - 1n

/**
 * A time the library gives, as a `Duration`: one exactly when it is a whole number of nanoseconds that 64 bits hold,
 * out of range otherwise; the duration, read back, is the time
 */
export const durationValue = (q: Quantity.Quantity): void => {
  if (!Dimension.equals(q.unit.dimension, second)) return
  const inNanos = Quantity.convert(q as any, nanosecond as any)
  let whole: bigint | undefined
  if (Quantity.isDefined(inNanos)) {
    const a = BigDecimal.normalize((inNanos as Quantity.Quantity).amount)
    // past 10^30 nanoseconds there is no need to write the integer out: far past 64 bits
    if (a.scale <= 0 && -a.scale <= 30) whole = a.value * 10n ** BigInt(-a.scale)
  }
  const fits = whole !== undefined && whole <= maxNanos && whole >= -maxNanos
  const d = QuantitySI.toDuration(q as any)
  check(
    Quantity.isDefined(d) === fits,
    () => `${Quantity.format(q)} as a duration: ${Quantity.isDefined(d) ? "held" : d}`
  )
  if (Quantity.isDefined(d)) {
    const back = QuantitySI.fromDuration(d as Duration.Duration)
    check(
      Quantity.isDefined(back) && Quantity.equals(back as any, q as any),
      () => `${Quantity.format(q)} as a duration not read back`
    )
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
      Quantity.make(BigDecimal.fromStringUnsafe("1"), Quantity.one)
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

const sample = <A>(schema: Schema.Top, count: number): ReadonlyArray<A> =>
  Effect.runSync(Arbitrary.sampleEffect(Arbitrary.schema(schema as any), { count, seed: 7 })) as any

/**
 * Generated values keep their promises: a codec's quantities are written by it and read back; quantities and
 * amounts within bounds are within them; dimensions are written and read back; the schemas revive from their
 * representations
 */
export const schemaArbitraries = (codecs: ReadonlyMap<string, Quantity.Codec>, plain: Quantity.Codec): void => {
  hostMisuse(Quantity.decodeUnsafe("1 m", plain as any) as any)
  collidingDimensions()
  volume(plain)
  for (const [name, codec] of codecs) {
    let drawn: ReadonlyArray<Quantity.Quantity> = []
    try {
      drawn = sample<Quantity.Quantity>(QuantitySchema.QuantityFromString(codec), 20)
    } catch (e) {
      fail(`${name}: no quantities generated (${(e as any)._tag ?? e})`)
    }
    for (const q of drawn) {
      const w = Quantity.encode(q as any, codec as any)
      const back = Result.isSuccess(w) ? Quantity.decode(w.success, codec as any) : undefined
      check(back !== undefined && Result.isSuccess(back), () => `${name}: generated ${Quantity.format(q)} not written`)
    }
  }
  for (const q of sample<Quantity.Quantity>(QuantitySchema.Quantity, 200)) {
    // Factors every amount of which has a finite decimal in the base unit: the plain codec writes them, exactly
    const w = Quantity.encode(q as any, plain as any)
    check(Result.isSuccess(w), () => `generated ${Quantity.format(q)} not written by plain`)
  }
  const metre = Quantity.makeUnit(Dimension.make("m"))
  const bounds = [
    { minimum: Quantity.make(BigDecimal.fromStringUnsafe("1.5"), metre) },
    { maximum: Quantity.make(BigDecimal.fromStringUnsafe("-2"), metre), exclusiveMaximum: true },
    {
      minimum: Quantity.make(BigDecimal.fromStringUnsafe("0.001"), Quantity.makeUnit(Dimension.make("m"), 3)),
      maximum: Quantity.make(BigDecimal.fromStringUnsafe("100"), metre),
      exclusiveMinimum: true
    },
    // A bound with no finite decimal in the generated unit: rounded inwards
    {
      minimum: Quantity.make(
        BigDecimal.fromStringUnsafe("1"),
        Quantity.divideUnit(metre, Quantity.makeUnit(Dimension.dimensionless, 0)) as any
      ),
      maximum: Quantity.make(
        BigDecimal.fromStringUnsafe("1"),
        Quantity.divideUnit(
          Quantity.defineUnit(Quantity.make(BigDecimal.fromStringUnsafe("10"), metre)) as any,
          Quantity.defineUnit(Quantity.make(BigDecimal.fromStringUnsafe("3"), Quantity.one)) as any
        ) as any
      )
    }
  ]
  for (const b of bounds) {
    const filters = [
      ...(b.minimum === undefined
        ? []
        : [
          (b as any).exclusiveMinimum
            ? QuantitySchema.isGreaterThanQuantity(b.minimum)
            : QuantitySchema.isGreaterThanOrEqualToQuantity(b.minimum)
        ]),
      ...(b.maximum === undefined
        ? []
        : [
          (b as any).exclusiveMaximum
            ? QuantitySchema.isLessThanQuantity(b.maximum)
            : QuantitySchema.isLessThanOrEqualToQuantity(b.maximum)
        ])
    ]
    for (
      const schema of [
        QuantitySchema.Quantity.check(...(filters as [any])),
        QuantitySchema.QuantityFromAmount(metre).check(...(filters as [any]))
      ]
    ) {
      for (const q of sample<Quantity.Quantity>(schema, 50)) {
        check(Schema.is(schema as any)(q), () => `generated ${Quantity.format(q)} outside its bounds`)
      }
    }
  }
  for (const q of sample<Quantity.Quantity>(QuantitySchema.QuantityFromAmount(metre), 50)) {
    check(Dimension.equals(q.unit.dimension, metre.dimension), () => `generated ${Quantity.format(q)} not a length`)
  }
  // No duration past every count of nanoseconds is a quantity
  check(QuantitySI.fromDuration(Duration.infinity) === "out-of-range", () => "an infinite duration held")
  for (const d of sample<Dimension.Dimension>(QuantitySchema.Dimension, 100)) {
    const back = Dimension.parse(Dimension.format(d))
    check(Result.isSuccess(back) && Dimension.equals(back.success, d), () => `generated ${Dimension.format(d)}`)
  }
  // The schemas, as representations, revive to themselves, annotations kept
  for (const schema of [QuantitySchema.Quantity, QuantitySchema.Dimension]) {
    for (const s of [schema, schema.annotate({ description: "revived" })]) {
      const document = SchemaRepresentation.toRepresentation(s.ast)
      const revived = SchemaRepresentation.fromRepresentation(document, { revivers: QuantitySchema.revivers }) as any
      check(
        Schema.is(revived)(
          schema === QuantitySchema.Quantity ? Quantity.make(BigDecimal.fromStringUnsafe("1"), metre) : metre.dimension
        ),
        () => "a revived schema refuses its values"
      )
    }
  }
}
