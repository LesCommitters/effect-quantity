import { Dimension, Quantity, QuantitySI } from "@lescommitters/effect-quantity"
import { Result } from "effect"
import { strictEqual } from "node:assert"

// People type amounts in their notation: a decoder reads the notation it is made with
const french = Quantity.decoder(QuantitySI.vocabulary, { ...Quantity.notations.fr })
const english = Quantity.decoder(QuantitySI.vocabulary, { ...Quantity.notations.en })

// A length from a form: read, then refined to a length, or refused with a message to show
const length = (text: string, decoder: Quantity.Decoder) =>
  Quantity.decode(text, decoder).pipe(Result.flatMap(Quantity.refine(Dimension.make("m"))))
const shown = (text: string, decoder: Quantity.Decoder) =>
  Result.match(length(text, decoder), { onSuccess: Quantity.format, onFailure: (e) => e.message })

strictEqual(shown("12,5 km", french), "12500 m")
strictEqual(shown("1,234.5 m", english), "1234.5 m")
strictEqual(shown("12.5 kg", english), "expected a quantity of m, got a quantity of kg")
strictEqual(shown("12.5 kmm", english), "Invalid Quantity \"12.5 kmm\": unknown unit \"kmm\"")
strictEqual(
  shown("12.5 km", french),
  "Invalid Quantity \"12.5 km\": invalid amount: this codec reads amounts written as \"1\u202F234,5\"; for another notation, make it with one of Quantity.notations (en, fr, de, ch, si, in)"
)
