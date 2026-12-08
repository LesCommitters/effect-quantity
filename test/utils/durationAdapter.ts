// The bridge to Effect's Duration, held to the specification's times
import { Dimension, Quantity, QuantitySI } from "@lescommitters/effect-quantity"
import { BigDecimal, type Duration } from "effect"
import { check, runnerChecking } from "./checks.ts"

const second = Dimension.make("s")

const nanosecond = Quantity.makeUnit(second, -9)

const maxNanos = 2n ** 63n - 1n

/**
 * A time the library gives, as a `Duration`: one exactly when it is a whole number of nanoseconds that 64 bits hold,
 * out of range otherwise; the duration, read back, is the time
 */
export const durationValue = (q: Quantity.Quantity): void => {
  if (!runnerChecking) return
  if (!Dimension.equals(q.unit.dimension, second)) return
  const inNanos = Quantity.convert(q as any, nanosecond as any)
  let whole: bigint | undefined
  if (Quantity.isDefined(inNanos)) {
    const a = BigDecimal.normalize((inNanos as Quantity.Quantity).amount)
    // past 10^30 nanoseconds there is no need to write the integer out: far past 64 bits
    if (a.scale <= 0 && -a.scale <= 30) whole = a.value * 10n ** BigInt(-a.scale)
  }
  const fits = whole !== undefined && whole <= maxNanos && whole >= -maxNanos
  const d = QuantitySI.toDuration(q as any)
  check(
    Quantity.isDefined(d) === fits,
    () => `${Quantity.format(q)} as a duration: ${Quantity.isDefined(d) ? "held" : d}`
  )
  if (Quantity.isDefined(d)) {
    const back = QuantitySI.fromDuration(d as Duration.Duration)
    check(
      Quantity.isDefined(back) && Quantity.equals(back as any, q as any),
      () => `${Quantity.format(q)} as a duration not read back`
    )
  }
}
