import { describe, it } from "@effect/vitest"
import { assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils"
import { Quantity, QuantityCodec, QuantityUnit } from "@lescommitters/effect-quantity"

const names = (module: object): Array<string> => Object.keys(module).sort()

// Values of the unit API, by the name they have in QuantityUnit and the one they had in Quantity (0.3)
const unitMoves: ReadonlyArray<readonly [string, string]> = [
  ["make", "makeUnit"],
  ["define", "defineUnit"],
  ["multiply", "multiplyUnit"],
  ["divide", "divideUnit"],
  ["pow", "powUnit"],
  ["invert", "invertUnit"],
  ["format", "formatUnit"],
  ["refine", "refineUnit"],
  ["parse", "parseUnit"],
  ["parseUnsafe", "parseUnitUnsafe"],
  ["Equivalence", "UnitEquivalence"],
  ["isUnit", "isUnit"],
  ["one", "one"],
  ["toExponent", "toScale"]
]

// Values of the codec API: the same names, but `make` was `makeCodec`
const codecMoves: ReadonlyArray<readonly [string, string]> = [
  "codec",
  "decoder",
  "encoder",
  "notations",
  "readings",
  "decode",
  "decodeUnsafe",
  "encode",
  "isVocabulary",
  "makeVocabulary",
  "merge",
  "vocabulary"
].map((name) => [name, name] as const).concat([["make", "makeCodec"]])

describe("the modules of 0.5", () => {
  it("QuantityUnit exports the unit API with bare verbs", () => {
    // and what 0.7 added: a unit naming a kind
    deepStrictEqual(names(QuantityUnit), [...unitMoves.map(([name]) => name), "withKind"].sort())
  })

  it("QuantityCodec exports the vocabularies, codecs and notations", () => {
    // and what 0.7 added: unit texts naming kinds
    deepStrictEqual(names(QuantityCodec), [...codecMoves.map(([name]) => name), "withKinds"].sort())
  })

  it("no moved name stays in Quantity: the aliases deprecated in 0.4 are gone", () => {
    for (const [, old] of [...unitMoves, ...codecMoves]) assertTrue(!(old in Quantity), old)
  })

  it("Quantity keeps its own make, multiply, divide, format, refine and Equivalence, on quantities", () => {
    assertTrue(Quantity.make !== (QuantityUnit.make as unknown))
    assertTrue(Quantity.multiply !== (QuantityUnit.multiply as unknown))
    assertTrue(Quantity.divide !== (QuantityUnit.divide as unknown))
    assertTrue(Quantity.format !== (QuantityUnit.format as unknown))
    assertTrue(Quantity.refine !== (QuantityUnit.refine as unknown))
    assertTrue(Quantity.Equivalence !== (QuantityUnit.Equivalence as unknown))
  })

  it("the new modules export no internal helper", () => {
    for (const name of ["canonicalAmount", "compilerAccess", "uncheckedUnit$", "UnitImpl$"]) {
      assertTrue(!(name in QuantityUnit) && !(name in QuantityCodec), name)
    }
  })

  it("a unit's power of ten is its exponent, its deprecated name scale gone", () => {
    const k = QuantityUnit.make(QuantityUnit.one.dimension, 3)
    strictEqual(k.exponent, 3)
    assertTrue(!("scale" in k))
    strictEqual(QuantityUnit.toExponent(3) as unknown, 3)
    strictEqual(QuantityUnit.one.exponent, 0)
  })
})
