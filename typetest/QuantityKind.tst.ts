import { Dimension, Quantity, QuantityKind, QuantitySchema, QuantityUnit } from "@lescommitters/effect-quantity"
import { BigDecimal, pipe } from "effect"
import type { Order, Schema } from "effect"
import { describe, expect, it } from "tstyche"

type Eur = { readonly EUR: 1 }
const euro = QuantityUnit.make(Dimension.make("EUR"))
const second = QuantityUnit.make(Dimension.make("s"))
const at = (amount: string) => Quantity.make(BigDecimal.fromStringUnsafe(amount), euro)
const Cent = Quantity.step("Cent", at("0.01"))
const Net = QuantityKind.make("NetPrice", euro)
const Gross = QuantityKind.make("GrossPrice", euro)
const Priced = QuantityKind.make("Priced", euro, { step: Cent })
const net = Net("10")
const gross = Gross("10")

describe("a kind", () => {
  it("is named by a literal and holds the dimension of its base unit", () => {
    expect(Net).type.toBeAssignableTo<QuantityKind.Kind<"NetPrice", Eur>>()
    expect(Net.name).type.toBe<"NetPrice">()
    expect(net).type.toBe<QuantityKind.Kinded<"NetPrice", Eur>>()
    expect(net).type.toBeAssignableTo<Quantity.Quantity<Eur>>()
    const name: string = "NetPrice"
    expect(QuantityKind.make).type.not.toBeCallableWith(name, euro)
  })
  it("reads amounts as text, bigint or BigDecimal, never as a number", () => {
    expect(Net).type.toBeCallableWith("1200")
    expect(Net).type.toBeCallableWith(12n)
    expect(Net).type.toBeCallableWith("1.2", QuantityUnit.make(Dimension.make("EUR"), 3))
    expect(Net).type.not.toBeCallableWith(1200)
    expect(Net).type.not.toBeCallableWith("1", second)
  })
  it("checks a quantity: inexact only when its step is not proven", () => {
    expect(Net.check(at("1"))).type.toBe<QuantityKind.Kinded<"NetPrice", Eur>>()
    expect(Priced.check(at("1"))).type.toBe<Quantity.Outcome<QuantityKind.Kinded<"Priced", Eur, "Cent">, "inexact">>()
    const rounded = Quantity.round(at("1"), { quantum: Cent, mode: "unnecessary" })
    if (Quantity.isDefined(rounded)) {
      expect(Priced.check(rounded)).type.toBe<QuantityKind.Kinded<"Priced", Eur, "Cent">>()
    }
    expect(Net.check).type.not.toBeCallableWith(Quantity.make(BigDecimal.fromBigInt(1n), second))
  })
  it("maps within its dimension: the function's reasons, and inexact only when the step is not proven", () => {
    expect(Net.map(net, Quantity.negate)).type.toBe<QuantityKind.Kinded<"NetPrice", Eur>>()
    expect(Priced.map(Priced("1"), Quantity.negate)).type.toBe<QuantityKind.Kinded<"Priced", Eur, "Cent">>()
    expect(
      Priced.map(Priced("1"), (q) => Quantity.multiply(q, Quantity.make(BigDecimal.fromBigInt(1n), QuantityUnit.one)))
    ).type.toBe<
      Quantity.Outcome<QuantityKind.Kinded<"Priced", Eur, "Cent">, "inexact">
    >()
    expect(Priced.map(Priced("1"), (q) => Quantity.round(q, { quantum: Cent, mode: "unnecessary" }))).type.toBe<
      Quantity.Outcome<QuantityKind.Kinded<"Priced", Eur, "Cent">, "inexact">
    >()
    expect(Priced.map(Priced("1"), (q) => Quantity.round(q, { quantum: Cent, mode: "half-even" }))).type.toBe<
      QuantityKind.Kinded<"Priced", Eur, "Cent">
    >()
    expect(pipe(net, Net.map((q) => Quantity.convert(q, euro)))).type.toBe<
      Quantity.Outcome<QuantityKind.Kinded<"NetPrice", Eur>, "non-terminating">
    >()
    expect(Net.map).type.not.toBeCallableWith(net, (q: Quantity.Quantity<Eur>) => Quantity.multiply(q, q))
    expect(Net.map).type.not.toBeCallableWith(gross, (q: Quantity.Quantity<Eur>) => q)
  })
  it("keeps its step in the values' quantities", () => {
    expect(Priced("0.10")).type.toBeAssignableTo<Quantity.MultipleOf<Eur, "Cent">>()
    expect(QuantityKind.sum(Priced("1"), Priced("2"))).type.toBeAssignableTo<Quantity.MultipleOf<Eur, "Cent">>()
  })
  it("is a quantity, which a quantity is not: crossing kinds forgets the kind", () => {
    expect(Quantity.format).type.toBeCallableWith(net)
    expect(Quantity.multiply(net, at("1"))).type.toBe<Quantity.Quantity<{ readonly EUR: 2 }>>()
    expect(QuantityKind.forget(net)).type.toBe<Quantity.Quantity<Eur>>()
    expect(Gross.check(QuantityKind.forget(net))).type.toBe<QuantityKind.Kinded<"GrossPrice", Eur>>()
  })
})

describe("a kind's schema", () => {
  it("decodes the quantity schema's encoding into values of the kind", () => {
    const NetAmount = QuantitySchema.Kinded(Net, QuantitySchema.QuantityFromAmount(euro))
    expect<Schema.Schema.Type<typeof NetAmount>>().type.toBe<QuantityKind.Kinded<"NetPrice", Eur>>()
    expect<Schema.Codec.Encoded<typeof NetAmount>>().type.toBe<string>()
    expect(QuantitySchema.Kinded).type.not.toBeCallableWith(Net, QuantitySchema.QuantityFromAmount(second))
  })
})

describe("the quantities' own operations", () => {
  const rate = Quantity.make(BigDecimal.fromStringUnsafe("0.1"), QuantityUnit.make(Dimension.dimensionless))
  const netCents = QuantityKind.make("NetC", euro, { step: Cent })("1")
  const grossCents = QuantityKind.make("GrossC", euro, { step: Cent })("1")
  it("refuse two kinds in the types (VIM 1.2), as at run time", () => {
    expect(Quantity.sum).type.not.toBeCallableWith(net, gross)
    expect(Quantity.subtract(gross)).type.not.toBeCallableWith(net)
    expect(Quantity.min).type.not.toBeCallableWith(net, gross)
    expect(Quantity.max(gross)).type.not.toBeCallableWith(net)
    expect(Quantity.isLessThan).type.not.toBeCallableWith(net, gross)
    expect(Quantity.ratio).type.not.toBeCallableWith(net, gross)
    expect(Quantity.ratioRounded).type.not.toBeCallableWith(net, gross, { scale: 2, mode: "half-even" })
    expect(Quantity.remainder).type.not.toBeCallableWith(net, gross)
    expect(Quantity.round).type.not.toBeCallableWith(net, { quantum: Gross("0.01"), mode: "half-even" })
    expect(Quantity.round({ quantum: Gross("0.01"), mode: "half-even" })).type.not.toBeCallableWith(net)
    expect(Quantity.allocate).type.not.toBeCallableWith(net, { ratios: [1, 1], quantum: Gross("0.01") })
    expect(Quantity.split).type.not.toBeCallableWith(net, { parts: 2, quantum: Gross("0.01") })
    expect(Quantity.between).type.not.toBeCallableWith(net, { minimum: gross, maximum: gross })
    expect(Quantity.clamp).type.not.toBeCallableWith(net, { minimum: gross, maximum: gross })
    expect(Quantity.equalsWithin).type.not.toBeCallableWith(net, gross, gross)
    expect(Quantity.equalsWithinRelative).type.not.toBeCallableWith(net, gross, rate)
    expect(Quantity.isMultipleOf).type.not.toBeCallableWith(net, gross)
    expect(Quantity.equals).type.not.toBeCallableWith(net, gross)
    expect(Quantity.equals(gross)).type.not.toBeCallableWith(net)
    expect(Quantity.sum).type.not.toBeCallableWith(netCents, grossCents)
  })
  it("take one kind, or a quantity of no kind beside it", () => {
    expect(Quantity.sum).type.toBeCallableWith(net, net)
    expect(Quantity.sum).type.toBeCallableWith(net, at("1"))
    expect(Quantity.sum).type.toBeCallableWith(at("1"), net)
    expect(Quantity.round).type.toBeCallableWith(net, { quantum: at("0.01"), mode: "half-even" })
    expect(Quantity.allocate).type.toBeCallableWith(net, { ratios: [1, 1], quantum: Net("0.01") })
    expect(Quantity.between).type.toBeCallableWith(net, { minimum: at("0"), maximum: net })
    expect(Quantity.equalsWithin).type.toBeCallableWith(net, net, at("0.1"))
    expect(Quantity.isMultipleOf).type.toBeCallableWith(net, at("0.01"))
    expect(Quantity.equals).type.toBeCallableWith(net, at("10"))
    expect(Quantity.sum).type.toBeCallableWith(netCents, netCents)
  })
})

describe("the operations of every kind", () => {
  it("take values of one kind only", () => {
    expect(QuantityKind.sum(net, net)).type.toBe<QuantityKind.Kinded<"NetPrice", Eur>>()
    expect(pipe(net, QuantityKind.subtract(net))).type.toBe<QuantityKind.Kinded<"NetPrice", Eur>>()
    expect(QuantityKind.sum).type.not.toBeCallableWith(net, gross)
    expect(QuantityKind.sum).type.not.toBeCallableWith(net, at("1"))
    expect(QuantityKind.max(gross)).type.not.toBeCallableWith(net)
    expect(QuantityKind.Order).type.not.toBeCallableWith(net, gross)
    expect(QuantityKind.Equivalence).type.not.toBeCallableWith(net, gross)
    expect(QuantityKind.negate(net)).type.toBe<QuantityKind.Kinded<"NetPrice", Eur>>()
    expect(pipe(net, QuantityKind.times(3))).type.toBe<QuantityKind.Kinded<"NetPrice", Eur>>()
    expect(QuantityKind.convert(net, euro)).type.toBe<
      Quantity.Outcome<QuantityKind.Kinded<"NetPrice", Eur>, "non-terminating">
    >()
    expect(QuantityKind.convert).type.not.toBeCallableWith(net, second)
  })
  it("give an order and an equivalence for any one kind", () => {
    expect(QuantityKind.Order).type.toBeAssignableTo<Order.Order<QuantityKind.Kinded<"NetPrice", Eur>>>()
  })
})
