import { Dimension, Quantity, QuantityKind, QuantityUnit } from "@lescommitters/effect-quantity"
import { BigDecimal, pipe } from "effect"
import type { Result } from "effect"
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
    expect(net.quantity).type.toBe<Quantity.Quantity<Eur>>()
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
  it("keeps its step in the values' quantities", () => {
    expect(Priced("0.10").quantity).type.toBe<Quantity.MultipleOf<Eur, "Cent">>()
    expect(Priced.sum(Priced("1"), Priced("2")).quantity).type.toBe<Quantity.MultipleOf<Eur, "Cent">>()
  })
  it("operates on its own values only", () => {
    expect(Net.sum(net, net)).type.toBe<QuantityKind.Kinded<"NetPrice", Eur>>()
    expect(pipe(net, Net.subtract(net))).type.toBe<QuantityKind.Kinded<"NetPrice", Eur>>()
    expect(Net.sum).type.not.toBeCallableWith(net, gross)
    expect(Net.sum).type.not.toBeCallableWith(net, at("1"))
    expect(Net.Order).type.not.toBeCallableWith(net, gross)
    expect(Net.read("1")).type.toBe<Result.Result<QuantityKind.Kinded<"NetPrice", Eur>, Quantity.QuantityError>>()
    expect(Net.check(at("1"))).type.toBe<QuantityKind.Kinded<"NetPrice", Eur>>()
    expect(Priced.check(at("1"))).type.toBe<Quantity.Outcome<QuantityKind.Kinded<"Priced", Eur, "Cent">, "inexact">>()
  })
  it("is no quantity: a plain operation needs the kind forgotten", () => {
    expect(Quantity.sum).type.not.toBeCallableWith(net, at("1"))
    expect(QuantityKind.forget(net)).type.toBe<Quantity.Quantity<Eur>>()
    expect(Net.from).type.not.toBeCallableWith(Quantity.make(BigDecimal.fromBigInt(1n), second))
  })
})
