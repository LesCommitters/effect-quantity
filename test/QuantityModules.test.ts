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

describe("the modules of 0.4", () => {
  it("QuantityUnit exports the unit API with bare verbs", () => {
    deepStrictEqual(names(QuantityUnit), unitMoves.map(([name]) => name).sort())
  })

  it("QuantityCodec exports the vocabularies, codecs and notations", () => {
    deepStrictEqual(names(QuantityCodec), codecMoves.map(([name]) => name).sort())
  })

  it("every moved name stays in Quantity as the same binding", () => {
    for (const [name, old] of unitMoves) strictEqual((Quantity as any)[old], (QuantityUnit as any)[name], old)
    for (const [name, old] of codecMoves) strictEqual((Quantity as any)[old], (QuantityCodec as any)[name], old)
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

  it("a unit's power of ten is its exponent; scale stays as its deprecated name", () => {
    const k = QuantityUnit.make(QuantityUnit.one.dimension, 3)
    strictEqual(k.exponent, 3)
    strictEqual(k.scale, 3)
    strictEqual(QuantityUnit.toExponent(3) as unknown, 3)
    strictEqual(QuantityUnit.one.exponent, 0)
  })
})
