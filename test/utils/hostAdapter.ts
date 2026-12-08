// The host's view of the library's values: printing, serialising and inspecting them, untyped misuse, the throwing
// twins, and reading and writing at volume (past every cache, dimensions whose hashes collide)
import { Dimension, Quantity, QuantitySchema } from "@lescommitters/effect-quantity"
import { BigDecimal, Equal, Hash, Result, Schema } from "effect"
import { inspect } from "node:util"
import { check, runnerChecking } from "./checks.ts"

/**
 * A value as the host shows it: printed, serialised and inspected as its text; its unit and dimension too, each equal
 * only to its own kind; piped through a function, that function's result
 */
export const hostValue = (q: Quantity.Quantity): void => {
  if (!runnerChecking) return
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
export const volume = (plain: Quantity.Codec): void => {
  // texts past what a cache keeps for their length (256 characters) read as the short ones do, every time: a unit of
  // 130 factors of m, a dimension of 40 base names
  const long = `1 ${Array.from({ length: 130 }, () => "m").join("·")}`
  const names = Array.from({ length: 40 }, (_, i) => `n${String.fromCharCode(97 + (i % 26))}${"x".repeat(i)}`).sort()
  const dimensionText = names.join("·")
  for (let again = 0; again < 2; again++) {
    const q = Quantity.decode(long, plain as any)
    check(
      Result.isSuccess(q) && Dimension.format((q.success as any).unit.dimension) === "m^130",
      () => `a unit of ${long.length} characters not read as m^130`
    )
    const d = Dimension.parse(dimensionText)
    check(
      dimensionText.length > 256 && Result.isSuccess(d) && Dimension.format(d.success) === dimensionText,
      () => `a dimension of ${dimensionText.length} characters not read as itself`
    )
  }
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
export const collidingDimensions = (): void => {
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
  if (!runnerChecking) return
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
  if (!runnerChecking) return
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
  if (!runnerChecking) return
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
