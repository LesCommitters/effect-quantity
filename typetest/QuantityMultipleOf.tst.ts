import { Dimension, Quantity, QuantityCodec, QuantityUnit } from "@lescommitters/effect-quantity"
import { BigDecimal, pipe } from "effect"
import { describe, expect, it } from "tstyche"

type Eur = { readonly EUR: 1 }
type Time = { readonly s: 1 }
const EUR = QuantityUnit.make(Dimension.make("EUR"))
const s = QuantityUnit.make(Dimension.make("s"))
const m = QuantityUnit.make(Dimension.make("m"))
const euros = (amount: string) => Quantity.make(BigDecimal.fromStringUnsafe(amount), EUR)
const Nickel = Quantity.step("Nickel", euros("0.05"))
const Dime = Quantity.step("Dime", euros("0.10"))
const Slot = Quantity.step("Slot", Quantity.make(BigDecimal.fromBigInt(300n), s))
const total = euros("12.34")
const cash = Quantity.floor(total, Nickel)
const parsed = QuantityCodec.decodeUnsafe("1 EUR", QuantityCodec.vocabulary({ EUR: {} }))

describe("a step", () => {
  it("is a named, positive quantity of its dimension, and a multiple of itself", () => {
    expect(Nickel).type.toBe<Quantity.Step<Eur, "Nickel">>()
    expect(Nickel).type.toBeAssignableTo<Quantity.MultipleOf<Eur, "Nickel">>()
    expect(Nickel).type.toBeAssignableTo<Quantity.Quantity<Eur>>()
    expect(Slot).type.toBe<Quantity.Step<Time, "Slot">>()
  })
  it("is named by a literal, and of a dimension known at compile time", () => {
    const name: string = "Nickel"
    expect(Quantity.step).type.not.toBeCallableWith(name, euros("0.05"))
    expect(Quantity.step).type.not.toBeCallableWith("Nickel", parsed)
  })
})

describe("a multiple of a step", () => {
  it("is what a rounding to the step gives, with no reason for the quantum", () => {
    expect(Quantity.round(total, { quantum: Nickel, mode: "half-even" })).type.toBe<
      Quantity.MultipleOf<Eur, "Nickel">
    >()
    expect(pipe(total, Quantity.round({ quantum: Nickel, mode: "half-even" }))).type.toBe<
      Quantity.MultipleOf<Eur, "Nickel">
    >()
    expect(Quantity.round(total, { quantum: Nickel, mode: "unnecessary" })).type.toBe<
      Quantity.Outcome<Quantity.MultipleOf<Eur, "Nickel">, "inexact">
    >()
    expect(cash).type.toBe<Quantity.MultipleOf<Eur, "Nickel">>()
    expect(Quantity.ceil(total, Nickel)).type.toBe<Quantity.MultipleOf<Eur, "Nickel">>()
    expect(Quantity.truncate(total, Nickel)).type.toBe<Quantity.MultipleOf<Eur, "Nickel">>()
    expect(pipe(total, Quantity.ceil(Nickel))).type.toBe<Quantity.MultipleOf<Eur, "Nickel">>()
  })
  it("is what the rounded operations give with the step as quantum", () => {
    expect(Quantity.convertRounded(total, EUR, { quantum: Nickel, mode: "half-even" })).type.toBe<
      Quantity.Outcome<Quantity.MultipleOf<Eur, "Nickel">, "out-of-domain" | "out-of-range">
    >()
  })
  it("is a plain quantity when the quantum is no step, as before", () => {
    expect(Quantity.round(total, { quantum: euros("0.05"), mode: "half-even" })).type.toBe<
      Quantity.Outcome<Quantity.Quantity<Eur>, "out-of-domain">
    >()
    expect(Quantity.floor(total, euros("0.05"))).type.toBe<Quantity.Outcome<Quantity.Quantity<Eur>, "out-of-domain">>()
  })
  it("is checked by a guard, for a value from outside", () => {
    const read: Quantity.Quantity<Eur> = euros("1.05")
    if (Quantity.isMultipleOf(read, Nickel)) {
      expect(read).type.toBe<Quantity.MultipleOf<Eur, "Nickel">>()
    }
    expect(Quantity.isMultipleOf(read, euros("0.05"))).type.toBe<Quantity.Outcome<boolean, "out-of-domain">>()
    expect(Quantity.isMultipleOf).type.not.toBeCallableWith(Quantity.make(BigDecimal.fromBigInt(1n), m), Nickel)
  })
  it("is a quantity everywhere one is taken", () => {
    expect(Quantity.format(cash)).type.toBe<string>()
    expect(Quantity.divide(cash, Quantity.make(BigDecimal.fromBigInt(2n), s))).type.toBe<
      Quantity.Outcome<Quantity.Quantity<{ readonly EUR: 1; readonly s: -1 }>, "division-by-zero" | "out-of-range">
    >()
  })
  it("stays one under the operations that keep multiples of one step", () => {
    type Cash = Quantity.MultipleOf<Eur, "Nickel">
    expect(Quantity.sum(cash, cash)).type.toBe<Cash>()
    expect(pipe(cash, Quantity.sum(cash))).type.toBe<Cash>()
    expect(Quantity.subtract(cash, cash)).type.toBe<Cash>()
    expect(Quantity.negate(cash)).type.toBe<Cash>()
    expect(Quantity.abs(cash)).type.toBe<Cash>()
    expect(Quantity.min(cash, cash)).type.toBe<Cash>()
    expect(Quantity.max(cash, cash)).type.toBe<Cash>()
    expect(Quantity.sumAll([cash, cash, Nickel])).type.toBe<Cash>()
    expect(Quantity.times(cash, 3)).type.toBe<Cash>()
    expect(Quantity.timesBigInt(cash, 3n)).type.toBe<Cash>()
    expect(Quantity.clamp(cash, { minimum: cash, maximum: cash })).type.toBe<Quantity.Outcome<Cash, "out-of-domain">>()
    expect(Quantity.convert(cash, QuantityUnit.make(Dimension.make("EUR"), -2))).type.toBe<
      Quantity.Outcome<Cash, "non-terminating">
    >()
  })
  it("is no longer one where a multiple is not kept", () => {
    const dimes = Quantity.floor(total, Dime)
    expect(Quantity.sum(cash, dimes)).type.toBe<Quantity.Quantity<Eur>>()
    expect(Quantity.sum(cash, total)).type.toBe<Quantity.Quantity<Eur>>()
    expect(Quantity.sumAll([cash, total])).type.toBe<Quantity.Quantity<Eur>>()
    expect(Quantity.clamp(cash, { minimum: total, maximum: cash })).type.toBe<
      Quantity.Outcome<Quantity.Quantity<Eur>, "out-of-domain">
    >()
    expect(Quantity.timesBigDecimal(cash, BigDecimal.fromStringUnsafe("1.5"))).type.toBe<Quantity.Quantity<Eur>>()
  })
  it("is not a multiple of another step, nor a plain quantity one", () => {
    const pay = (_: Quantity.MultipleOf<Eur, "Nickel">) => {}
    expect(pay).type.not.toBeCallableWith(total)
    expect(pay).type.not.toBeCallableWith(Quantity.floor(total, Dime))
    expect(pay).type.toBeCallableWith(cash)
    expect(pay).type.toBeCallableWith(Nickel)
  })
})
