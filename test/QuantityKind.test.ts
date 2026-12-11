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

const same = (a: Quantity.Quantity, b: Quantity.Quantity) => assertTrue(Equal.equals(a, b), `${a} ≠ ${b}`)
const quantityOf = (x: unknown): Quantity.Quantity => {
  if (!QuantityKind.isKinded(x)) throw new Error(`no value of a kind: ${String(x)}`)
  return x.quantity
}

describe("a kind", () => {
  it("is named, and reads bare amounts in its base unit", () => {
    strictEqual(Net.name, "NetPrice")
    strictEqual(Net.unit, euro)
    strictEqual(Net.step, undefined)
    strictEqual(Priced.step, Cent)
    const a = Net("1200")
    strictEqual(a.kind, "NetPrice")
    same(a.quantity, at("1200"))
    same(Net("1.2", kiloEuro).quantity, at("1200"))
    same(Net(12n).quantity, at("12"))
    same(Net(BigDecimal.fromStringUnsafe("0.5")).quantity, at("0.5"))
  })
  it("throws on text that is no amount, and on amounts off its step: a mistake in the program", () => {
    throws(() => Net("12,00"))
    throws(() => Net(12 as any))
    throws(() => Priced("0.005"))
  })
  it("checks a quantity of its dimension: a value of the kind, or inexact off its step", () => {
    same(quantityOf(Net.check(at("5"))), at("5"))
    throws(() => Net.check(Quantity.make(BigDecimal.fromBigInt(1n), second) as any))
    strictEqual(Priced.check(at("0.001")), "inexact")
    same(quantityOf(Priced.check(at("0.10"))), at("0.10"))
    same(pipe(at("7"), Net.check, QuantityKind.forget), at("7"))
  })
  it("maps its values' quantities within the dimension, checked again", () => {
    const vat = Quantity.make(BigDecimal.fromStringUnsafe("1.2"), QuantityUnit.one)
    const gross = (q: Quantity.Quantity<{ readonly EUR: 1 }>) => Quantity.multiply(q, vat)
    same(quantityOf(Net.map(Net("10"), gross)), at("12"))
    same(quantityOf(pipe(Priced("0.15"), Priced.map(gross))), at("0.18"))
    strictEqual(Priced.map(Priced("0.11"), gross), "inexact" as const)
    const round = (q: Quantity.Quantity<{ readonly EUR: 1 }>) =>
      Quantity.round(Quantity.multiply(q, vat), { quantum: Cent, mode: "half-even" })
    same(quantityOf(Priced.map(Priced("0.11"), round)), at("0.13"))
    strictEqual(Priced.map(Priced("0.11"), () => "non-terminating" as const), "non-terminating")
    throws(() => Net.map(Net("1"), (q) => Quantity.multiply(q, q) as any))
    throws(() => Net.map(Gross("1") as any, (q) => q))
  })
  it("is a value of its own: equal only to the same kind and value, whatever the unit", () => {
    assertTrue(Equal.equals(Net("1200"), Net("1.2", kiloEuro)))
    assertFalse(Equal.equals(Net("1200"), Gross("1200")))
    assertFalse(Equal.equals(Net("1200"), at("1200")))
    strictEqual(Hash.hash(Net("1200")), Hash.hash(Net("1.2", kiloEuro)))
    assertTrue(Net.is(Net("1")))
    assertFalse(Net.is(Gross("1")))
    assertFalse(Net.is(at("1")))
    assertFalse(QuantityKind.isKinded(at("1")))
    strictEqual(String(Net("12.5")), "NetPrice(12.5 EUR)")
    strictEqual(JSON.stringify(Net("12.5")), `{"_id":"QuantityKind","kind":"NetPrice","quantity":"12.5 EUR"}`)
  })
})

describe("the operations of every kind", () => {
  it("add, subtract, compare and scale values of one kind, which stay of it", () => {
    const a = Net("10"), b = Net("2.5")
    strictEqual(QuantityKind.sum(a, b).kind, "NetPrice")
    same(QuantityKind.sum(a, b).quantity, at("12.5"))
    same(pipe(a, QuantityKind.subtract(b)).quantity, at("7.5"))
    same(QuantityKind.min(a, b).quantity, at("2.5"))
    same(pipe(a, QuantityKind.max(b)).quantity, at("10"))
    same(QuantityKind.negate(a).quantity, at("-10"))
    same(QuantityKind.times(b, 3).quantity, at("7.5"))
    same(pipe(b, QuantityKind.times(2)).quantity, at("5"))
    strictEqual(QuantityKind.Order(a, b), 1)
    assertTrue(QuantityKind.Equivalence(Net("1000"), Net("1", kiloEuro)))
    same(quantityOf(QuantityKind.convert(a, kiloEuro)), Quantity.make(BigDecimal.fromStringUnsafe("0.01"), kiloEuro))
    assertTrue(QuantityUnit.Equivalence(quantityOf(pipe(a, QuantityKind.convert(kiloEuro))).unit, kiloEuro))
    strictEqual(a.pipe(QuantityKind.negate).kind, "NetPrice")
  })
  it("refuse at run time values of two kinds, or no kind, which their types refuse", () => {
    throws(() => QuantityKind.sum(Net("1"), Gross("1") as any))
    throws(() => QuantityKind.subtract(Gross("1"), Net("1") as any))
    throws(() => QuantityKind.min(Gross("1"), Net("1") as any))
    throws(() => QuantityKind.Order(Net("1"), Gross("1") as any))
    throws(() => QuantityKind.Equivalence(Net("1"), Gross("1") as any))
    throws(() => QuantityKind.sum(Net("1"), at("1") as any))
    throws(() => QuantityKind.negate(at("1") as any))
  })
  it("keep a kind's step", () => {
    const p = QuantityKind.sum(Priced("0.10"), Priced("0.05"))
    assertTrue(Quantity.isMultipleOf(p.quantity, Cent))
    same(QuantityKind.times(p, 3).quantity, at("0.45"))
  })
})

describe("a kind's schema", () => {
  const NetAmount = QuantitySchema.Kinded(Net, QuantitySchema.QuantityFromAmount(euro))
  const PricedAmount = QuantitySchema.Kinded(Priced, QuantitySchema.QuantityFromAmount(euro))
  const NetJson = Schema.toCodecJson(QuantitySchema.Kinded(Net, QuantitySchema.QuantityOf(Dimension.make("EUR"))))
  it("reads the quantity its schema reads, as a value of the kind, and writes its quantity", () => {
    assertTrue(Equal.equals(Schema.decodeUnknownSync(NetAmount)("12.50"), Net("12.5")))
    strictEqual(Schema.encodeSync(NetAmount)(Net("12.5")), "12.5")
    const json = Schema.encodeSync(NetJson)(Net("1.2", kiloEuro))
    assertTrue(Equal.equals(Schema.decodeUnknownSync(NetJson)(json), Net("1200")))
  })
  it("refuses a quantity off the kind's step, and a value of another kind", () => {
    assertTrue(Exit.isFailure(Schema.decodeUnknownExit(PricedAmount)("0.005")))
    assertTrue(Equal.equals(Schema.decodeUnknownSync(PricedAmount)("0.05"), Priced("0.05")))
    assertTrue(Exit.isFailure(Schema.encodeUnknownExit(NetAmount)(Gross("1"))))
    assertTrue(Schema.is(NetAmount)(Net("1")))
    assertFalse(Schema.is(NetAmount)(Gross("1")))
  })
})
