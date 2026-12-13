import { describe, it } from "@effect/vitest"
import { assertFalse, assertTrue, strictEqual, throws } from "@effect/vitest/utils"
import { Dimension, Quantity, QuantityKind, QuantitySchema, QuantityUnit } from "@lescommitters/effect-quantity"
import { BigDecimal, Equal, Exit, Hash, pipe, Schema } from "effect"

const euro = QuantityUnit.make(Dimension.make("EUR"))
const kiloEuro = QuantityUnit.make(Dimension.make("EUR"), 3)
const second = QuantityUnit.make(Dimension.make("s"))
const at = (amount: string) => Quantity.make(BigDecimal.fromStringUnsafe(amount), euro)
const Cent = Quantity.step("Cent", at("0.01"))

const Net = QuantityKind.make("NetPrice", euro)
const Gross = QuantityKind.make("GrossPrice", euro)
const Priced = QuantityKind.make("Priced", euro, { step: Cent })

// The same value, of the kind named (none: of no kind)
const same = (a: unknown, b: Quantity.Quantity, kind?: string) => {
  if (!Quantity.isQuantity(a)) throw new Error(`no quantity: ${String(a)}`)
  assertTrue(Equal.equals(a, b), `${a} ≠ ${b}`)
  strictEqual(a.unit.kind, kind)
}

describe("a kind", () => {
  it("is named, and reads bare amounts in its unit, which names it", () => {
    strictEqual(Net.name, "NetPrice")
    strictEqual(Net.unit.kind, "NetPrice")
    assertTrue(Equal.equals(Net.unit, QuantityUnit.withKind(euro, "NetPrice")))
    strictEqual(Net.step, undefined)
    strictEqual(Priced.step, Cent)
    same(Net("1200"), at("1200"), "NetPrice")
    same(Net("1.2", kiloEuro), at("1200"), "NetPrice")
    same(Net(12n), at("12"), "NetPrice")
    same(Net(BigDecimal.fromStringUnsafe("0.5")), at("0.5"), "NetPrice")
  })
  it("throws on text that is no amount, and on amounts off its step: a mistake in the program", () => {
    throws(() => Net("12,00"))
    throws(() => Net(12 as any))
    throws(() => Priced("0.005"))
  })
  it("checks a quantity of its dimension, of no kind or its own: a value of it, or inexact off its step", () => {
    same(Net.check(at("5")), at("5"), "NetPrice")
    const net = Net("5")
    strictEqual(Net.check(net), net)
    throws(() => Net.check(Quantity.make(BigDecimal.fromBigInt(1n), second) as any))
    strictEqual(Priced.check(at("0.001")), "inexact")
    same(Priced.check(at("0.10")), at("0.10"), "Priced")
    same(pipe(at("7"), Net.check, QuantityKind.forget), at("7"))
  })
  it("refuses in its check a value of another kind: crossing kinds forgets the kind first", () => {
    throws(() => Gross.check(Net("1") as any))
    same(Gross.check(QuantityKind.forget(Net("1"))), at("1"), "GrossPrice")
  })
  it("maps its values' quantities within the dimension, checked again", () => {
    const vat = Quantity.make(BigDecimal.fromStringUnsafe("1.2"), QuantityUnit.one)
    const gross = (q: Quantity.Quantity<{ readonly EUR: 1 }>) => Quantity.multiply(q, vat)
    // a product names no kind: the map names the kind again
    same(Net.map(Net("10"), gross), at("12"), "NetPrice")
    same(pipe(Priced("0.15"), Priced.map(gross)), at("0.18"), "Priced")
    strictEqual(Priced.map(Priced("0.11"), gross), "inexact" as const)
    const round = (q: Quantity.Quantity<{ readonly EUR: 1 }>) =>
      Quantity.round(Quantity.multiply(q, vat), { quantum: Cent, mode: "half-even" })
    same(Priced.map(Priced("0.11"), round), at("0.13"), "Priced")
    strictEqual(Priced.map(Priced("0.11"), () => "non-terminating" as const), "non-terminating")
    throws(() => Net.map(Net("1"), (q) => Quantity.multiply(q, q) as any))
    throws(() => Net.map(Net("1"), () => Gross("1") as any))
  })
  it("makes quantities: equal to the same value, kind or not, whatever the unit", () => {
    assertTrue(Equal.equals(Net("1200"), Net("1.2", kiloEuro)))
    assertTrue(Equal.equals(Net("1200"), at("1200")))
    strictEqual(Hash.hash(Net("1200")), Hash.hash(Net("1.2", kiloEuro)))
    assertTrue(Net.is(Net("1")))
    assertFalse(Net.is(Gross("1")))
    assertFalse(Net.is(at("1")))
    assertTrue(QuantityKind.isKinded(Net("1")))
    assertFalse(QuantityKind.isKinded(at("1")))
    assertFalse(QuantityKind.isKinded("1 EUR"))
    strictEqual(Quantity.format(Net("12.5")), "12.5 EUR")
  })
})

describe("the operations of every kind", () => {
  it("add, subtract, compare and scale values of one kind, which stay of it", () => {
    const a = Net("10"), b = Net("2.5")
    same(QuantityKind.sum(a, b), at("12.5"), "NetPrice")
    same(pipe(a, QuantityKind.subtract(b)), at("7.5"), "NetPrice")
    same(QuantityKind.min(a, b), at("2.5"), "NetPrice")
    same(pipe(a, QuantityKind.max(b)), at("10"), "NetPrice")
    same(QuantityKind.negate(a), at("-10"), "NetPrice")
    same(QuantityKind.times(b, 3), at("7.5"), "NetPrice")
    same(pipe(b, QuantityKind.times(2)), at("5"), "NetPrice")
    strictEqual(QuantityKind.Order(a, b), 1)
    assertTrue(QuantityKind.Equivalence(Net("1000"), Net("1", kiloEuro)))
    same(QuantityKind.convert(a, kiloEuro), Quantity.make(BigDecimal.fromStringUnsafe("0.01"), kiloEuro), "NetPrice")
    same(pipe(a, QuantityKind.convert(kiloEuro)), at("10"), "NetPrice")
  })
  it("are the quantities' own, which refuse two kinds at run time too (for values the types do not see)", () => {
    throws(() => QuantityKind.sum(Net("1"), Gross("1") as any))
    throws(() => QuantityKind.subtract(Gross("1"), Net("1") as any))
    throws(() => QuantityKind.min(Gross("1"), Net("1") as any))
    throws(() => Quantity.sum(Net("1"), Gross("1") as any))
    throws(() => Quantity.isLessThan(Net("1"), Gross("1") as any))
    // a quantity of no kind takes the kind
    same(QuantityKind.sum(Net("1"), at("1") as any), at("2"), "NetPrice")
  })
  it("keep a kind's step", () => {
    const p = QuantityKind.sum(Priced("0.10"), Priced("0.05"))
    assertTrue(Quantity.isMultipleOf(p, Cent))
    same(QuantityKind.times(p, 3), at("0.45"), "Priced")
  })
  it("forget a kind: the same value, in the same unit, of no kind", () => {
    const plain = QuantityKind.forget(Net("1.2", kiloEuro))
    same(plain, at("1200"))
    strictEqual(plain.unit.exponent, 3)
    strictEqual(QuantityKind.forget(plain as any), plain as any)
  })
})

describe("a kind's schema", () => {
  const NetAmount = QuantitySchema.Kinded(Net, QuantitySchema.QuantityFromAmount(euro))
  const PricedAmount = QuantitySchema.Kinded(Priced, QuantitySchema.QuantityFromAmount(euro))
  const NetJson = Schema.toCodecJson(QuantitySchema.Kinded(Net, QuantitySchema.QuantityOf(Dimension.make("EUR"))))
  it("reads the quantity its schema reads, as a value of the kind, and writes it", () => {
    same(Schema.decodeUnknownSync(NetAmount)("12.50"), at("12.5"), "NetPrice")
    strictEqual(Schema.encodeSync(NetAmount)(Net("12.5")), "12.5")
    // the JSON form names the kind
    const json = Schema.encodeSync(NetJson)(Net("1.2", kiloEuro))
    strictEqual((json as any).kind, "NetPrice")
    same(Schema.decodeUnknownSync(NetJson)(json), at("1200"), "NetPrice")
  })
  it("refuses a quantity off the kind's step, and a value of another kind", () => {
    assertTrue(Exit.isFailure(Schema.decodeUnknownExit(PricedAmount)("0.005")))
    same(Schema.decodeUnknownSync(PricedAmount)("0.05"), at("0.05"), "Priced")
    assertTrue(Exit.isFailure(Schema.encodeUnknownExit(NetAmount)(Gross("1"))))
    const grossJson = Schema.encodeSync(Schema.toCodecJson(QuantitySchema.QuantityOf(Dimension.make("EUR"))))(
      Gross("1")
    )
    assertTrue(Exit.isFailure(Schema.decodeUnknownExit(NetJson)(grossJson)))
    assertTrue(Schema.is(NetAmount)(Net("1")))
    assertFalse(Schema.is(NetAmount)(Gross("1")))
  })
})
