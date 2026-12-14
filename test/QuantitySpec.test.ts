// The quantity-spec suite of this module (https://github.com/LesCommitters/quantity-spec, profile quantity-ts), vendored
// in test/fixtures/quantity-spec with the specification's vocabulary and codecs: every case's outcome, computed here,
// is the one the suite expects, or one a level the profile declares accepts. Disagreements are triaged in
// fixtures/quantity-spec/disagreements.txt, and the run must find exactly those.
import { it } from "@effect/vitest"
import { assertTrue, deepStrictEqual, strictEqual, throws } from "@effect/vitest/utils"
import {
  Dimension,
  Quantity,
  QuantityCodec,
  QuantityCompiler,
  QuantityPoint,
  QuantitySchema,
  QuantitySI,
  QuantityUnit
} from "@lescommitters/effect-quantity"
import {
  Arbitrary,
  BigDecimal,
  Duration,
  Effect,
  Equal,
  Hash,
  Option,
  Result,
  Schema,
  SchemaRepresentation
} from "effect"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { inspect } from "node:util"
import { gunzipSync } from "node:zlib"
import { runnerChecks } from "./utils/checks.ts"
import { durationValue } from "./utils/durationAdapter.ts"
import { hostValue, hostVocabulary, unsafeTwin } from "./utils/hostAdapter.ts"
import { kindBinary, kindConvert, kindRefused, kindStep, kindTimes, kindValue } from "./utils/kindAdapter.ts"
import { messageTells, refusals } from "./utils/messages.ts"
import { type Held, holds, implemented, probesOf } from "./utils/probes.ts"
import { schemaCompare, schemaDimension, schemaRead, schemaValue, schemaWrite } from "./utils/schemaAdapter.ts"
// vitest's own describe, for its options (concurrent, timeout)
import { afterAll, describe } from "vitest"

const root = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "quantity-spec")
const json = (path: string): any => JSON.parse(readFileSync(join(root, path), "utf8"))
const profile = json("profile.json")
const declared: ReadonlyArray<string> = profile.levels

// The vocabulary cases are read with: the SI as this module ships it (QuantitySI, generated from the specification's
// si.json and checked below to be it), with what the specification adds beyond the SI: each currency its own base
// dimension, the angles of rational factor, and the defining constants of rational factor (none in π)
const definition: Record<string, Record<string, number | string>> = {}
const add = (dimension: string, symbol: string, factor: number | string) => {
  ;(definition[dimension] ??= {})[symbol] = factor
}
// The specification's SI units, but its symbols written as products (`N·m`): not symbols here, a kind of energy
const specSI: Record<string, Record<string, number | string>> = {}
for (const { dimension, units } of json("spec/vocabulary/si.json").vocabulary) {
  for (const [symbol, factor] of units) if (!symbol.includes("·")) (specSI[dimension] ??= {})[symbol] = factor
}
// the SI, as QuantitySI ships it: generated from this file (scripts/quantity-si.ts), so one and the same
for (const [dimension, units] of Object.entries(specSI)) {
  for (const [symbol, factor] of Object.entries(units)) add(dimension, symbol, factor)
}
for (const code of Object.keys(json("spec/vocabulary/currencies.json").currencies)) definition[code] ??= {}
add("1", "rad", 0)
add("1", "sr", 0)
// a factor p/q as the vocabulary reads it; one in π left out
const decimalText = (t: string): string | undefined => /^[0-9.]+(\/[0-9]+)?$/.test(t) ? t : undefined
for (const [symbol, e] of Object.entries<any>(json("spec/vocabulary/constants.json").units)) {
  const f = typeof e.factor === "string" ? decimalText(e.factor) : undefined
  if (f !== undefined && typeof e.dimension === "string") add(e.dimension, symbol, f)
}
// the kinds the specification names (spec/vocabulary/kinds.json), each symbol this vocabulary reads
// An operation of the quantities, held to the kinds' (QuantityKind): its answer, then the kinds' agreeing; its refusal,
// then the kinds' refusing two kinds
// Integers of one unit divided to a whole number of one (D92) are `divideIntegers`'s, held to the quantities' answer
const integerOf = (x: Quantity.Quantity): bigint | undefined => {
  const { scale, value } = x.amount
  if (scale <= 0) return value * 10n ** BigInt(-scale)
  const p = 10n ** BigInt(scale)
  return value % p === 0n ? value / p : undefined
}
let integersHeld = 0
const integerHeld = (c: any, a: Quantity.Quantity, b: Quantity.Quantity, r: unknown): void => {
  if (c.unit !== "" || c.scale !== 0 || typeof c.mode !== "string" || !Equal.equals(a.unit, b.unit)) return
  const x = integerOf(a)
  const y = integerOf(b)
  if (x === undefined || y === undefined) return
  const q = Quantity.divideIntegers(x, y, c.mode)
  const want = Quantity.isQuantity(r) ? integerOf(r) : r
  if (q !== want) throw new Error(`divideIntegers(${x}, ${y}, ${c.mode}) is ${String(q)}, the quantities ${String(r)}`)
  integersHeld++
}
const kindHeld = <T>(
  args: ReadonlyArray<unknown>,
  a: Quantity.Quantity,
  b: Quantity.Quantity,
  op: "sum" | "subtract" | "min" | "max" | "compare",
  f: () => T
): T => {
  let r: T
  try {
    r = f()
  } catch (e) {
    kindRefused(args, a, b, op)
    throw e
  }
  kindBinary(args, a, b, op)
  return r
}
const plainVocabulary = Result.getOrThrow(
  QuantityCodec.makeVocabulary(definition as QuantityCodec.VocabularyDefinition)
) as any
const specKinds: Record<string, string> = {}
for (const [kind, symbols] of Object.entries<Array<string>>(json("spec/vocabulary/kinds.json").kinds)) {
  for (const symbol of symbols) {
    if (Result.isSuccess(QuantityUnit.parse(symbol, plainVocabulary))) specKinds[symbol] = kind
  }
}
const vocabulary = QuantityCodec.withKinds(plainVocabulary, specKinds) as any

// Every symbol the specification names, in any of its vocabularies: a symbol among them this module lacks is
// `unsupported`; one no vocabulary names is `malformed`
const known = new Set<string>()
for (const f of readdirSync(join(root, "spec", "vocabulary"))) {
  const j = json(join("spec", "vocabulary", f))
  for (const d of j.vocabulary ?? []) for (const [symbol] of d.units ?? []) known.add(symbol)
  for (const key of ["units", "currencies", "points", "levels", "differences", "symbols"]) {
    if (j[key] !== undefined && typeof j[key] === "object") { for (const s of Object.keys(j[key])) known.add(s) }
  }
}

const readingOf = (read: unknown) =>
  read === "strict" ? QuantityCodec.readings.strict : read === "lenient" || read === undefined ? undefined : read
const codecs = new Map<string, QuantityCodec.Codec>()
const codecOptions = new Map<string, any>()
// units-golden's `fractions` and `precision`, withdrawn for `write` (D79), read as the specification reads them: a
// precision for every dimension it names and fractions for the others; a codec stating neither writes nothing
const migrated = (options: any): any => {
  if (typeof options !== "object" || options === null) return options
  const { fractions, precision, write, ...rest } = options
  const w = write !== undefined && write !== null
    ? write
    : typeof precision === "object" && precision !== null
    ? "scale" in precision || "significant" in precision ? precision : { ...precision, "*": "fraction" }
    : fractions === true
    ? "fraction"
    : undefined
  return w === undefined ? rest : { ...rest, write: w }
}
// the codecs vendored from units-golden and the specification's own, one rule each: a name is in one file only
const codecEntries = [
  ...Object.entries<any>(json("spec/codecs.json")).map(([name, e]) =>
    [name, name === "about" ? e : { ...e, options: migrated(e.options) }] as [string, any]
  ),
  // the specification's own codecs as they are: an option they state that is none is their refusal (D80)
  ...Object.entries<any>(json("spec/codec-rules.json"))
]
  .filter(([name]) => name !== "about")
if (new Set(codecEntries.map(([name]) => name)).size !== codecEntries.length) throw new Error("a codec named twice")
// A codec's options; a pair (D68) the first codec's writing with the second's reading
const markKeys = ["decimal", "group", "grouping", "space", "position", "negative"] as const
const entryOf = (name: string): any => codecEntries.find(([n]) => n === name)?.[1]
const optionsOfEntry = (entry: any): any => {
  if (entry.pair === undefined) return entry.options
  const { read: _, ...writing } = entryOf(entry.pair[0]).options
  const read = entryOf(entry.pair[1]).options.read
  return read === undefined ? writing : { ...writing, read }
}
// Declarations: a definition in order (pairs: a record keeps the order of its keys), given to the library as the
// record it takes; another shape is passed as it is, as untyped code would
const definitionOf = (pairs: unknown): any => {
  if (!Array.isArray(pairs)) return pairs
  const definition: any = {}
  for (const [dimension, symbols] of pairs) {
    // a symbol's kind (D89), `[symbol, factor, kind]`, is named apart (kindsOf)
    definition[dimension] = Array.isArray(symbols)
      ? Object.fromEntries(symbols.map(([symbol, factor]: [string, unknown]) => [symbol, factor]))
      : symbols
  }
  return definition
}
// The kinds a definition's symbols name (D89), by symbol; none for a definition of another shape
const kindsOf = (pairs: unknown): Record<string, string> => {
  const kinds: Record<string, string> = {}
  if (!Array.isArray(pairs)) return kinds
  for (const [, symbols] of pairs) {
    if (!Array.isArray(symbols)) continue
    for (const entry of symbols) if (entry.length === 3) kinds[entry[0]] = entry[2]
  }
  return kinds
}
// A definition declared, naming its kinds where it names some, by the library's own operations; a refusal is a failure
const declaredOf = (pairs: unknown): Result.Result<any, unknown> => {
  const made = QuantityCodec.makeVocabulary(definitionOf(pairs))
  const kinds = kindsOf(pairs)
  if (Result.isFailure(made) || Object.keys(kinds).length === 0) return made
  try {
    return Result.succeed(QuantityCodec.withKinds(made.success, kinds))
  } catch (e) {
    return Result.fail(e)
  }
}
// A codec's own vocabulary (D74): declared from its definition; a definition no vocabulary declares (D75) given as
// the record it is, as untyped code would
const vocabularyOfEntry = (definition: any): any =>
  definition === undefined
    ? undefined
    : definition.undeclared !== undefined
    ? definitionOf(definition.undeclared)
    : Result.getOrThrow(declaredOf(definition))
// A codec made from its options; a pair made as the library pairs them: an encoder and a decoder, the decoder's
// vocabulary its own where it has one (D74)
const makeOf = (
  given: any,
  entry: any,
  how: (options: any) => any = (o) => o,
  decoding: any = given
): Result.Result<unknown, Quantity.QuantityError> => {
  const v = vocabularyOfEntry(entry.vocabulary) ?? given
  decoding = vocabularyOfEntry(entry.decoderVocabulary) ?? (decoding === given ? v : decoding)
  const options = how(optionsOfEntry(entry))
  // a codec stating no write reads, and writes nothing (D79): the library's decoder
  if (entry.pair === undefined) {
    const made = { ...options, read: readingOf(options.read) }
    // checked as any codec is (makeCodec), its write aside
    if (options.write !== undefined) return QuantityCodec.make(v, made)
    return Result.map(QuantityCodec.make(v, { ...made, write: "fraction" }), () => QuantityCodec.decoder(v, made))
  }
  try {
    const { read, ...writing } = options
    const marks = Object.fromEntries(markKeys.filter((k) => k in writing).map((k) => [k, writing[k]]))
    // a pair whose writer states no write reads as its decoder, and writes nothing (D79)
    if (writing.write === undefined) {
      Result.getOrThrow(QuantityCodec.make(v, { ...writing, write: "fraction" }))
      return Result.succeed(QuantityCodec.decoder(decoding, { ...marks, read: readingOf(read) } as any))
    }
    return Result.succeed(
      QuantityCodec.codec(
        QuantityCodec.encoder(v, writing) as any,
        QuantityCodec.decoder(decoding, { ...marks, read: readingOf(read) } as any) as any
      )
    )
  } catch (e) {
    return Result.fail(e as Quantity.QuantityError)
  }
}
for (const [name, entry] of codecEntries) {
  const made = makeOf(vocabulary, entry)
  // a codec the specification declares invalid is refused, every other one is made: no codec is skipped silently
  if (Result.isSuccess(made) !== (entry.valid !== false)) {
    throw new Error(`codec ${name}: the specification says ${entry.valid === false ? "invalid" : "valid"}`)
  }
  if (Result.isSuccess(made)) codecs.set(name, made.success as QuantityCodec.Codec)
  codecOptions.set(name, optionsOfEntry(entry))
}
// The codec a case writes with: the one it names, its `options` filling what that codec does not state (D79); made
// once for each codec and options
const caseCodecs = new Map<string, QuantityCodec.Codec>()
const caseCodec = (name: string, options: any): QuantityCodec.Codec => {
  const codec = codecs.get(name)!
  if (options === undefined) return codec
  const stated = optionsOfEntry(entryOf(name))
  const fill = Object.fromEntries(Object.entries(options).filter(([k]) => stated[k] === undefined))
  if (Object.keys(fill).length === 0) return codec
  const key = `${name} ${JSON.stringify(fill)}`
  let made = caseCodecs.get(key)
  if (made === undefined) {
    made = Result.getOrThrow(QuantityCodec.make(codec as any, fill as any)) as QuantityCodec.Codec
    caseCodecs.set(key, made)
  }
  return made
}
// Every codec's writing is the specification's whatever writes it: each codec has twins, built below, and every
// encode case is written by all of them, to the same text or reason
const vocabularyAgain = Result.getOrThrow(
  QuantityCodec.makeVocabulary(definition as QuantityCodec.VocabularyDefinition)
) as any
const plainBase = QuantityCodec.decoder(vocabulary, {})
// a symbol preferred is the ladder of that one symbol (D73)
const laddering = (options: any) =>
  typeof options.unit === "object"
    ? {
      ...options,
      unit: Object.fromEntries(Object.entries(options.unit).map(([k, s]) => [k, Array.isArray(s) ? s : [s]]))
    }
    : options
const compiled = (codec: QuantityCodec.Codec) => {
  QuantityCompiler.compile(codec)
  return codec
}
type Entry = (typeof codecEntries)[number][1]
const twinBuilders: ReadonlyArray<readonly [string, (entry: Entry) => QuantityCodec.Codec]> = [
  // compiled at runtime (QuantityCompiler.compile)
  ["compiled", (entry) => compiled(Result.getOrThrow(makeOf(vocabulary, entry)) as QuantityCodec.Codec)],
  // installed from a generated module (compileModule, below)
  ["installed", (entry) => Result.getOrThrow(makeOf(vocabulary, entry)) as QuantityCodec.Codec],
  // derived from the plain codec with the same options
  ["derived", (entry) => {
    const options = optionsOfEntry(entry)
    return entry.pair === undefined && entry.vocabulary === undefined
      ? QuantityCodec.codec(plainBase as any, { ...options, read: readingOf(options.read) } as any) as any
      : Result.getOrThrow(makeOf(vocabulary, entry)) as QuantityCodec.Codec
  }],
  // a decoder of the same vocabulary declared again: its units equal, not the same objects
  [
    "redeclared",
    (entry) => Result.getOrThrow(makeOf(vocabulary, entry, undefined, vocabularyAgain)) as QuantityCodec.Codec
  ],
  // each symbol it prefers as a ladder of that symbol alone: compiled or not, the interpreter writes
  ["laddered", (entry) => compiled(Result.getOrThrow(makeOf(vocabulary, entry, laddering)) as QuantityCodec.Codec)]
]
const twins = new Map(twinBuilders.map(([how]) => [how, new Map<string, QuantityCodec.Codec>()]))
// Twins of every codec that writes; one stating no write is twinned writing as its cases do, "fraction" (D79)
const writingEntry = (entry: Entry): Entry => {
  const options = optionsOfEntry(entry)
  return options.write !== undefined ? entry : { ...entry, pair: undefined, options: { ...options, write: "fraction" } }
}
for (const [name, entry] of codecEntries) {
  if (entry.valid === false) continue
  for (const [how, build] of twinBuilders) twins.get(how)!.set(name, build(writingEntry(entry)))
}
const installedTwins = twins.get("installed") ?? new Map<string, QuantityCodec.Codec>()
const directory = mkdtempSync(fileURLToPath(new URL("../.quantity-spec-aot-", import.meta.url)))
try {
  const file = join(directory, "writers.mjs")
  writeFileSync(file, QuantityCompiler.compileModule([...installedTwins.values()]))
  const module = await import(/* @vite-ignore */ pathToFileURL(file).href)
  const twins = [...installedTwins.values()]
  // A writer made for one codec never writes for another: the module refuses encoders out of order, or too few
  if (!Result.isFailure(module.install([...twins].reverse())) || !Result.isFailure(module.install(twins.slice(1)))) {
    throw new Error("a compiled module installed its writers on other encoders")
  }
  Result.getOrThrow(module.install(twins))
} finally {
  rmSync(directory, { recursive: true, force: true })
}
const compilations = { support: 0, violations: [] as Array<string> }

// Arguments: the plain codec's amounts, in the specification's unit grammar (a space multiplies too; `p/q u`)
const plainOptions = migrated(json("spec/codecs.json").plain.options)
const argCodec = Result.getOrThrow(
  QuantityCodec.make(vocabulary, {
    ...plainOptions,
    write: "fraction",
    read: { ...QuantityCodec.readings.lenient, spaceProduct: true, fractions: true }
  })
) as QuantityCodec.Codec

// Values generated for a range (D75), each held to it: within its bounds, exactly; in the unit asked; written by the
// codec named and read back as itself. The outcome is the range, as the specification states it
const generated = (g: any): unknown => {
  const minimum = g.minimum === undefined ? undefined : argOf(g.minimum)
  const maximum = g.maximum === undefined ? undefined : argOf(g.maximum)
  const unit = g.unit === undefined ? undefined : unitExpr(g.unit)
  const codec = g.codec === undefined ? undefined : caseCodec(g.codec, g.options)
  // a range of two bounds as the library states one, a bound alone by its own check
  const filters = minimum !== undefined && maximum !== undefined
    ? [
      QuantitySchema.isBetweenQuantity({
        minimum,
        maximum,
        exclusiveMinimum: g.exclusiveMinimum === true,
        exclusiveMaximum: g.exclusiveMaximum === true
      })
    ]
    : [
      ...(minimum === undefined ? [] : [
        g.exclusiveMinimum === true
          ? QuantitySchema.isGreaterThanQuantity(minimum)
          : QuantitySchema.isGreaterThanOrEqualToQuantity(minimum)
      ]),
      ...(maximum === undefined ? [] : [
        g.exclusiveMaximum === true
          ? QuantitySchema.isLessThanQuantity(maximum)
          : QuantitySchema.isLessThanOrEqualToQuantity(maximum)
      ])
    ]
  const base: any = codec !== undefined
    ? QuantitySchema.QuantityFromString(codec)
    : unit !== undefined
    ? QuantitySchema.QuantityFromAmount(unit)
    : QuantitySchema.Quantity
  const schema = filters.length === 0 ? base : base.check(...filters)
  const values = Effect.runSync(Arbitrary.sampleEffect(Arbitrary.schema(schema), { count: 40, seed: 7 })) as any
  // the schema of any quantity, as a host persists it: its representation revived, annotated or not, holds them too
  const revived = g.codec === undefined && g.unit === undefined
    ? [schema, schema.annotate({ description: "revived" })].map((s: any) =>
      Schema.is(
        SchemaRepresentation.fromRepresentation(SchemaRepresentation.toRepresentation(s.ast), {
          revivers: QuantitySchema.revivers
        }) as any
      )
    )
    : []
  for (const q of values as ReadonlyArray<Quantity.Quantity>) {
    if (revived.some((is) => !is(q))) throw new Error(`generated ${Quantity.format(q)}, refused once revived`)
    const order = (x: Quantity.Quantity) => Quantity.Order(q as any, x as any)
    const within =
      (minimum === undefined || order(minimum) > 0 || (order(minimum) === 0 && g.exclusiveMinimum !== true)) &&
      (maximum === undefined || order(maximum) < 0 || (order(maximum) === 0 && g.exclusiveMaximum !== true)) &&
      (unit === undefined || QuantityUnit.Equivalence(q.unit, unit))
    if (!within) throw new Error(`generated ${Quantity.format(q)}, outside ${JSON.stringify(g)}`)
    if (codec !== undefined) {
      // written, and its text read back is written as itself: a codec that rounds writes the value rounded
      const w = QuantityCodec.encode(q as any, codec as any)
      const back = Result.isSuccess(w) ? QuantityCodec.decode(w.success, codec as any) : undefined
      const again = back !== undefined && Result.isSuccess(back)
        ? QuantityCodec.encode(back.success as any, codec as any)
        : undefined
      if (again === undefined || !Result.isSuccess(again) || !Result.isSuccess(w) || again.success !== w.success) {
        throw new Error(`generated ${Quantity.format(q)}, not written by ${g.codec}`)
      }
    }
  }
  const range: Record<string, unknown> = {}
  if (g.codec !== undefined) range.codec = g.codec
  if (g.options !== undefined) range.options = g.options
  if (maximum !== undefined) range.exclusiveMaximum = g.exclusiveMaximum === true
  if (minimum !== undefined) range.exclusiveMinimum = g.exclusiveMinimum === true
  if (maximum !== undefined) range.maximum = valueOf(maximum)
  if (minimum !== undefined) range.minimum = valueOf(minimum)
  if (g.unit !== undefined) range.unit = g.unit
  return { within: range }
}

// The symbols definitions declare: a base name read as its base unit, each micro sign spelled either way
const symbolsOf = (definitions: ReadonlyArray<unknown>): Set<string> => {
  const symbols = new Set<string>()
  for (const pairs of definitions) {
    for (const [dimension, entries] of pairs as Array<[string, Array<[string, unknown]>]>) {
      if (dimension !== "1" && !dimension.includes("·") && !dimension.includes("^")) symbols.add(dimension)
      for (const [symbol] of entries) symbols.add(symbol)
    }
  }
  for (const symbol of Array.from(symbols)) {
    symbols.add(symbol.includes("µ") ? symbol.replaceAll("µ", "μ") : symbol.replaceAll("μ", "µ"))
  }
  return symbols
}
// A vocabulary observed: each symbol read, as its unit's canonical text, and the symbol each unit a codec chooses
// without naming it is written with (TV4, D78): the base unit and the powers of ten, one of it written by the compact
// codec (the unit with an amount of one), keys sorted as the specification writes them
const vocabularyOf = (vocabulary: QuantityCodec.CodecBase, symbols: Set<string>) => {
  const units: Record<string, string> = {}
  const writes: Record<string, string> = {}
  // the kinds its symbols name (D89); a unit's writing (TV4) is its symbol's, whatever its kind
  const kinds: Record<string, string> = {}
  const codec = Result.getOrThrow(
    QuantityCodec.make(vocabulary as any, { ...plainOptions, write: "fraction", unit: "compact" })
  )
  for (const symbol of symbols) {
    const unit = Result.getOrThrow(QuantityUnit.parse(symbol, vocabulary as any))
    units[symbol] = QuantityUnit.format(unit)
    if (unit.kind !== undefined) kinds[symbol] = unit.kind
    if (unit.numerator !== unit.denominator || writes[QuantityUnit.format(unit)] !== undefined) continue
    const written = Result.getOrThrow(
      QuantityCodec.encode(Quantity.make(BigDecimal.fromBigInt(1n), unit) as any, codec as any)
    )
    writes[QuantityUnit.format(unit)] = written.slice(written.indexOf(" ") + 1)
  }
  const sorted = (r: Record<string, string>) =>
    Object.fromEntries(Object.entries(r).sort(([x], [y]) => x < y ? -1 : x > y ? 1 : 0))
  return Object.keys(kinds).length === 0
    ? { units: sorted(units), writes: sorted(writes) }
    : { kinds: sorted(kinds), units: sorted(units), writes: sorted(writes) }
}

// A value written by a codec naming `symbol` for its dimension, the one way a unit is chosen for a value (a codec
// writes values, not held units: D78); refused when the codec cannot be made or writes no text
const writtenIn = (q: Quantity.Quantity, symbol: string, options: object = {}): unknown => {
  const codec = QuantityCodec.make(vocabulary, {
    ...plainOptions,
    write: "fraction",
    ...options,
    unit: { [Dimension.format(q.unit.dimension) || "1"]: symbol }
  })
  if (Result.isFailure(codec)) return "refused"
  const t = QuantityCodec.encode(q as any, codec.success as any)
  return Result.isSuccess(t) ? { text: t.success } : "refused"
}

const gcd = (a: bigint, b: bigint): bigint => {
  a = a < 0n ? -a : a
  b = b < 0n ? -b : b
  while (b !== 0n) [a, b] = [b, a % b]
  return a
}
const fraction = (n: bigint, d: bigint): string => {
  if (d < 0n) [n, d] = [-n, -d]
  const g = gcd(n, d) || 1n
  return d / g === 1n ? `${n / g}` : `${n / g}/${d / g}`
}
// A quantity's exact value in its dimension's base unit
const exact = (x: Quantity.Quantity): string => {
  // zero, whatever its exponent: no power of ten is built for it
  if (x.amount.value === 0n) return "0"
  let n = x.amount.value * x.unit.numerator
  let d = x.unit.denominator
  let s = x.unit.exponent - x.amount.scale
  // a value held far past the range (`1e-700000000000000 m`): its power of ten is kept apart, not expanded. Decided
  // on one form per value, the trailing zeros moved into the power (a unit's denominator is coprime to 10), so two
  // writings of one value print alike
  if (Math.abs(s) > 1_000_000) {
    const zeros = n.toString().match(/0+$/)?.[0].length ?? 0
    n /= 10n ** BigInt(zeros)
    s += zeros
    if (Math.abs(s) > 1_000_000) return `${fraction(n, d)}×10^${s}`
  }
  if (s >= 0) n *= 10n ** BigInt(s)
  else d *= 10n ** BigInt(-s)
  return fraction(n, d)
}
// The library's last value in its own form (amount, power of ten, unit factor), for a limit case's value (D58)
let held: Held | undefined
const valueOf = (x: Quantity.Quantity) => {
  schemaValue(x)
  durationValue(x)
  hostValue(x)
  const a = x.amount.value
  held = {
    sign: a < 0n ? -1 : 1,
    digits: a < 0n ? -a : a,
    e: BigInt(x.unit.exponent - x.amount.scale),
    f: x.unit.numerator,
    h: x.unit.denominator
  }
  return { dimension: Dimension.format(x.unit.dimension) || "1", value: exact(x) }
}
// A rounding's scale: a JSON number, or a whole number past 2^53 − 1 as its decimal text; the library takes a host
// number, so such a text reaches it as its nearest one (past the safe integers, which the library answers out-of-range)
const scaleOf = (c: any): number => typeof c.scale === "string" ? Number(c.scale) : c.scale
// A rounding's step: its quantum, a quantity, when the case names one, else its scale (quantity-spec D84)
const stepOf = (c: any): { readonly scale: number } | { readonly quantum: Quantity.Quantity } =>
  c.quantum !== undefined ? { quantum: read(c.quantum) } : { scale: scaleOf(c) }
// A ratio's step: a number, the amount of a dimensionless quantum
const numberStepOf = (c: any): { readonly scale: number } | { readonly quantum: BigDecimal.BigDecimal } => {
  if (c.quantum === undefined) return { scale: scaleOf(c) }
  const q = read(c.quantum)
  if (!Dimension.equals(q.unit.dimension, QuantityUnit.one.dimension)) throw new Early("refused")
  return { quantum: q.amount }
}
// JSON with its keys sorted, as the specification writes it
const canonical = (x: unknown): string =>
  JSON.stringify(x, (_, v) =>
    v !== null && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
      : v)
// A limit case passes with out-of-range, or with the value it states: an integer as its text, a dimension or unit
// exactly, a value by equality of its normal form or by every probe (test/utils/probes.ts)
const limitHolds = (c: any, got: unknown): boolean => {
  if (got === "out-of-range") return true
  const l = c.limit
  if (l === undefined) throw new Error(`${c.about}: a limit case states its limit`)
  if (typeof l === "string") return (typeof got === "number" || typeof got === "string") && String(got) === l
  if (l.far !== undefined || l.probes !== undefined) {
    const ok = typeof got === "object" && got !== null && "value" in got && (got as any).dimension === l.dimension &&
      held !== undefined && holds(l, held)
    // the check discriminates on this very case: the value with its last digit changed fails it
    if (ok && holds(l, { ...held!, digits: held!.digits + 1n })) {
      throw new Error(`${c.about}: the limit check accepts a value one unit in the last digit away`)
    }
    return ok
  }
  return canonical(got) === canonical(l)
}
// The last outcome the library returned, as it returned it: what a view of an outcome is taken of
let lastRaw: unknown
// The optional and result views of an outcome keep it: a reason is none and a failure with that reason, a value is
// some and a success of that value, unchanged. Applied to every outcome the run computes.
const checkViews = (r: Quantity.Outcome<unknown>) => {
  const defined = Quantity.isDefined(r)
  const o = Quantity.toOption(r)
  const t = Quantity.toResult(r)
  const keeps = defined
    ? Option.isSome(o) && o.value === r && Result.isSuccess(t) && t.success === r
    : Option.isNone(o) && Result.isFailure(t) && t.failure === r
  if (!keeps) throw new Error(`the views of an outcome do not keep it: ${String(r)}`)
}
const outcome = <A>(r: Quantity.Outcome<A>, f: (a: A) => unknown): unknown => {
  lastRaw = r
  checkViews(r)
  return Quantity.isDefined(r) ? f(r) : r
}
const orders = <A>(xs: ReadonlyArray<A>): Array<Array<A>> =>
  xs.length === 0 ?
    [[]] :
    orders(xs.slice(1)).flatMap((p) =>
      Array.from({ length: p.length + 1 }, (_, i) => [...p.slice(0, i), xs[0], ...p.slice(i)])
    )

// An outcome that ends the case before its operation: `unsupported`, `malformed`, or a reason
class Early {
  constructor(readonly outcome: unknown) {}
}
// where each outcome came from, for the audit (QUANTITY_SPEC_AUDIT)
let origin = "library"
const isDate = (t: string) => /^\d{4}-\d{2}-\d{2}$/.test(t)
const read = (t: string): Quantity.Quantity => {
  const r = QuantityCodec.decode(t, argCodec as any)
  if (Result.isSuccess(r)) return r.success as Quantity.Quantity
  const message = String(r.failure.message)
  if (t.includes("π") || isDate(t)) throw new Early("unsupported")
  // a unit the specification names and this module lacks is unsupported; any other text it cannot read is malformed
  const unknown = /unknown unit "?([^"\s,]+)"?/.exec(message)?.[1]
  throw new Early(unknown !== undefined && known.has(unknown) ? "unsupported" : "malformed")
}
const unitOf = (symbol: string): QuantityUnit.Unit =>
  symbol === "1" || symbol === "" ? QuantityUnit.one : read(`1 ${symbol}`).unit

const modes = new Set([
  "ceil",
  "floor",
  "to-zero",
  "from-zero",
  "half-ceil",
  "half-floor",
  "half-to-zero",
  "half-from-zero",
  "half-even",
  "half-odd",
  "unnecessary"
])
const modeOf = (c: any): Quantity.RoundingMode => {
  if (!modes.has(c.mode)) {
    // a mode that is none is refused by the library even where the result is exact: a defect of the caller's type,
    // which the specification names malformed
    const one = Quantity.make(BigDecimal.fromBigInt(1n), QuantityUnit.one)
    try {
      Quantity.round(one, { quantum: one, mode: c.mode })
    } catch (e) {
      if (Quantity.isQuantityError(e) && /rounding mode/.test(e.message)) throw new Early("malformed")
      throw e
    }
    throw new Error(`the library held the rounding mode ${String(c.mode)}`)
  }
  return c.mode
}

// An argument: a text read; `{of, in}`, that quantity in the unit `in` × its base unit; `{digits, exponent, unit}`;
// `{op, args, n, mode}`, an expression; a complex value is unsupported; a value of a declared kind is its value
const argOf = (a: any): Quantity.Quantity => argIn(a, read)
// An argument whose texts a given reader reads
const argIn = (a: any, reading: (t: string) => Quantity.Quantity): Quantity.Quantity => {
  if (typeof a === "string") return read(a)
  if (a.re !== undefined) throw new Early("unsupported")
  // a declared kind is its unit's (QuantityUnit.withKind)
  if (a.kind !== undefined) {
    const q = argIn(a.value, reading)
    return Quantity.make(q.amount, QuantityUnit.withKind(q.unit, a.kind))
  }
  if (a.op !== undefined) {
    const xs = (a.args as Array<any>).map(argOf)
    const [x, y] = xs
    const value = (r: Quantity.Outcome<Quantity.Quantity>): Quantity.Quantity => {
      if (!Quantity.isDefined(r)) throw new Early(r)
      return r
    }
    switch (a.op) {
      case "multiply":
        return Quantity.multiply(x, y)
      case "divide":
        return value(Quantity.divide(x, y))
      // a mismatch of dimensions is the library's to refuse (it throws a QuantityError, mapped to refused below)
      case "sum":
        return Quantity.sum(x, y as any)
      case "subtract":
        return Quantity.subtract(x, y as any)
      case "pow":
        if (!Number.isInteger(a.n)) throw new Early("unsupported")
        return value((Quantity.pow as any)(x, a.n))
      case "round":
        return value(Quantity.round(x, { quantum: y as any, mode: modeOf(a) }))
      // the rounded operations, as the laws equating each to round of the exact one nest them (D83)
      case "convertRounded":
        return value(Quantity.convertRounded(x as any, unitOf(a.unit) as any, { ...stepOf(a), mode: modeOf(a) } as any))
      case "divideRounded":
        return value(
          Quantity.divideRounded(x, y, { ...stepOf(a), mode: modeOf(a), unit: unitOf(a.unit) as any } as any)
        )
      case "ratio":
        return value(Quantity.ratio(x, y as any))
      case "ratioRounded": {
        const r = Quantity.ratioRounded(x, y as any, { ...numberStepOf(a), mode: modeOf(a) } as any)
        if (!BigDecimal.isBigDecimal(r)) throw new Early(r)
        return Quantity.make(r, QuantityUnit.one)
      }
    }
    throw new Error(`${a.op}: not an expression`)
  }
  if (a.of !== undefined) {
    const x = reading(a.of)
    const [p, q] = String(a.in).split("/")
    // the unit p/q × the base unit: p of the base unit, divided by the dimensionless q
    const top = QuantityUnit.define(Quantity.make(BigDecimal.fromStringUnsafe(p), QuantityUnit.make(x.unit.dimension)))
    const bottom = QuantityUnit.define(Quantity.make(BigDecimal.fromStringUnsafe(q ?? "1"), QuantityUnit.one))
    if (!Quantity.isDefined(top) || !Quantity.isDefined(bottom)) throw new Error(`a unit factor not positive: ${a.in}`)
    const factor = QuantityUnit.divide(top, bottom)
    const r = Quantity.convert(x, factor as any)
    if (!Quantity.isDefined(r)) throw new Error(`${a.of} has no decimal amount in units of ${a.in}`)
    return r
  }
  if (a.digits !== undefined) {
    const u = read(`1 ${a.unit}`).unit
    return Quantity.make(BigDecimal.make(BigInt(a.digits), -a.exponent), u)
  }
  throw new Error(`a malformed argument ${JSON.stringify(a)}`)
}

// Points: the specification's point units (spec/vocabulary/points.json), made as scales: the unit `factor` of the
// dimension's base unit, the origin and the lowest point quantities of that base unit, exact (`p/q` held in units of
// 1/q). This module's own scales place every point where the specification's do.
const rationalIn = (text: string, base: QuantityUnit.Unit): Quantity.Quantity => {
  const [p, q = "1"] = text.split("/")
  const of = QuantityUnit.divide(
    base,
    QuantityUnit.define(Quantity.make(BigDecimal.fromStringUnsafe(q), QuantityUnit.one)) as QuantityUnit.Unit
  ) as QuantityUnit.Unit
  return Quantity.make(BigDecimal.fromStringUnsafe(p), of)
}
const scales = new Map<string, QuantityPoint.Scale<any>>(
  Object.entries<any>(json("spec/vocabulary/points.json").points).map(([symbol, d]) => {
    const base = QuantityUnit.make(Dimension.parseUnsafe(d.dimension))
    const unit = QuantityUnit.define(rationalIn(d.factor, base)) as QuantityUnit.Unit
    return [
      symbol,
      QuantityPoint.makeScale(unit, rationalIn(d.origin, base), symbol, { lowest: rationalIn(d.lowest, base) })
    ]
  })
)
for (const [own, symbol] of [[QuantitySI.celsius, "°C"], [QuantitySI.fahrenheit, "°F"]] as const) {
  for (const t of ["-459.67", "-40", "0", "32", "98.6", "212", "1000"]) {
    const a = QuantityPoint.make(BigDecimal.fromStringUnsafe(t), own as any)
    const b = QuantityPoint.make(BigDecimal.fromStringUnsafe(t), scales.get(symbol)!)
    if (Quantity.isDefined(a) !== Quantity.isDefined(b)) throw new Error(`${t} ${symbol}: a point on one scale only`)
    if (Quantity.isDefined(a) && !Quantity.equals(QuantityPoint.absolute(a), QuantityPoint.absolute(b as any))) {
      throw new Error(`${t} ${symbol}: this module's scale places it otherwise`)
    }
  }
}
// A scale whose origin or lowest point is of another dimension than its unit's is no scale
for (const options of [[QuantityUnit.one, undefined], [undefined, QuantityUnit.one]] as const) {
  const kelvin = QuantityUnit.make(Dimension.make("K"))
  const zero = (u: QuantityUnit.Unit) => Quantity.make(BigDecimal.fromBigInt(0n), u)
  let refused = false
  try {
    QuantityPoint.makeScale(kelvin, zero(options[0] ?? kelvin) as any, "x", {
      lowest: options[1] === undefined ? undefined : zero(options[1]) as any
    })
  } catch (e) {
    refused = Quantity.isQuantityError(e)
  }
  if (!refused) throw new Error("a scale made with an origin or lowest point of another dimension")
}
// A point's coordinate on its scale: its amount there, exactly when its offset has a finite decimal in the scale's unit
const pointAmount = (p: QuantityPoint.Point) => {
  const a = QuantityPoint.amount(p)
  const offset = Quantity.convert(
    Quantity.subtract(QuantityPoint.absolute(p) as any, p.scale.origin as any) as any,
    p.scale.unit as any
  )
  if (Quantity.isDefined(a) !== Quantity.isDefined(offset)) {
    throw new Error("a point's amount where its offset has none")
  }
  if (Quantity.isDefined(a) && !BigDecimal.equals(a, (offset as Quantity.Quantity).amount)) {
    throw new Error("a point's amount is not its offset's")
  }
}
const pointJson = (p: QuantityPoint.Point) => {
  pointAmount(p)
  return { dimension: "K", point: true, value: exact(QuantityPoint.absolute(p)) }
}
const pointSymbol = (t: unknown) => typeof t === "string" ? scales.get(t.split(" ").at(-1)!) : undefined
type Term = { readonly point: QuantityPoint.Point } | { readonly quantity: Quantity.Quantity }
const termOf = (a: any): Term => {
  const scale = pointSymbol(a)
  if (scale !== undefined) {
    const amount = (a as string).split(" ").slice(0, -1).join(" ")
    // a decimal coordinate is made; a fraction p/q, which no decimal amount holds, is the scale's zero moved by p of
    // its degree divided by q
    const fraction = amount.includes("/")
    const offset = read(`${amount} K`)
    const p = fraction
      ? QuantityPoint.translate(
        QuantityPoint.makeUnsafe(BigDecimal.fromBigInt(0n), scale),
        Quantity.make(
          offset.amount,
          QuantityUnit.multiply(scale.unit, QuantityUnit.divide(offset.unit, QuantityUnit.make(Dimension.make("K"))))
        ) as any
      )
      : QuantityPoint.make(offset.amount, scale)
    // the throwing twin agrees: it throws exactly where make gives a reason, and otherwise makes the same point
    let unsafe: QuantityPoint.Point | undefined
    try {
      unsafe = fraction ? (Quantity.isDefined(p) ? p : undefined) : QuantityPoint.makeUnsafe(offset.amount, scale)
    } catch (e) {
      if (!Quantity.isQuantityError(e)) throw e
    }
    if (Quantity.isDefined(p) !== (unsafe !== undefined) || (unsafe !== undefined && !Equal.equals(unsafe, p))) {
      throw new Error(`makeUnsafe and make differ on ${a}`)
    }
    // its text read by QuantityPoint.parse: the same point, or refused where make refuses it
    const parsed = QuantityPoint.parse(a, scales.values())
    if (
      Result.isSuccess(parsed) !== Quantity.isDefined(p) ||
      (Result.isSuccess(parsed) && !Equal.equals(parsed.success, p))
    ) {
      throw new Error(`QuantityPoint.parse and make differ on ${a}`)
    }
    // a coordinate is digits or p/q with q not zero: any other refused, whatever the scale
    const symbol = (a as string).split(" ").at(-1)
    for (const coordinate of ["x", "1/0", "1/0.0"]) {
      if (Result.isSuccess(QuantityPoint.parse(`${coordinate} ${symbol}`, scales.values()))) {
        throw new Error(`QuantityPoint.parse reads the coordinate ${coordinate}`)
      }
    }
    if (!Quantity.isDefined(p)) throw new Early(p)
    pointAmount(p)
    return { point: p }
  }
  // a quantity's text is no point: no scale is written
  if (typeof a === "string" && Result.isSuccess(QuantityPoint.parse(a, scales.values()))) {
    throw new Error(`QuantityPoint.parse reads ${a} as a point`)
  }
  return { quantity: argOf(a) }
}
const operatePoints = (c: any): unknown => {
  const target = c.unit === undefined ? undefined : scales.get(c.unit)
  if (c.op === "pointText") {
    // the canonical text of a point on a scale, its own or the one asked; a quantity or a date is no point of a scale
    const t = termOf(c.args[0])
    const on = c.unit === undefined ? ("point" in t ? t.point.scale : undefined) : target
    if (!("point" in t) || on === undefined) return "refused"
    // written on a scale without being held there: its text depends on the value only, at every level
    const text = QuantityPoint.format(t.point, on)
    // a point prints, inspects and serialises as its text on its own scale
    const own = t.point.pipe(QuantityPoint.format)
    const written = { _id: "Point", point: own }
    if (
      String(t.point) !== `Point(${own})` || JSON.stringify(t.point) !== JSON.stringify(written) ||
      inspect(t.point) !== inspect(written)
    ) {
      throw new Error(`a point prints otherwise than its text ${own}`)
    }
    return { text }
  }
  if (!c.args.some((a: unknown) => pointSymbol(a) !== undefined) && target === undefined) return undefined
  const ts = c.args.map(termOf) as Array<Term>
  const K = (x: Quantity.Quantity) => Dimension.equals(x.unit.dimension, QuantitySI.kelvin.unit.dimension)
  const [a, b] = ts
  const isP = (t: Term | undefined): t is { point: QuantityPoint.Point } => t !== undefined && "point" in t
  const isQ = (t: Term | undefined): t is { quantity: Quantity.Quantity } => t !== undefined && "quantity" in t
  switch (c.op) {
    case "sum": {
      const [p, d] = isP(a) && isQ(b) ? [a.point, b.quantity] : isQ(a) && isP(b) ? [b.point, a.quantity] : []
      if (p === undefined || d === undefined || !K(d)) return "refused"
      return outcome(QuantityPoint.translate(p, d as any), pointJson)
    }
    case "subtract":
      if (isP(a) && isQ(b)) {
        return K(b.quantity)
          ? outcome(QuantityPoint.translate(a.point, Quantity.negate(b.quantity) as any), pointJson)
          : "refused"
      }
      if (isP(a) && isP(b)) return valueOf(QuantityPoint.difference(a.point, b.point))
      return "refused"
    case "compare":
      return isP(a) && isP(b) ? QuantityPoint.Order(a.point, b.point) : "refused"
    case "isLessThan":
      return isP(a) && isP(b) ? QuantityPoint.isLessThan(a.point, b.point) : "refused"
    case "isGreaterThan":
      return isP(a) && isP(b) ? QuantityPoint.isGreaterThan(a.point, b.point) : "refused"
    case "isLessThanOrEqualTo":
      return isP(a) && isP(b) ? QuantityPoint.isLessThanOrEqualTo(a.point, b.point) : "refused"
    case "isGreaterThanOrEqualTo":
      return isP(a) && isP(b) ? QuantityPoint.isGreaterThanOrEqualTo(a.point, b.point) : "refused"
    case "min":
      return isP(a) && isP(b) ? pointJson(QuantityPoint.min(a.point, b.point)) : "refused"
    case "max":
      return isP(a) && isP(b) ? pointJson(QuantityPoint.max(a.point, b.point)) : "refused"
    case "between":
    case "clamp": {
      const hi = ts[2]
      if (!isP(a) || !isP(b) || !isP(hi)) return "refused"
      const range = { minimum: b.point, maximum: hi.point }
      return c.op === "between"
        ? QuantityPoint.between(a.point, range)
        : outcome(QuantityPoint.clamp(a.point, range), pointJson)
    }
    case "convert":
      if (isP(a) && target !== undefined) return outcome(QuantityPoint.convert(a.point, target as any), pointJson)
      if (isQ(a) && target !== undefined && K(a.quantity)) {
        return outcome(Quantity.convert(a.quantity, target.unit as any), valueOf)
      }
      return "refused"
    case "convertRounded":
      if (isP(a) && target !== undefined) {
        return outcome(
          QuantityPoint.convertRounded(a.point, target as any, { scale: scaleOf(c), mode: modeOf(c) }),
          pointJson
        )
      }
      return "refused"
  }
  return "refused"
}

// Dimensions, units, dimension checks and the views of an outcome (spec/seeds/dimensions.jsonl)
const dimensionOps = new Set([
  "dimension",
  "exponent",
  "scale",
  "unitOf",
  "unitPow",
  "unitMultiply",
  "unitDivide",
  "unitEquals",
  "dimensionEquals",
  "fromDuration",
  "toDuration",
  "generate",
  "unitText",
  "canonicalText",
  "declare",
  "merge",
  "hasDimension",
  "refine",
  "refineUnit",
  "view",
  "dimensionProduct"
])
// The dimension a text reads, by the outcome reader and by the throwing one, which must agree; a text it refuses is
// refused, past the exponents it holds out-of-range, and one with a fractional exponent unsupported (integer exponents)
const readDimension = (t: string): Dimension.Dimension => {
  schemaDimension(t)
  const r = Dimension.parse(t)
  let thrown: unknown
  let u: Dimension.Dimension | undefined
  try {
    u = Dimension.parseUnsafe(t)
  } catch (e) {
    thrown = e
  }
  if (Result.isSuccess(r)) {
    if (u === undefined || !Dimension.equals(u, r.success)) throw new Error(`parse and parseUnsafe differ on ${t}`)
    return r.success
  }
  if (u !== undefined || !Dimension.isDimensionError(thrown)) throw new Error(`parse and parseUnsafe differ on ${t}`)
  const message = String(r.failure.message)
  throw new Early(
    /\^-?\d+\/\d/.test(t) ? "unsupported" : /safe integer/.test(message) ? "out-of-range" : "refused"
  )
}
const dimensionText = (d: Dimension.Dimension) => Dimension.format(d) || "1"
// A unit operand: a unit's writing, or `unitOf` (the unit a quantity defines), `unitPow`, `unitMultiply`, `unitDivide`
const unitExpr = (a: any): QuantityUnit.Unit => {
  if (typeof a === "string") return unitOf(a)
  const [x, y] = a.args as Array<any>
  switch (a.op) {
    case "unitOf": {
      const d = QuantityUnit.define(argOf(x))
      if (!Quantity.isDefined(d)) throw new Early(d)
      return d
    }
    case "unitPow": {
      const [p, q] = String(a.n).split("/")
      const n = q === undefined ? Number(p) : Number(p) / Number(q)
      try {
        return QuantityUnit.pow(unitExpr(x), n as any)
      } catch (e) {
        // a power that is not an integer: this module holds integer exponents only
        if (Quantity.isQuantityError(e) && /integer power/.test(e.message)) throw new Early("unsupported")
        throw e
      }
    }
    case "unitMultiply":
      return QuantityUnit.multiply(unitExpr(x), unitExpr(y))
    case "unitDivide":
      return QuantityUnit.divide(unitExpr(x), unitExpr(y))
  }
  throw new Error(`${a.op}: not a unit expression`)
}
const unitJson = (u: QuantityUnit.Unit) => ({
  dimension: dimensionText(u.dimension),
  factor: exact(Quantity.make(BigDecimal.fromBigInt(1n), u))
})
const operateOnDimensions = (c: any): unknown => {
  switch (c.op) {
    case "dimension":
      return {
        dimension: dimensionText(
          c.text !== undefined ? readDimension(c.text) : Dimension.fromExponents(c.exponents as any)
        )
      }
    case "exponent":
      return Dimension.exponent(readDimension(c.text), c.base)
    case "scale": {
      const r = QuantityUnit.toExponent(Number(c.text))
      return r
    }
    case "unitOf":
    case "unitPow":
    case "unitMultiply":
    case "unitDivide":
      return unitJson(unitExpr(c))
    case "unitText":
      // the canonical text of a unit: its dimension and exact factor
      return { text: QuantityUnit.format(unitExpr(c.args[0])) }
    case "declare": {
      // a value the host fails to read (D75): a property whose getter throws the host's own error, which propagates
      if (JSON.stringify(c.args[0]).includes("{\"host\":\"fails\"}")) {
        const hostFailure = new Error("the host's own failure")
        const failing = (pairs: any): any =>
          Object.fromEntries(pairs.map(([dimension, symbols]: [string, Array<[string, unknown]>]) => {
            const record = {}
            for (const [symbol, value] of symbols) {
              Object.defineProperty(record, symbol, {
                enumerable: true,
                get: () => {
                  if (JSON.stringify(value) === "{\"host\":\"fails\"}") throw hostFailure
                  return value
                }
              })
            }
            return [dimension, record]
          }))
        try {
          const made = QuantityCodec.makeVocabulary(failing(c.args[0]))
          return Result.isFailure(made) ? `refused: ${made.failure.message}` : "declared"
        } catch (e) {
          return e === hostFailure ? { propagates: "the host's own failure" } : `thrown: ${String(e)}`
        }
      }
      const made = declaredOf(c.args[0])
      if (Result.isSuccess(made)) {
        hostVocabulary(made.success)
      }
      return Result.isFailure(made) ? "malformed" : vocabularyOf(made.success, symbolsOf(c.args))
    }
    case "merge": {
      // two vocabularies united, or the merge refused; a side that is malformed makes the merge so
      const [a, b] = c.args.map(declaredOf)
      if (Result.isFailure(a) || Result.isFailure(b)) return "malformed"
      if (c.codecs !== undefined) return mergeCodecsOf(c, a.success, b.success)
      const merged = QuantityCodec.merge(a.success, b.success)
      return Result.isFailure(merged) ? "malformed" : vocabularyOf(merged.success, symbolsOf(c.args))
    }
    case "canonicalText":
      // the text of a quantity, which depends on its value only
      return { text: Quantity.format(argOf(c.args[0])) }
    case "unitEquals": {
      const [u, v] = c.args as Array<any>
      const x = unitExpr(u)
      if (v.foreign !== undefined) {
        const other = v.foreign === "text"
          ? QuantityUnit.format(x)
          : v.foreign === "number"
          ? 5
          : Quantity.make(BigDecimal.fromBigInt(1n), x)
        return Equal.equals(x, other)
      }
      const y = unitExpr(v)
      const same = Equal.equals(x, y)
      // equal units hash, write and print alike; distinct units never share a written form
      const alike = Hash.hash(x) === Hash.hash(y) && JSON.stringify(x) === JSON.stringify(y) && String(x) === String(y)
      if (same && !alike) throw new Error("equal units hash or write differently")
      if (!same && (JSON.stringify(x) === JSON.stringify(y) || String(x) === String(y))) {
        throw new Error("distinct units share a written form")
      }
      return same
    }
    case "hasDimension":
      return Quantity.hasDimension(readDimension(c.dimension))(argOf(c.args[0]))
    case "refine": {
      const r = Quantity.refine(argOf(c.args[0]), readDimension(c.dimension))
      return Result.isSuccess(r) ? valueOf(r.success) : "refused"
    }
    case "refineUnit": {
      const r = QuantityUnit.refine(unitExpr(c.args[0]), readDimension(c.dimension))
      return Result.isSuccess(r) ? unitJson(r.success) : "refused"
    }
    case "fromDuration": {
      // a host's duration (D75): Duration's nanoseconds; unbounded, Duration.infinity
      const a = c.args[0]
      let duration = Duration.infinity
      if (typeof a === "string") {
        // a host's duration holds whole nanoseconds
        const ns = BigDecimal.normalize(
          (Quantity.convert(argOf(a) as any, QuantityUnit.make(Dimension.make("s"), -9) as any) as any).amount
        )
        duration = Duration.nanos(ns.value * 10n ** BigInt(-ns.scale))
      }
      const q = QuantitySI.fromDuration(duration)
      return typeof q === "string" ? q : valueOf(q)
    }
    case "toDuration": {
      // a time as Duration (D76): its time, read back from it
      const d = QuantitySI.toDuration(argOf(c.args[0]) as any)
      return typeof d === "string" ? d : valueOf(QuantitySI.fromDuration(d) as Quantity.Quantity)
    }
    case "generate":
      return generated(c.args[0])
    case "dimensionEquals": {
      // equal as dimensions, as values (Equal) and by hash alike; distinct ones never taken for one another
      const [x, y] = (c.args as Array<string>).map(readDimension)
      const same = Dimension.equals(x, y)
      if (same !== Equal.equals(x, y) || (same && Hash.hash(x) !== Hash.hash(y))) {
        throw new Error(`${c.about}: Dimension.equals and Equal disagree`)
      }
      return same
    }
    case "dimensionProduct": {
      // the product of any number of dimensions folds, from any iterable or one by one from its identity: the identity
      // is the empty product
      const ds = (c.args as Array<string>).map(readDimension)
      const R = Dimension.ReducerMultiply
      const folded = ds.reduce((p, d) => R.combine(p, d), R.initialValue)
      return sameOutcome([
        { dimension: dimensionText(R.combineAll(ds)) },
        { dimension: dimensionText(R.combineAll(iterable(ds))) },
        { dimension: dimensionText(folded) }
      ])
    }
    case "view": {
      // the operation viewed runs as usual; its outcome, as the library returned it, is then seen as an option or a result
      lastRaw = undefined
      operate(c.args[0])
      const raw = lastRaw as Quantity.Outcome<Quantity.Quantity>
      if (c.view === "option") {
        const o = Quantity.toOption(raw)
        return { option: Option.isSome(o) ? valueOf(o.value) : null }
      }
      const t = Quantity.toResult(raw)
      return Result.isSuccess(t) ? { success: valueOf(t.success) } : { failure: t.failure }
    }
  }
  throw new Error(`${c.op}: unknown operation`)
}

// A scalar of a case: a JSON number, an integer text (a bigint), a decimal text, or `NaN`, `Infinity`, `-Infinity`
const scalarOf = (j: unknown): number | bigint | BigDecimal.BigDecimal =>
  typeof j === "number" ? j : /^-?\d+$/.test(String(j)) ? BigInt(String(j)) : /^-?\d+\.\d+$/.test(String(j)) ?
    BigDecimal.fromStringUnsafe(String(j)) :
    Number(j)
// The outcomes seen as the specification writes them
const valuesOf = (l: ReadonlyArray<Quantity.Quantity>) => l.map(valueOf)
// Any iterable that is no array: a generator, as a caller's own collection would be
const iterable = <A>(xs: ReadonlyArray<A>): Iterable<A> => ({ [Symbol.iterator]: () => xs[Symbol.iterator]() })
const sameOutcome = (xs: ReadonlyArray<unknown>): unknown =>
  xs.every((x) => JSON.stringify(x) === JSON.stringify(xs[0])) ? xs[0] : "ways-disagree"

// A case of op write: values written under a policy, through the codecs: as given (each in the symbol it is written
// with), compact (the compact codec), one unit (all in the case's unit, points on its scale, NIST SP 811 7.9)
const writeOf = (c: any): unknown => {
  const inUnit = (q: Quantity.Quantity, symbol: string): unknown => {
    const y = Quantity.convert(q, unitOf(symbol) as any)
    return Quantity.isDefined(y) ? writtenIn(y, symbol) : y
  }
  const one = (arg: any, symbol: string | undefined): unknown => {
    const t = termOf(arg)
    if ("point" in t) {
      const scale = symbol === undefined ? t.point.scale : scales.get(symbol)
      if (scale === undefined) return "refused"
      const y = QuantityPoint.convert(t.point, scale as any)
      return Quantity.isDefined(y) ? { text: QuantityPoint.format(y as QuantityPoint.Point) } : y
    }
    if (!("quantity" in t)) return "refused"
    if (c.policy === "compact") {
      const k = QuantityCodec.encode(t.quantity as any, caseCodec("compact", { write: "fraction" }) as any)
      return Result.isSuccess(k) ? { text: k.success } : "refused"
    }
    if (symbol !== undefined && scales.has(symbol)) return "refused"
    return inUnit(t.quantity, symbol ?? String(arg).split(" ").at(-1)!)
  }
  if (c.policy === "one-unit") {
    if (c.unit === undefined) return "malformed"
    const texts: Array<unknown> = []
    for (const arg of c.args) {
      const r = one(arg, c.unit)
      if (typeof r === "string") return r
      texts.push((r as { text: string }).text)
    }
    return { texts }
  }
  if (!["as-given", "compact"].includes(c.policy)) return "malformed"
  return one(c.args[0], undefined)
}

// texts-reread: every text the library writes of a value, it reads back to that value (quantity-spec TW21): a
// quantity through a codec of the vocabulary that reads fractions, a point through QuantityPoint.parse
const textOps = new Set(["write", "compact", "canonicalText", "pointText"])
const rereads = { support: 0, violations: [] as Array<string> }
const readBack = Result.getOrThrow(
  QuantityCodec.make(vocabulary, { write: "fraction", ...plainOptions, read: { fractions: true } })
)
const reread = (c: any, got: unknown): void => {
  if (!textOps.has(c.op) || got === null || typeof got !== "object") return
  const g = got as { readonly text?: string; readonly texts?: ReadonlyArray<string> }
  const pairs: ReadonlyArray<readonly [unknown, string]> = g.texts !== undefined
    ? g.texts.map((t, i) => [c.args[i], t] as const)
    : g.text !== undefined
    ? [[c.args[0], g.text] as const]
    : []
  for (const [arg, text] of pairs) {
    let want: Term
    try {
      want = termOf(arg)
    } catch {
      continue
    }
    rereads.support++
    if ("point" in want) {
      const r = QuantityPoint.parse(text, scales.values())
      if (Result.isFailure(r) || !Equal.equals(r.success, want.point)) rereads.violations.push(`${c.about}: ${text}`)
    } else if ("quantity" in want) {
      const r = QuantityCodec.decode(text, readBack as any)
      if (Result.isFailure(r) || !Quantity.equals(r.success as any, want.quantity as any)) {
        rereads.violations.push(`${c.about}: ${text}`)
      }
    }
  }
}

// A case's outcome
// A case of op read: the text read by the codec, its value; refused, the reason the library names (TR25, D66)
const readOf = (c: any): unknown => {
  const codec = codecs.get(c.codec)
  if (codec === undefined) throw new Error(`no codec ${c.codec}`)
  const r = QuantityCodec.decode(c.args[0], codec as any)
  schemaRead(codec, c.args[0], r as any)
  unsafeTwin(
    r,
    () => QuantityCodec.decodeUnsafe(c.args[0], codec as any),
    (x, y) => Quantity.equals(x as any, y as any),
    `decode ${c.args[0]}`
  )
  const unitText = c.args[0].split(" ").slice(1).join(" ")
  if (unitText !== "") {
    unsafeTwin(
      QuantityUnit.parse(unitText, codec as any),
      () => QuantityUnit.parseUnsafe(unitText, codec as any),
      QuantityUnit.Equivalence,
      `unit ${unitText}`
    )
  }
  if (Result.isFailure(r)) messageTells(c.args[0], r.failure.reason, r.failure.message)
  return Result.isSuccess(r) ? valueOf(r.success as Quantity.Quantity) : (r.failure.reason ?? "unnamed")
}

// A merge with codecs (D68): each declaration's codec made on it, the two merged; what the merged codec writes of
// -1234.5 and reads of 1e3, in the union's first base dimension by name
const mergeCodecsOf = (c: any, a: QuantityCodec.Vocabulary<any>, b: QuantityCodec.Vocabulary<any>): unknown => {
  const made = [a, b].map((v, i) => {
    const entry = entryOf(c.codecs[i])
    if (entry === undefined) throw new Error(`no codec ${c.codecs[i]}`)
    return makeOf(v, entry)
  })
  if (Result.isFailure(made[0]) || Result.isFailure(made[1])) return "malformed"
  const merged = QuantityCodec.merge(made[0].success as any, made[1].success as any)
  if (Result.isFailure(merged)) return "malformed"
  // the probe is a decimal, written alike by any write: written so where neither codec states one (D79)
  const writing = c.codecs.some((k: string) => optionsOfEntry(entryOf(k)).write !== undefined)
  const codec = (writing ? merged.success : Result.getOrThrow(
    QuantityCodec.make(merged.success as any, { write: "fraction" })
  )) as QuantityCodec.Codec
  const bases = (c.args as Array<Array<[string, unknown]>>).flatMap((d) => d.map(([name]) => name))
    .filter((n) => n !== "1" && !n.includes("·") && !n.includes("^")).sort()
  const base = bases[0]
  const unit = base === undefined ? QuantityUnit.one : Result.getOrThrow(QuantityUnit.parse(base, codec as any))
  const written = QuantityCodec.encode(Quantity.make(BigDecimal.make(-12345n, 1), unit) as any, codec as any)
  const read = QuantityCodec.decode(base === undefined ? "1e3" : `1e3 ${base}`, codec as any)
  // the union observed as any vocabulary is, apart from the merged codec's notation; keys as the specification orders them
  const { units, writes } = vocabularyOf(Result.getOrThrow(QuantityCodec.merge(a, b)) as any, symbolsOf(c.args)) as any
  return {
    probe: Result.isSuccess(written) ? written.success : written.failure.reason ?? "unnamed",
    reads: Result.isSuccess(read) ? valueOf(read.success as Quantity.Quantity) : read.failure.reason ?? "unnamed",
    units,
    writes
  }
}

// A case of op encode: the quantity read by the plain codec, written by the case's codec; refused, the reason the
// library names (TW20, TW25)
const encodeOf = (c: any): unknown => {
  if (codecs.get(c.codec) === undefined) throw new Error(`no codec ${c.codec}`)
  // a codec writes as it states, or as the case's options state where it states nothing (D79); one stating neither
  // writes nothing, as the library decides: no encoder is made of it, and encoding with it is refused
  const write = statedWrite(c.codec, c.options)
  if (write === undefined) return unwritten(c)
  const codec = caseCodec(c.codec, c.options)
  // a quantity's text, or its text held in another unit (an orbit), read by the codec the case names in `from`, else
  // the plain one; or an operation's outcome (quantity-spec D72): written from its value alone (D78)
  const reading = (t: string) => Result.getOrThrow(QuantityCodec.decode(t, codecs.get(c.from ?? "plain")! as any))
  const q = typeof c.args[0] === "string" ? reading(c.args[0]) : argIn(c.args[0], reading)
  if (!Quantity.isDefined(q)) throw new Error(`${c.about}: no value to write`)
  const r = QuantityCodec.encode(q as any, codec as any)
  schemaWrite(codec, q as any, r)
  const outcome = (w: Result.Result<string, Quantity.QuantityError>) =>
    Result.isSuccess(w) ? w.success : `failure ${w.failure.reason}`
  for (const [how, byCodec] of twins) {
    compilations.support++
    const own = optionsOfEntry(entryOf(c.codec)).write !== undefined
    const twinCodec = own || write === "fraction" ? byCodec.get(c.codec)! : caseCodec(c.codec, c.options)
    const twin = outcome(QuantityCodec.encode(q as any, twinCodec as any))
    if (twin !== outcome(r)) compilations.violations.push(`${c.about} ${how}: ${twin}, interpreted ${outcome(r)}`)
  }
  if (Result.isFailure(r)) return r.failure.reason ?? "unnamed"
  // encodings-reread (TW21): read back by the codec, the value itself where no precision rounds, written the same
  encodings.support++
  const back = QuantityCodec.decode(r.success, codec as any)
  const exact = writeIn(write, (q as Quantity.Quantity).unit.dimension) === "fraction"
  if (Result.isFailure(back)) encodings.violations.push(`${c.about}: ${r.success} not read back`)
  else if (exact && !Quantity.equals(back.success as any, q as any)) {
    encodings.violations.push(`${c.about}: ${r.success} reads another value`)
  } else {
    const again = QuantityCodec.encode(back.success as any, codec as any)
    if (!Result.isSuccess(again) || again.success !== r.success) {
      encodings.violations.push(`${c.about}: ${r.success} written again differs`)
    }
  }
  return { text: r.success }
}
const encodings = { support: 0, violations: [] as Array<string> }

// An encode by a codec stating no write: malformed when the library refuses both to make an encoder of it and to
// encode with it (a value typed away: a failure naming no writer's reason), else what it did
const unwritten = (c: any): unknown => {
  const reader = codecs.get(c.codec)!
  const made = QuantityCodec.make(reader as any, {})
  if (Result.isSuccess(made)) return "an encoder made of a codec stating no write"
  try {
    const r = QuantityCodec.encode(
      QuantityCodec.decodeUnsafe(c.args[0], codecs.get("plain")! as any) as any,
      reader as any
    )
    // refused as a defect of the caller, with no writer's reason: malformed
    return Result.isSuccess(r) ? { text: r.success } : r.failure.reason ?? "malformed"
  } catch (e) {
    return Quantity.isQuantityError(e) ? "malformed" : `threw ${String(e)}`
  }
}

// What a codec writes with (D79): its own write, else the case's
const statedWrite = (name: string, options: any): unknown => optionsOfEntry(entryOf(name)).write ?? options?.write
// A write for a dimension: a whole one, or the dimension's, or `*`'s
const writeIn = (write: any, dimension: Dimension.Dimension): unknown => {
  if (write === "fraction" || typeof write?.mode === "string") return write
  const key = Dimension.format(dimension) || "1"
  return Object.hasOwn(write, key) ? write[key] : write["*"]
}

const operate = (c: any): unknown => {
  if (c.op === "read") return readOf(c)
  if (c.op === "encode") return encodeOf(c)
  if (c.op === "write") return writeOf(c)
  if (dimensionOps.has(c.op)) return operateOnDimensions(c)
  if (["round", "convertRounded", "divideRounded"].includes(c.op) && c.mode === undefined) return "malformed"
  // a step named twice, by a scale and a quantum, is refused by the types (Quantity.Rounding, Quantity.QuantumRounding)
  if (c.scale !== undefined && c.quantum !== undefined) return "malformed"
  // a power that is not an integer: this module holds integer exponents only, and says so (a QuantityError)
  if (c.op === "pow" && c.n !== undefined && !Number.isInteger(c.n)) {
    try {
      const x = argOf(c.args[0])
      const [p, q] = String(c.n).split("/")
      ;(Quantity.pow as any)(x, q === undefined ? Number(p) : Number(p) / Number(q))
    } catch (e) {
      if (Quantity.isQuantityError(e) && /integer power/.test(e.message)) return "unsupported"
      throw e
    }
    throw new Error("a power that is not an integer was held")
  }
  const viaPoints = operatePoints(c)
  if (viaPoints !== undefined) return viaPoints
  const xs = c.args.map(argOf) as Array<Quantity.Quantity>
  const [a, b] = xs
  const leftUnit = typeof c.args[0] === "string" ? c.args[0].split(" ").at(-1) : undefined
  // a result, then converted into the unit asked when the case gives one; refused first, before any other reason
  const thenIn = (r: Quantity.Outcome<Quantity.Quantity>, dimension: Dimension.Dimension): unknown => {
    const symbol = c.write === "left-operand" ? leftUnit : c.unit
    lastRaw = r
    if (symbol === undefined) return outcome(r, valueOf)
    const u = unitOf(symbol)
    if (!Dimension.equals(u.dimension, dimension)) return "refused"
    if (!Quantity.isDefined(r)) return r
    // fractions: the codec writes the value in the unit asked, as a reduced fraction when no decimal holds it
    if (c.write === "fractions") return writtenIn(r, symbol, { write: "fraction" })
    const y = Quantity.convert(r, u as any)
    lastRaw = y
    if (!Quantity.isDefined(y)) return y
    if (c.write === undefined) return valueOf(y)
    return writtenIn(y, symbol)
  }
  switch (c.op) {
    // each operation of a kind is held to the quantities' (QuantityKind), once these have answered
    case "sum": {
      const r = kindHeld(c.args, a, b, "sum", () => thenIn(Quantity.sum(a, b as any), a.unit.dimension))
      kindValue(a)
      return r
    }
    case "subtract": {
      const r = kindHeld(c.args, a, b, "subtract", () => thenIn(Quantity.subtract(a, b as any), a.unit.dimension))
      return r
    }
    case "multiply":
      return thenIn(Quantity.multiply(a, b), Dimension.multiply(a.unit.dimension, b.unit.dimension))
    case "divide":
      return thenIn(Quantity.divide(a, b), Dimension.divide(a.unit.dimension, b.unit.dimension))
    case "pow":
      return thenIn((Quantity.pow as any)(a, c.n), Dimension.pow(a.unit.dimension, c.n))
    case "convert": {
      const u = unitOf(c.unit)
      kindConvert(a, u)
      return Dimension.equals(u.dimension, a.unit.dimension)
        ? outcome(Quantity.convert(a, u as any), valueOf)
        : "refused"
    }
    case "convertRounded": {
      const u = unitOf(c.unit)
      if (!Dimension.equals(u.dimension, a.unit.dimension)) return "refused"
      return outcome(Quantity.convertRounded(a as any, u as any, { ...stepOf(c), mode: modeOf(c) } as any), valueOf)
    }
    case "divideRounded": {
      // to decimals of the unit given, the dimensionless one when empty, the base unit when none (D55); another
      // dimension refuses first
      if (c.unit === undefined) {
        return outcome(Quantity.divideRounded(a, b, { ...stepOf(c), mode: modeOf(c) } as any), valueOf)
      }
      const u = unitOf(c.unit)
      if (!Dimension.equals(u.dimension, Dimension.divide(a.unit.dimension, b.unit.dimension))) return "refused"
      const r = Quantity.divideRounded(a, b, { ...stepOf(c), mode: modeOf(c), unit: u as any } as any)
      integerHeld(c, a, b, r)
      return outcome(r, valueOf)
    }
    case "compare": {
      // the checked comparisons refuse two dimensions; `Quantity.Order` is a total order over every dimension (to sort
      // a mixed collection), which orders them instead (I17), so it is held to agree with them within one
      const sign = kindHeld(
        c.args,
        a,
        b,
        "compare",
        () => Quantity.isLessThan(a, b as any) ? -1 : Quantity.isGreaterThan(a, b as any) ? 1 : 0
      )
      if (Quantity.Order(a, b) !== sign) throw new Error("Order and the checked comparisons differ")
      schemaCompare(a, b, sign)
      return sign
    }
    case "min": {
      // the combiner is the same function on a collection: equal values, either (they are one value)
      const r = kindHeld(
        c.args,
        a,
        b,
        "min",
        () => sameOutcome([valueOf(Quantity.min(a, b as any)), valueOf(Quantity.makeCombinerMin().combine(a, b))])
      )
      return r
    }
    case "max": {
      const r = kindHeld(
        c.args,
        a,
        b,
        "max",
        () => sameOutcome([valueOf(Quantity.max(a, b as any)), valueOf(Quantity.makeCombinerMax().combine(a, b))])
      )
      return r
    }
    case "ratio":
      return outcome(Quantity.ratio(a, b as any), valueOf)
    case "round": {
      const rounded = outcome(Quantity.round(a, { quantum: b as any, mode: modeOf(c) }), valueOf)
      // floor, ceiling and toward zero are also functions of their own: each answers as round in its mode
      const own = c.mode === "floor" ? Quantity.floor : c.mode === "ceil" ?
        Quantity.ceil :
        c.mode === "to-zero"
        ? Quantity.truncate
        : undefined
      if (own === undefined) return rounded
      const again = outcome(own(a, b as any), valueOf)
      return JSON.stringify(again) === JSON.stringify(rounded) ? rounded : "round-and-its-function-disagree"
    }
    case "allocate": {
      // a ratio written as a string of digits is an integer of any size
      const ratios = (c.ratios as Array<number | string>).map((r) => typeof r === "string" ? BigInt(r) : r)
      return outcome(Quantity.allocate(a, { ratios, quantum: b as any }), (l) => l.map(valueOf))
    }
    case "split":
      return outcome(Quantity.split(a, { parts: c.parts, quantum: b as any }), (l) => l.map(valueOf))
    case "sumAll": {
      if (xs.length === 0) {
        return c.unit === undefined
          ? "out-of-domain"
          : valueOf(Quantity.make(BigDecimal.fromBigInt(0n), unitOf(c.unit)))
      }
      // in the unit asked, when the case gives one
      // the sum reducer: all at once from an array or from any iterable, and one by one from its identity; sumAll
      // is the reducer in the unit of the first term
      const sum = (o: Array<Quantity.Quantity>) => {
        if (c.unit === undefined) return Quantity.sumAll(o as any)
        const R = Quantity.makeReducerSum(unitOf(c.unit) as any)
        const folded = o.reduce((p, x) => R.combine(p, x as any), R.initialValue)
        const all = R.combineAll(o)
        if (JSON.stringify(valueOf(R.combineAll(iterable(o)))) !== JSON.stringify(valueOf(all))) {
          throw new Error("combineAll of an iterable differs from that of an array")
        }
        if (JSON.stringify(valueOf(folded)) !== JSON.stringify(valueOf(all))) {
          throw new Error("combine one by one differs from combineAll")
        }
        return all
      }
      const totals = orders(xs).map((o) => JSON.stringify(valueOf(sum(o))))
      return totals.every((t) => t === totals[0]) ? JSON.parse(totals[0]) : "order-dependent"
    }
    case "sign":
      return Quantity.sign(a)
    case "isZero":
      return Quantity.isZero(a)
    case "isMultipleOf": {
      const r = outcome((Quantity.isMultipleOf as any)(a, b), (r: boolean) => r)
      // a positive quantum named as a step answers the same, as a guard (D85); one not positive is no step at all
      if (typeof r === "boolean") {
        strictEqual((Quantity.isMultipleOf as any)(a, Quantity.step("Q", b as any)), r)
        kindStep(a, b, r)
      } else if (r === "out-of-domain") throws(() => Quantity.step("Q", b as any))
      return r
    }
    case "isPositive":
      return Quantity.isPositive(a)
    case "isNegative":
      return Quantity.isNegative(a)
    case "abs": {
      // |x| = max(x, -x), whatever the unit: the value is the specification's, and the unit is kept
      const r = Quantity.abs(a)
      return sameOutcome([valueOf(r), valueOf((Quantity.max as any)(a, Quantity.negate(a)))])
    }
    case "isLessThan":
      return Quantity.isLessThan(a, b as any)
    case "isLessThanOrEqualTo":
      return Quantity.isLessThanOrEqualTo(a, b as any)
    case "isGreaterThan":
      return Quantity.isGreaterThan(a, b as any)
    case "isGreaterThanOrEqualTo":
      return Quantity.isGreaterThanOrEqualTo(a, b as any)
    case "times": {
      // each kind of factor has its function: an integer literal, a bigint, a decimal, a number known at runtime
      const f = c.factor
      const ways: Array<unknown> = []
      if (typeof f === "number") {
        if (Number.isSafeInteger(f)) {
          ways.push(valueOf((Quantity.times as any)(a, f)))
          kindTimes(a, f)
        } else {
          // the integer function takes safe integers only: any other number is a defect of its caller
          try {
            ;(Quantity.times as any)(a, f)
            throw new Error(`times took ${f}`)
          } catch (e) {
            if (!Quantity.isQuantityError(e)) throw e
          }
        }
        ways.push(outcome(Quantity.timesNumber(a, f), valueOf))
      } else if (/^-?\d+$/.test(f)) {
        ways.push(valueOf(Quantity.timesBigInt(a, BigInt(f))))
        if (Number.isSafeInteger(Number(f))) ways.push(valueOf((Quantity.times as any)(a, Number(f))))
      } else if (/^-?\d+\.\d+$/.test(f)) {
        ways.push(valueOf(Quantity.timesBigDecimal(a, BigDecimal.fromStringUnsafe(f))))
      } else {
        ways.push(outcome(Quantity.timesNumber(a, Number(f)), valueOf))
      }
      return sameOutcome(ways)
    }
    case "ratioRounded": {
      if (!Dimension.equals(a.unit.dimension, b.unit.dimension)) return "refused"
      return outcome(
        Quantity.ratioRounded(a, b as any, { ...numberStepOf(c), mode: modeOf(c) } as any),
        (d) => ({ dimension: "1", value: exact(Quantity.make(d, QuantityUnit.one)) })
      )
    }
    case "remainder": {
      // a convention that is none is a defect of the caller's type, never a reason
      if (c.convention === "euclidean") {
        throws(() => (Quantity.remainder as any)(a, b, { convention: "banker" }), (e) => {
          assertTrue(Quantity.isQuantityError(e))
        })
      }
      const options = c.convention === undefined ? undefined : { convention: c.convention }
      return outcome((Quantity.remainder as any)(a, b, options), valueOf)
    }
    case "divideAndRemainder": {
      const options = c.convention === undefined ? undefined : { convention: c.convention }
      return outcome(
        (Quantity.divideAndRemainder as any)(a, b, options),
        ([q, r]: readonly [bigint, Quantity.Quantity]) => ({ quotient: q.toString(), remainder: valueOf(r) })
      )
    }
    case "decompose":
      return outcome(Quantity.decompose(a as any, (c.units as Array<string>).map(unitOf) as any), valuesOf)
    case "partition":
      return outcome((Quantity.partition as any)(a, { breakpoints: xs.slice(1) }), valuesOf)
    case "prorate":
      return outcome(
        Quantity.prorate(a, { part: scalarOf(c.part), whole: scalarOf(c.whole), quantum: b as any, mode: modeOf(c) }),
        valueOf
      )
    case "clamp":
      return outcome((Quantity.clamp as any)(a, { minimum: b, maximum: xs[2] }), valueOf)
    case "between":
      return Quantity.between(a, { minimum: b as any, maximum: xs[2] as any })
    case "equalsWithin":
      return outcome((Quantity.equalsWithin as any)(a, b, xs[2]), (r: boolean) => r)
    case "equalsWithinRelative":
      // a relation that is none is a defect of the caller's type, never a reason
      if (c.relation === "essentially") {
        throws(() => (Quantity.equalsWithinRelative as any)(a, b, xs[2], "mean"), (e) => {
          assertTrue(Quantity.isQuantityError(e))
        })
      }
      return outcome((Quantity.equalsWithinRelative as any)(a, b, xs[2], c.relation), (r: boolean) => r)
    case "sumByDimension":
      return valuesOf(Quantity.sumByDimension(xs))
    case "product": {
      // the reducer: all at once, from any iterable, and one by one from its identity: one monoid
      const R = Quantity.ReducerMultiply
      const folded = xs.reduce((p, x) => R.combine(p, x), R.initialValue)
      return sameOutcome([valueOf(R.combineAll(xs)), valueOf(R.combineAll(iterable(xs))), valueOf(folded)])
    }
    case "canonical": {
      // the canonical form: the same value, one writing for equal values, and itself again when normalised
      const n = Quantity.normalize(a)
      const again = Quantity.normalize(n)
      if (
        !Quantity.equals(n, a) || !Equal.equals(n, again) || JSON.stringify(valueOf(n)) !== JSON.stringify(valueOf(a))
      ) {
        throw new Error(`normalize changed or did not settle ${String(a)}`)
      }
      return valueOf(n)
    }
    case "compact": {
      // the compact unit of the vocabulary, held by toCompact: the very unit the compact codec writes in, named by
      // it (a codec writes values, not held units: D78); held in it, written alike by a codec naming it
      const held = Quantity.toCompact(a, vocabulary)
      const k = QuantityCodec.encode(a as any, caseCodec("compact", { write: "fraction" }) as any)
      if (!Result.isSuccess(k)) return "refused"
      const token = k.success.slice(k.success.indexOf(" ") + 1)
      const named = QuantityUnit.parse(token, vocabulary)
      if (!Result.isSuccess(named) || !QuantityUnit.Equivalence(named.success, held.unit)) return "ways-disagree"
      const t = writtenIn(held, token)
      return t === "refused" ? t : sameOutcome([t, { text: k.success }])
    }
    case "roundTrip": {
      // written by the codec, then read by it: the same value, or refused
      if (codecs.get(c.codec) === undefined) throw new Error(`no codec ${c.codec}`)
      // an observer (the specification's outcome is the value, a refusal allowed), writing as the codec or the case
      // states (D81); one stating neither writes nothing, as the library decides: no encoder is made of it
      if (statedWrite(c.codec, c.options) === undefined) {
        return Result.isSuccess(QuantityCodec.make(codecs.get(c.codec)! as any, {}))
          ? "an encoder made of a codec stating no write"
          : "malformed"
      }
      const codec = caseCodec(c.codec, c.options)
      const t = QuantityCodec.encode(a as any, codec as any)
      if (Result.isFailure(t)) return "refused"
      const back = QuantityCodec.decode(t.success, codec as any)
      if (Result.isFailure(back) || !Quantity.equals(back.success as any, a as any)) return "refused"
      return valueOf(back.success as Quantity.Quantity)
    }
  }
  throw new Error(`${c.op}: unknown operation`)
}

const outcomeOf = (c: any): unknown => {
  origin = "library"
  try {
    return operate(c)
  } catch (e) {
    if (e instanceof Early) {
      origin = "runner:" + String(e.outcome).slice(0, 20)
      return e.outcome
    }
    // a total operation (sum, subtract, …) past this module's bounds throws QuantityError naming the bound: its
    // out-of-range; any other error is a disagreement
    // quantities of two dimensions: the library refuses them by throwing, the specification's refused
    if (Quantity.isQuantityError(e) && /^(dimension|kind) mismatch/.test(e.message)) {
      origin = "library:mismatch"
      return "refused"
    }
    // a bound names itself by its reason
    if (Quantity.isQuantityError(e) && e.reason === "out-of-range") {
      origin = "runner:thrown-bound"
      return "out-of-range"
    }
    return `threw ${e instanceof Error ? e.message : String(e)}`
  }
}

// The library's answer to each case, by its about, kept by the agreement test for the properties
const answers = new Map<string, { readonly group: string | undefined; readonly got: unknown }>()

// One after another: the agreement test runs 44,000 cases, and the properties read its answers; a timeout that fits
// a slow CI runner
describe("Quantity against its quantity-spec suite", { concurrent: false, timeout: 300_000 }, () => {
  it("ships the specification's SI vocabulary, generated from it (scripts/quantity/generate.ts)", () => {
    // fails, naming the fix (pnpm quantity-codegen), while src/QuantitySI.ts differs from the generator's output
    execFileSync(process.execPath, [
      fileURLToPath(new URL("../scripts/quantity/generate.ts", import.meta.url)),
      "--check"
    ])
  })

  it("runs the pinned release of the suite (scripts/quantity/vendor.ts)", () => {
    const pin = json("pin.json")
    strictEqual(profile.spec, pin.version)
    strictEqual(profile.profile, `urn:quantity-spec:profile:${pin.profile}:${pin.version}`)
    const sha = createHash("sha256").update(gunzipSync(readFileSync(join(root, `${pin.profile}.jsonl.gz`)))).digest(
      "hex"
    )
    strictEqual(sha, pin.sha256)
  })

  it("has this module's scales as the specification's point units", () => {
    for (const [u, e] of Object.entries<any>(json("spec/vocabulary/points.json").points)) {
      const scale = scales.get(u)
      assertTrue(scale !== undefined)
      const ratio = (t: string) => {
        const [p, q] = t.split("/")
        return fraction(
          BigInt(p.replace(".", "")) * 1n,
          q === undefined ? 10n ** BigInt((p.split(".")[1] ?? "").length) : BigInt(q)
        )
      }
      deepStrictEqual(exact(Quantity.make(BigDecimal.fromBigInt(1n), scale!.unit)), ratio(e.factor))
      deepStrictEqual(exact(scale!.origin), ratio(e.origin))
      // the lowest point, absolute zero for temperatures (D52, D61)
      deepStrictEqual(
        scale!.lowest === undefined ? undefined : exact(scale!.lowest),
        e.lowest === undefined ? undefined : ratio(e.lowest)
      )
      // a scale is known as one, and prints, inspects and serialises as its symbol
      assertTrue(QuantityPoint.isScale(scale) && !QuantityPoint.isScale(scale!.origin))
      strictEqual(scale!.pipe(String), `Scale(${u})`)
      const written = {
        _id: "Scale",
        symbol: u,
        unit: QuantityUnit.format(scale!.unit),
        origin: Quantity.format(scale!.origin)
      }
      deepStrictEqual(JSON.parse(JSON.stringify(scale)), written)
      strictEqual(inspect(scale), inspect(written))
    }
  })

  it("computes the catalogue's probes: exactly its names, its vectors, and each planted error moves its probe", () => {
    const catalogue = JSON.parse(readFileSync(join(root, "spec", "probes.json"), "utf8"))
    deepStrictEqual([...implemented].sort(), catalogue.probes.map((p: { name: string }) => p.name).sort())
    const rat = (t: string): Held => {
      const [n, d = "1"] = t.split("/")
      const a = BigInt(n)
      return { sign: a < 0n ? -1 : 1, digits: a < 0n ? -a : a, e: 0n, f: 1n, h: BigInt(d) }
    }
    const primes = catalogue.vectors.primes.map(BigInt)
    for (const v of catalogue.vectors.values) {
      deepStrictEqual(canonical(probesOf(rat(v.value), primes)), canonical(v.probes))
    }
    for (const p of catalogue.probes) {
      for (const t of catalogue.references) {
        const v = rat(t)
        const before = probesOf(v, primes)
        const n = BigInt(v.sign) * v.digits
        let changed: Held
        if (p.planted.negate) changed = { ...v, sign: v.sign === 1 ? -1 : 1 }
        else if (p.planted.times !== undefined) {
          const r = rat(p.planted.times)
          changed = { ...v, digits: v.digits * r.digits, h: v.h * r.h }
        } else {
          // plus 10^(order + k)
          const k = BigInt(before.order as string) + BigInt(p.planted.plusAtOrder)
          const [num, den] = k >= 0n ? [n + 10n ** k * v.h, v.h] : [n * 10n ** -k + v.h, v.h * 10n ** -k]
          changed = { sign: num < 0n ? -1 : 1, digits: num < 0n ? -num : num, e: 0n, f: 1n, h: den }
        }
        assertTrue(canonical(probesOf(changed, primes)[p.name]) !== canonical(before[p.name]), `${p.name} on ${t}`)
      }
    }
  })

  // QUANTITY_SPEC_PROFILE=<file>: each case timed, warm, then written per operation, slowest cases first
  const profiling = process.env.QUANTITY_SPEC_PROFILE
  const timings: Array<{ readonly key: string; readonly about: string; readonly ns: number }> = []
  const profileCase = (c: any) => {
    for (let i = 0; i < 3; i++) {
      held = undefined
      outcomeOf(c)
    }
    const runs = 10
    const t0 = performance.now()
    for (let i = 0; i < runs; i++) {
      held = undefined
      outcomeOf(c)
    }
    const key = `${c.op}${c.codec === undefined ? "" : ` ${c.codec}`}`
    timings.push({ key, about: c.about, ns: (performance.now() - t0) / runs * 1e6 })
  }
  afterAll(() => {
    if (profiling === undefined) return
    const byKey = new Map<string, Array<(typeof timings)[number]>>()
    for (const t of timings) byKey.set(t.key, [...(byKey.get(t.key) ?? []), t])
    const rows = [...byKey].map(([key, ts]) => {
      const sorted = ts.map((t) => t.ns).sort((x, y) => x - y)
      const slowest = [...ts].sort((x, y) => y.ns - x.ns).slice(0, 3)
      return {
        key,
        n: ts.length,
        median: Math.round(sorted[sorted.length >> 1]),
        max: Math.round(sorted[sorted.length - 1]),
        total: Math.round(sorted.reduce((x, y) => x + y, 0)),
        slowest: slowest.map((t) => `${Math.round(t.ns)} ${t.about}`)
      }
    }).sort((x, y) => y.total - x.total)
    writeFileSync(profiling, JSON.stringify(rows, null, 1))
  })

  it("agrees with every case but the triaged disagreements", () => {
    const lines = gunzipSync(readFileSync(join(root, "quantity-ts.jsonl.gz"))).toString("utf8").split("\n")
      .filter((l) => l !== "")
    const found: Array<string> = []
    const audit = new Map<string, number>()
    const detail: Array<string> = []
    for (const line of lines) {
      const c = JSON.parse(line)
      held = undefined
      const got = outcomeOf(c)
      if (profiling !== undefined) profileCase(c)
      answers.set(c.about, { group: c.group, got })
      reread(c, got)
      const accepted = [c.expect, ...declared.flatMap((l) => c.levels?.[l] === undefined ? [] : [c.levels[l]])]
      const same = (x: unknown) => JSON.stringify(x) === JSON.stringify(got)
      const refusable = c.refusable === true && got === "refused"
      const limit = c.expect === "value-or-out-of-range" && limitHolds(c, got)
      if (process.env.QUANTITY_SPEC_AUDIT) {
        const how = same(c.expect)
          ? "expect"
          : accepted.some(same)
          ? "level"
          : refusable
          ? "refusable"
          : limit
          ? `limit:${
            got === "out-of-range"
              ? "out-of-range"
              : c.limit?.far !== undefined
              ? "far"
              : c.limit?.probes !== undefined
              ? "probes"
              : "exact"
          }`
          : "disagree"
        audit.set(`${how} ${origin}`, (audit.get(`${how} ${origin}`) ?? 0) + 1)
        if (how === "level") {
          const l = declared.find((l) => c.levels?.[l] !== undefined && same(c.levels[l]))
          audit.set(
            `  via ${l} -> ${JSON.stringify(got).slice(0, 20)}`,
            (audit.get(`  via ${l} -> ${JSON.stringify(got).slice(0, 20)}`) ?? 0) + 1
          )
        }
      }
      if (!accepted.some(same) && !refusable && !limit) {
        found.push(c.about)
        detail.push(`${c.about}: got ${JSON.stringify(got)}, want ${JSON.stringify(c.expect)}`)
      }
    }
    const listed = readFileSync(join(root, "disagreements.txt"), "utf8").split("\n")
      .filter((l) => l !== "" && !l.startsWith("#"))
    if (process.env.QUANTITY_SPEC_REPORT) {
      writeFileSync(process.env.QUANTITY_SPEC_REPORT, detail.join("\n") + "\n")
    }
    if (process.env.QUANTITY_SPEC_AUDIT) {
      writeFileSync(
        process.env.QUANTITY_SPEC_AUDIT,
        [...audit].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${k}`).join("\n") + "\n"
      )
    }
    assertTrue(lines.length > 0)
    // the family integer-quotients (D92): 12 dividends × 3 divisors × 11 modes, each held to divideIntegers
    assertTrue(integersHeld >= 396, `${integersHeld} integer quotients held to divideIntegers`)
    deepStrictEqual({
      new: detail.filter((_, i) => !listed.includes(found[i])),
      fixed: listed.filter((a) => !found.includes(a))
    }, { new: [], fixed: [] })
  })

  // Not the specification's: its reasons are normative, its messages free. The library's own promise, on its cases
  it("tells each refusal's reason in its message, with the option that reads the text", () => {
    deepStrictEqual(refusals.violations, [])
    assertTrue(refusals.support > 1000, `${refusals.support} refusals told`)
  })

  it("is held to every property of the specification (spec/properties.json)", () => {
    // How the library is held to each property the release states; a property it adds fails here until decided
    const held: Record<string, string> = {
      groups: "below, on the library's own answers; and QuantityLaws, equal operands give equal results",
      observers:
        "below: Equal, Hash, Equivalence and Order of quantities and of dimensions, on the suite's comparisons",
      affine: "QuantityPoint: points do not add, scale, or mix with quantities",
      holdable: "a property of the suite's outcomes, which the library's answers equal exactly",
      kinds:
        "a property of the suite's outcomes, which the library's answers equal exactly: units name kinds (QuantityUnit.withKind, the codec's withKinds), and the operations of one kind refuse two",
      "kinds-adopt":
        "a property of the suite's outcomes, which the library's answers equal exactly: a unit naming no kind takes the other's",
      "merges-commute":
        "a property of the suite's outcomes (each merge in both orders), which the library's answers equal exactly",
      "texts-reread": "below: each text the library writes, read back by a codec or QuantityPoint.parse, to its value",
      "level-direction": "a property of the suite's outcomes, which the library's answers equal exactly",
      "profile-levels": "a property of the profile, quantity-ts, checked by the specification's generator",
      "unsupported-first": "a property of the suite's outcomes, which the library's answers equal exactly",
      "readings-named":
        "each read case's outcome, the library's value or QuantityError.reason, equal to the specification's exactly",
      "encodings-reread":
        "below: each text an encode case writes, read back by its codec to the value and written again the same",
      "entries-agree":
        "the adapters: each case through Schema, the writers compiled, installed, derived, redeclared and laddered, the throwing forms, Duration and the host's printed and serialised forms"
    }
    deepStrictEqual(Object.keys(json("spec/properties.json").properties).sort(), Object.keys(held).sort())
    // texts-reread: what the library writes, it reads back to the same value
    deepStrictEqual(rereads.violations, [])
    assertTrue(rereads.support > 500, `${rereads.support} texts read back`)
    // encodings-reread: what a codec writes, it reads back and writes again the same
    deepStrictEqual(encodings.violations, [])
    deepStrictEqual(compilations.violations, [])
    deepStrictEqual(runnerChecks.violations.slice(0, 20), [])
    // entries-agree: every entry point was held to the cases
    assertTrue(runnerChecks.support > 10000, `${runnerChecks.support} runner checks`)
    assertTrue(compilations.support > 1000, `${compilations.support} compiled writings`)
    assertTrue(encodings.support > 1000, `${encodings.support} encodings read back`)
    // groups: every writing of a case's value is answered as the case is, or with a reason
    assertTrue(answers.size > 0)
    const differ: Array<string> = []
    let compared = 0
    for (const [about, { group, got }] of answers) {
      if (group === undefined || typeof got === "string") continue
      compared++
      const h = answers.get(group)
      if (h === undefined || JSON.stringify(h.got) !== JSON.stringify(got)) differ.push(about)
    }
    deepStrictEqual(differ, [])
    // a check that examines nothing is drift
    assertTrue(compared > 10000, `${compared} writings compared`)
    // observers: on the quantities of the suite's comparisons, equality, hash, equivalence and order agree with the
    // values; across dimensions nothing is equal and the order is still antisymmetric; on their dimensions, the order of
    // dimensions is a total order whose ties are equality
    const broken: Array<string> = []
    const dimensions = new Map<string, Dimension.Dimension>()
    let pairs = 0
    let points = 0
    for (const line of gunzipSync(readFileSync(join(root, "quantity-ts.jsonl.gz"))).toString("utf8").split("\n")) {
      if (line === "" || !line.includes("\"op\":\"compare\"")) continue
      const c = JSON.parse(line)
      // the outcome the library is held to: at a level it declares, that level's (kinds are one at dimensions-only)
      const want = declared.reduce((w: unknown, l) => c.levels?.[l] ?? w, c.expect)
      if (c.op !== "compare" || !(typeof want === "number" || want === "refused")) continue
      if (pointSymbol(c.args[0]) !== undefined && pointSymbol(c.args[1]) !== undefined) {
        // points: equal exactly when the same point, whatever the scale; never equal to a quantity
        let p: Term
        let q: Term
        try {
          p = termOf(c.args[0])
          q = termOf(c.args[1])
        } catch {
          continue
        }
        if (!("point" in p) || !("point" in q)) continue
        points++
        const equal = want === 0
        if (Equal.equals(p.point, q.point) !== equal || QuantityPoint.Equivalence(p.point, q.point) !== equal) {
          broken.push(`${c.about}: point equality`)
        }
        if (equal && Hash.hash(p.point) !== Hash.hash(q.point)) broken.push(`${c.about}: equal points hash differently`)
        const o = QuantityPoint.Order(p.point, q.point)
        if (o !== -QuantityPoint.Order(q.point, p.point) || (o === 0) !== equal) {
          broken.push(`${c.about}: point order not antisymmetric`)
        }
        const absolute = QuantityPoint.absolute(p.point)
        if (!QuantityPoint.isPoint(p.point) || QuantityPoint.isPoint(absolute) || Equal.equals(p.point, absolute)) {
          broken.push(`${c.about}: a point taken for a quantity`)
        }
        continue
      }
      let a: Quantity.Quantity
      let b: Quantity.Quantity
      try {
        a = argOf(c.args[0])
        b = argOf(c.args[1])
      } catch {
        continue
      }
      // two kinds of one dimension: refused by the comparisons, equal or not by their values (observers: equality is
      // the values', within a dimension), which the refusal does not tell
      if (want === "refused" && Dimension.equals(a.unit.dimension, b.unit.dimension)) continue
      pairs++
      for (const x of [a, b]) dimensions.set(Dimension.format(x.unit.dimension), x.unit.dimension)
      const equal = want === 0
      if (Equal.equals(a, b) !== equal || Quantity.Equivalence(a, b) !== equal) broken.push(`${c.about}: equality`)
      if (equal && Hash.hash(a) !== Hash.hash(b)) broken.push(`${c.about}: equal values hash differently`)
      const o = Quantity.Order(a, b)
      if (o !== -Quantity.Order(b, a) || (o === 0) !== equal) broken.push(`${c.about}: order not antisymmetric`)
      if (typeof want === "number" && o !== want) broken.push(`${c.about}: order ${o}, compare ${want}`)
    }
    const ds = [...dimensions.values()]
    for (const x of ds) {
      for (const y of ds) {
        const o = Dimension.Order(x, y)
        if (o !== -Dimension.Order(y, x)) {
          broken.push(`dimensions ${Dimension.format(x)}, ${Dimension.format(y)}: antisymmetry`)
        }
        if ((o === 0) !== Equal.equals(x, y) || (o === 0) !== Dimension.Equivalence(x, y)) {
          broken.push(`dimensions ${Dimension.format(x)}, ${Dimension.format(y)}: ties are not equality`)
        }
        for (const z of ds) {
          if (o <= 0 && Dimension.Order(y, z) <= 0 && Dimension.Order(x, z) > 0) {
            broken.push(
              `dimensions ${Dimension.format(x)}, ${Dimension.format(y)}, ${Dimension.format(z)}: transitivity`
            )
          }
        }
      }
    }
    deepStrictEqual(broken.slice(0, 10), [])
    assertTrue(
      pairs > 1000 && ds.length > 5 && points > 5,
      `${pairs} comparisons, ${points} of points, ${ds.length} dimensions`
    )
  })
})
