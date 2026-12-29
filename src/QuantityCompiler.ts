/**
 * Compiles the writers of `Quantity` encoders: the same text, written by code
 * specialized to each encoder's options.
 *
 * Encoders are interpreted by default. `compile` generates an encoder's writer
 * at runtime, falling back to the interpreter where dynamic code is refused;
 * `compileModule` generates the source of a module that installs compiled
 * writers with no dynamic code, for environments that refuse it. Code that
 * does not import this module does not carry the compiler.
 *
 * @stability unstable
 * @since 0.1.0
 */
import * as Result from "effect/Result"
import type { Notation } from "./internal/quantity/codec.ts"
import { type CompiledWriter, compilerAccess } from "./internal/quantity/compiler.ts"
import * as Quantity from "./Quantity.ts"
import type * as QuantityCodec from "./QuantityCodec.ts"

// One precision for every dimension, rather than one per dimension
// As Quantity decides it: a record of precisions per dimension has no mode of its own
const isPrecision = (value: unknown): value is QuantityCodec.Precision =>
  typeof value === "object" && value !== null && typeof (value as QuantityCodec.Precision).mode === "string"

// The source of a writer specialized to a notation, or undefined where only the interpreter applies.
// Only validated constants are inlined: separators and modes come from fixed lists, tokens stay at runtime.
const writerSource = (notation: Notation): string | undefined => {
  // One write for every dimension (D79): exact, a fraction where no decimal is finite, or one precision
  const write = notation.write
  if (write === undefined || (write !== "fraction" && !isPrecision(write))) return undefined
  const precision = write === "fraction" ? undefined : write
  // "unnecessary" refuses what it would round: the interpreter writes it
  if (precision !== undefined && precision.mode === "unnecessary") return undefined
  if (notation.unit === "compact" || notation.grouping === "indian") return undefined
  // A ladder of units chosen per value (quantity-spec D73): the interpreter writes it
  if (typeof notation.unit === "object" && Object.values(notation.unit).some((entry) => Array.isArray(entry))) {
    return undefined
  }
  if (notation.position === "before" || notation.negative === "parentheses") return undefined
  // significant digits (their scale is the amount's), or tens and coarser: the interpreter writes them
  if (precision !== undefined && ("significant" in precision || precision.scale < 0)) return undefined
  const literal = JSON.stringify
  const rounding = precision === undefined
    ? `let c = d, f = 0
      if (x > 0) { if (x > 15) return R.fallback(lexicon, self); c = d * R.powersOfTen[x]; if (!Number.isSafeInteger(c)) return R.fallback(lexicon, self) }
      else f = -x
      while (f > 0 && c % 10 === 0) { c /= 10; f-- }`
    : `const k = x + ${precision.scale}
      let c, f = ${precision.scale}
      if (k >= 0) { if (k > 15) return R.fallback(lexicon, self); c = d * R.powersOfTen[k]; if (!Number.isSafeInteger(c)) return R.fallback(lexicon, self) }
      else { if (k < -15) return R.fallback(lexicon, self); c = R.divide(d, R.powersOfTen[-k], ${
      literal(precision.mode)
    }) }
      ${
      precision.minimum !== undefined && precision.minimum < precision.scale
        ? `while (f > ${Math.max(precision.minimum, 0)} && c % 10 === 0) { c /= 10; f-- }`
        : ""
    }`
  const group = notation.group
  const decLit = literal(notation.decimal)
  const grpLit = literal(group)
  const formatOut = group === ""
    ? `const sign = negative ? "-" : ""
    if (f > 0) {
      const fracStr = fraction >= R.powersOfTen[f - 1] ? \`\${fraction}\` : \`\${fraction}\`.padStart(f, "0")
      return \`\${sign}\${whole}\${${decLit}}\${fracStr}\${e.tail}\`
    }
    return \`\${sign}\${whole}\${e.tail}\``
    : `const sign = negative ? "-" : ""
    if (f > 0) {
      const fracStr = fraction >= R.powersOfTen[f - 1] ? fraction : \`\${fraction}\`.padStart(f, "0")
      if (whole < 1000) return \`\${sign}\${whole}\${${decLit}}\${fracStr}\${e.tail}\`
      if (whole < 1000000) {
        const g0 = whole % 1000
        return \`\${sign}\${(whole - g0) / 1000}\${${grpLit}}\${R.pad3[g0]}\${${decLit}}\${fracStr}\${e.tail}\`
      }
      if (whole < 1000000000) {
        const g0 = whole % 1000
        const q1 = (whole - g0) / 1000
        const g1 = q1 % 1000
        return \`\${sign}\${(q1 - g1) / 1000}\${${grpLit}}\${R.pad3[g1]}\${${grpLit}}\${R.pad3[g0]}\${${decLit}}\${fracStr}\${e.tail}\`
      }
      const t = \`\${whole}\`
      const w = t.length
      let i = w % 3 || 3
      let intStr = t.slice(0, i)
      for (; i < w; i += 3) intStr += ${grpLit} + t.slice(i, i + 3)
      return \`\${sign}\${intStr}\${${decLit}}\${fracStr}\${e.tail}\`
    }
    if (whole < 1000) return \`\${sign}\${whole}\${e.tail}\`
    if (whole < 1000000) {
      const g0 = whole % 1000
      return \`\${sign}\${(whole - g0) / 1000}\${${grpLit}}\${R.pad3[g0]}\${e.tail}\`
    }
    if (whole < 1000000000) {
      const g0 = whole % 1000
      const q1 = (whole - g0) / 1000
      const g1 = q1 % 1000
      return \`\${sign}\${(q1 - g1) / 1000}\${${grpLit}}\${R.pad3[g1]}\${${grpLit}}\${R.pad3[g0]}\${e.tail}\`
    }
    const t = \`\${whole}\`
    const w = t.length
    let i = w % 3 || 3
    let intStr = t.slice(0, i)
    for (; i < w; i += 3) intStr += ${grpLit} + t.slice(i, i + 3)
    return \`\${sign}\${intStr}\${e.tail}\``
  return `const written = new Map()
  let lastDim, lastE
  return function write(self) {
    // The unit written and what follows the amount, found once per dimension (with 1-slot monomorphic cache)
    const dim = self.unit.dimension
    let e = dim === lastDim ? lastE : written.get(dim)
    if (e === undefined) {
      e = R.written(lexicon, self)
      if (written.size < 1024) written.set(dim, e)
    }
    lastDim = dim
    lastE = e
    const d = self.digits
    // Units with a factor other than a power of ten convert exactly in the interpreted writer, as a kind's symbol is chosen
    if (typeof d !== "number" || !self.unit.decimal || !e.unit.decimal || self.unit.kind !== undefined) {
      return R.fallback(lexicon, self)
    }
    const x = self.exponent + self.unit.exponent - e.unit.exponent
    ${rounding}
    const negative = c < 0
    const m = negative ? -c : c
    // Whole and fractional parts by exact integer arithmetic: no digit string to slice
    let whole = m, fraction = 0
    if (f > 0) {
      if (f > 15) return R.fallback(lexicon, self)
      const p = R.powersOfTen[f]
      fraction = m % p
      whole = (m - fraction) / p
    }
    ${formatOut}
  }`
}

/**
 * Compiles an encoder's writer at runtime: the same text, written by code
 * specialized to the encoder's options.
 *
 * **When to use**
 *
 * Use to write many quantities with one encoder, where the writer is hot;
 * where dynamic code is not allowed, generate a module with
 * {@link compileModule} instead.
 *
 * **Details**
 *
 * Opt-in, as `SchemaJITCompiler.enable` is for schemas. Where dynamic code is
 * refused, as by a Content Security Policy, and for options the compiler
 * does not cover (`unit: "compact"`, a precision per dimension or of
 * negative scale), the encoder keeps its interpreted writer. Amounts beyond
 * plain numbers are written by the interpreter in either case.
 *
 * **Example** (Compiling an encoder)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal, Result } from "effect"
 * import { Quantity, QuantityCodec, QuantityCompiler } from "@lescommitters/effect-quantity"
 *
 * const Billing = QuantityCodec.vocabulary({ EUR: { "€": 0 } })
 * const invoice = QuantityCodec.codec(Billing, { ...QuantityCodec.notations.de, write: { scale: 2, mode: "half-even" } })
 * QuantityCompiler.compile(invoice)
 *
 * const total = Quantity.make(BigDecimal.fromStringUnsafe("1234.5"), Billing.units["€"])
 * QuantityCodec.encode(total, invoice) // => Result.succeed("1.234,50 €")
 * ```
 *
 * @stability unstable
 * @category compiling
 * @since 0.1.0
 */
export const compile = (encoder: QuantityCodec.Encoder): void => {
  const access = compilerAccess(encoder)
  const source = writerSource(access.notation)
  if (source === undefined) return
  try {
    access.install(globalThis.Function("R", "lexicon", source) as CompiledWriter)
  } catch {
    // Dynamic code refused, as by a Content Security Policy: the interpreted writer stays
  }
}

// A notation's options as text, its keys sorted: what a generated writer was made for
const notationKey = (notation: unknown): string =>
  JSON.stringify(notation, (_, value) =>
    typeof value === "object" && value !== null && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => [k, value[k]]))
      : value)

/**
 * Generates the source of a JavaScript module that installs compiled writers
 * for encoders, with no dynamic code at runtime.
 *
 * **When to use**
 *
 * Use when building for environments that refuse dynamic code, as
 * `SchemaAOTCompiler.compile` is used for schemas.
 *
 * **Details**
 *
 * The module exports `install(encoders)`: call it with the same encoders, in
 * the same order, before writing with them. Encoders whose options the
 * compiler does not cover keep their interpreted writer, as with
 * {@link compile}. Regenerate the module when the encoders or the Effect
 * version change.
 *
 * @see {@link installCompiled} for what the module calls
 * @stability unstable
 * @category compiling
 * @since 0.1.0
 */
export const compileModule = (encoders: ReadonlyArray<QuantityCodec.Encoder>): string => {
  const writers = encoders.map((encoder) => {
    const source = writerSource(compilerAccess(encoder).notation)
    return source === undefined ? "undefined" : `(R, lexicon) => {\n  ${source}\n}`
  })
  return `// Generated by QuantityCompiler.compileModule: regenerate when the encoders or the Effect version change
import { installCompiled } from "@lescommitters/effect-quantity/QuantityCompiler"

const writers = [
${writers.join(",\n")}
]

const notations = ${JSON.stringify(encoders.map((encoder) => notationKey(compilerAccess(encoder).notation)))}

export const install = (encoders) => installCompiled(encoders, writers, notations)
`
}

/**
 * Installs writers generated by {@link compileModule}; called by the
 * generated module's `install`.
 *
 * **Gotchas**
 *
 * The encoders must be those the module was generated for, in the same
 * order: fails with `QuantityError`, installing nothing, when their number
 * or one of their notations differs.
 *
 * @stability unstable
 * @category compiling
 * @since 0.1.0
 */
export const installCompiled = (
  encoders: ReadonlyArray<QuantityCodec.Encoder>,
  // The generated module's functions: their parameters are internal to Quantity
  writers: ReadonlyArray<((runtime: never, lexicon: never) => unknown) | undefined>,
  // The notations the writers were generated for, as the module records them
  notations: ReadonlyArray<string>
): Result.Result<void, Quantity.QuantityError> => {
  if (encoders.length !== writers.length) {
    return Result.fail(
      new Quantity.QuantityError({
        message: `the module compiled ${writers.length} encoders, received ${encoders.length}`
      })
    )
  }
  // Each encoder's notation is the one its writer was generated for: swapped encoders would write each other's
  for (let i = 0; i < encoders.length; i++) {
    if (notations[i] !== notationKey(compilerAccess(encoders[i]).notation)) {
      return Result.fail(
        new Quantity.QuantityError({
          message: `encoder ${i} is not the one the module compiled: regenerate it, or pass the encoders in order`
        })
      )
    }
  }
  for (let i = 0; i < encoders.length; i++) {
    const writer = writers[i]
    if (writer !== undefined) compilerAccess(encoders[i]).install(writer as CompiledWriter)
  }
  return Result.void
}
