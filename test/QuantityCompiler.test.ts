import { describe, it } from "@effect/vitest"
import { assertTrue, strictEqual } from "@effect/vitest/utils"
import { Dimension, Quantity, QuantityCodec, QuantityCompiler, QuantityUnit } from "@lescommitters/effect-quantity"
import { BigDecimal, Result } from "effect"
import * as fc from "fast-check"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const V = QuantityCodec.vocabulary({ EUR: { "€": 0, "k€": 3 }, m: {}, s: {}, "1": { "%": -2 } })
const EUR = Dimension.make("EUR")
const runs = { numRuns: Number(process.env.QUANTITY_RUNS ?? 2000) }

const options = fc.record({
  decimal: fc.constantFrom(".", ","),
  group: fc.constantFrom("", " ", " ", ".", ",", "'"),
  space: fc.constantFrom(" ", "", " "),
  unit: fc.constantFrom("base", { EUR: "k€" }),
  write: fc.oneof(
    fc.constant("fraction" as const),
    fc.record({
      scale: fc.integer({ min: 0, max: 6 }),
      mode: fc.constantFrom("half-even", "floor", "ceil", "half-from-zero", "to-zero"),
      minimum: fc.option(fc.integer({ min: 0, max: 3 }), { nil: undefined })
    }).filter((p) => p.minimum === undefined || p.minimum <= p.scale)
  )
}).filter((o) => o.group !== o.decimal) as fc.Arbitrary<QuantityCodec.CodecOptions>

const quantity = fc.record({
  digits: fc.oneof(
    fc.bigInt({ min: -(10n ** 12n), max: 10n ** 12n }),
    fc.bigInt({ min: -(2n ** 80n), max: 2n ** 80n }),
    fc.constantFrom(0n, 1n, -1n, 999n, 1000n, -1000n)
  ),
  scale: fc.integer({ min: -8, max: 8 }),
  unit: fc.constantFrom(0, 3, 0)
}).map(({ digits, scale, unit }) => Quantity.make(BigDecimal.make(digits, scale), QuantityUnit.make(EUR, unit)))

const write = (q: Quantity.Quantity, v: QuantityCodec.Codec) => Result.getOrThrow(QuantityCodec.encode(q, v))

describe("Quantity compiled profiles", () => {
  it("write exactly what interpreted profiles write", () => {
    fc.assert(
      fc.property(options, fc.array(quantity, { minLength: 1, maxLength: 8 }), (o, qs) => {
        const interpreted = QuantityCodec.codec(V, o as any)
        const compiled = QuantityCodec.codec(V, o as any)
        QuantityCompiler.compile(compiled)
        for (const q of qs) strictEqual(write(q, compiled), write(q, interpreted))
      }),
      runs
    )
  })

  it("installs ahead-of-time modules that write the same", async () => {
    const profiles = [
      QuantityCodec.codec(V, { ...QuantityCodec.notations.fr, write: { scale: 2, mode: "half-even" } }),
      QuantityCodec.codec(V, { write: "fraction", unit: "compact" }),
      QuantityCodec.codec(V, { ...QuantityCodec.notations.en, write: "fraction" })
    ]
    const twins = [
      QuantityCodec.codec(V, { ...QuantityCodec.notations.fr, write: { scale: 2, mode: "half-even" } }),
      QuantityCodec.codec(V, { write: "fraction", unit: "compact" }),
      QuantityCodec.codec(V, { ...QuantityCodec.notations.en, write: "fraction" })
    ]
    const source = QuantityCompiler.compileModule(profiles)
    assertTrue(!source.includes("eval") && !source.includes("Function("), "no dynamic code in the module")
    const directory = mkdtempSync(fileURLToPath(new URL("../.quantity-aot-test-", import.meta.url)))
    try {
      const file = join(directory, "profiles.mjs")
      writeFileSync(file, source)
      const module = await import(/* @vite-ignore */ `${pathToFileURL(file).href}?t=${Date.now()}`)
      module.install(profiles)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
    for (const q of [QuantityCodec.decodeUnsafe("1234.567 €", V), QuantityCodec.decodeUnsafe("-0.5 k€", V)]) {
      for (let i = 0; i < profiles.length; i++) strictEqual(write(q, profiles[i]), write(q, twins[i]))
    }
  })

  it("refuses an install that does not match the module", () => {
    const source = QuantityCompiler.compileModule([
      QuantityCodec.codec(V, { ...QuantityCodec.notations.de, write: "fraction" })
    ])
    assertTrue(source.length > 0)
    // never throws: the wrong number of profiles is a failure
    assertTrue(Result.isFailure(QuantityCompiler.installCompiled([], [undefined], [])))
  })

  it("keeps Indian grouping interpreted", () => {
    const p = QuantityCodec.codec(V, { ...QuantityCodec.notations.in, write: "fraction" })
    QuantityCompiler.compile(p)
    strictEqual(write(QuantityCodec.decodeUnsafe("1234567.5 €", V), p), "12,34,567.5 €")
  })

  it("keeps interpreting where dynamic code is refused", () => {
    const original = globalThis.Function
    const p = QuantityCodec.codec(V, { ...QuantityCodec.notations.fr, write: "fraction" })
    try {
      ;(globalThis as any).Function = function() {
        throw new EvalError("refused by policy")
      }
      QuantityCompiler.compile(p)
    } finally {
      ;(globalThis as any).Function = original
    }
    strictEqual(write(QuantityCodec.decodeUnsafe("1234.5 €", V), p), "1 234,5 €")
  })
})

describe("Quantity compiled writers, installed", () => {
  // A generated writer is named `write`: a source that does not compile would leave the interpreted one silently
  it("installs generated code for the options it covers", () => {
    for (
      const options of [
        { write: "fraction" },
        { decimal: ",", group: ".", write: "fraction" },
        { ...QuantityCodec.notations.fr, write: { scale: 2, mode: "half-even" } },
        { group: ",", write: { scale: 3, minimum: 1, mode: "floor" } },
        { unit: "base", write: "fraction" }
      ] as const
    ) {
      const codec = QuantityCodec.codec(V, options as any)
      QuantityCompiler.compile(codec)
      strictEqual((codec as any).writer?.name, "write", JSON.stringify(options))
    }
  })
})
