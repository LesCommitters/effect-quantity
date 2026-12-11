// Generates the vocabulary of src/QuantitySI.ts from the SI vocabulary of the quantity-spec release vendored in
// test/fixtures/quantity-spec (spec/vocabulary/si.json), so that the module ships the specification's SI and cannot
// drift from it: test/QuantitySpec.test.ts fails while the generated block differs from this output.
//
//   node packages/effect/scripts/quantity/generate.ts        writes the block
//   node packages/effect/scripts/quantity/generate.ts --check fails if it is stale
import { readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const pkg = join(dirname(fileURLToPath(import.meta.url)), "..", "..")
export const siPath = join(pkg, "test", "fixtures", "quantity-spec", "spec", "vocabulary", "si.json")
export const kindsPath = join(pkg, "test", "fixtures", "quantity-spec", "spec", "vocabulary", "kinds.json")
export const targetPath = join(pkg, "src", "QuantitySI.ts")
export const begin = "  // generated from the quantity-spec SI vocabulary (scripts/quantity/generate.ts): do not edit"
export const end = "  // end of the generated vocabulary"
export const kindsBegin = "  // generated from the quantity-spec kinds (scripts/quantity/generate.ts): do not edit"
export const kindsEnd = "  // end of the generated kinds"
// The symbols listed in the documentation of `units`, by dimension
export const symbolsBegin = " * **Symbols** by dimension, besides the dimension written as a unit (`m`, `m^2`):"
export const symbolsEnd = " * (generated from the vocabulary by scripts/quantity/generate.ts)"

const key = (k: string): string => /^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)
const factor = (f: number | string): string => typeof f === "number" ? String(f) : JSON.stringify(f)

/**
 * The vocabulary's entries, one dimension each, as the module writes them: the specification's units in its order,
 * but its symbols written as products (`N·m`), which are not symbols here.
 */
export interface SpecVocabulary {
  readonly vocabulary: ReadonlyArray<
    { readonly dimension: string; readonly units: ReadonlyArray<readonly [string, number | string]> }
  >
}

export const vocabularySource = (si: SpecVocabulary): string => {
  const lines: Array<string> = []
  for (const { dimension, units } of si.vocabulary) {
    const entries = units.filter(([symbol]) => !symbol.includes("·")).map(([s, f]) => `${key(s)}: ${factor(f)}`)
    if (entries.length === 0) continue
    const one = `  ${key(dimension)}: { ${entries.join(", ")} },`
    if (one.length <= 120) lines.push(one)
    else {lines.push(
        `  ${key(dimension)}: {`,
        ...entries.map((e, i) => `    ${e}${i < entries.length - 1 ? "," : ""}`),
        "  },"
      )}
  }
  // no trailing comma after the last dimension
  lines[lines.length - 1] = lines[lines.length - 1].replace(/,$/, "")
  return [begin, ...lines, end].join("\n")
}

/** The specification's kinds, each a list of unit texts (spec/vocabulary/kinds.json). */
export interface SpecKinds {
  readonly kinds: { readonly [kind: string]: ReadonlyArray<string> }
}

// The units the vocabulary reads: its symbols, its base dimensions, and products of them (`N·m`)
const readable = (si: SpecVocabulary): (text: string) => boolean => {
  const tokens = new Set<string>()
  for (const { dimension, units } of si.vocabulary) {
    if (/^[^·^\d-]+$/.test(dimension)) tokens.add(dimension)
    for (const [symbol] of units) if (!symbol.includes("·")) tokens.add(symbol)
  }
  return (text) => text.split("·").every((factor) => tokens.has(factor))
}

/** The kinds the vocabulary names, by the texts naming them that it reads. */
export const kindsSource = (si: SpecVocabulary, kinds: SpecKinds): string => {
  const reads = readable(si)
  const lines = Object.entries(kinds.kinds).flatMap(([kind, texts]) =>
    texts.filter(reads).map((text) => `  ${key(text)}: ${JSON.stringify(kind)},`)
  )
  lines[lines.length - 1] = lines[lines.length - 1].replace(/,$/, "")
  return [kindsBegin, ...lines, kindsEnd].join("\n")
}

export const symbolsSource = (si: SpecVocabulary): string => {
  const lines = si.vocabulary.flatMap(({ dimension, units }) => {
    const symbols = units.filter(([symbol]) => !symbol.includes("·")).map(([s]) => `\`${s}\``)
    return symbols.length === 0 ? [] : [` * - \`${dimension}\`: ${symbols.join(", ")}`]
  })
  return [symbolsBegin, " *", ...lines, " *", symbolsEnd].join("\n")
}

// Replaces the text from `from` through `to` with `by`
const replaced = (source: string, from: string, to: string, by: string): string => {
  const i = source.indexOf(from)
  const j = source.indexOf(to, i)
  if (i < 0 || j < i) throw new Error(`${targetPath}: no generated block ${JSON.stringify(from)}`)
  return source.slice(0, i) + by + source.slice(j + to.length)
}

/** The source of src/QuantitySI.ts with its generated blocks replaced. */
export const generated = (source: string, si: SpecVocabulary, kinds: SpecKinds): string =>
  replaced(
    replaced(replaced(source, begin, end, vocabularySource(si)), symbolsBegin, symbolsEnd, symbolsSource(si)),
    kindsBegin,
    kindsEnd,
    kindsSource(si, kinds)
  )

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const source = readFileSync(targetPath, "utf8")
  const next = generated(source, JSON.parse(readFileSync(siPath, "utf8")), JSON.parse(readFileSync(kindsPath, "utf8")))
  if (process.argv.includes("--check")) {
    if (next !== source) {
      console.error("src/QuantitySI.ts: the SI vocabulary is stale: run pnpm quantity-codegen")
      process.exit(1)
    }
  } else if (next !== source) writeFileSync(targetPath, next)
}
