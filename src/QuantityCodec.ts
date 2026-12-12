/**
 * Vocabularies, codecs and notations: how units and quantities are read from
 * text and written as text.
 *
 * - A `Vocabulary` declares base dimension names and unit symbols with their
 *   powers of ten or exact factors, such as `k€: 3` or `mi: "1609.344"`. There
 *   are no implicit SI prefixes, and an unknown token is an error rather than
 *   a new dimension. It reads, and writes nothing.
 * - A `Codec` adds how amounts are written (`write`: exactly, as a fraction, or
 *   rounded by a precision it names), the notation (`decimal`, `group`, unit
 *   separators), and the unit written for each dimension.
 * - `decode` reads a quantity from text, `encode` writes one. Both are dual:
 *   `QuantityCodec.decode(codec)` is a reader to keep, as in
 *   `flow(QuantityCodec.decode(codec), Result.getOrThrow)`.
 * - A symbol may name a kind of quantity (`withKinds`, or a declared
 *   `[symbol, factor, kind]`): `Gy` an absorbed dose, `Sv` a dose equivalent.
 *   A value read in it is of that kind, and is written in a text of its kind
 *   or of none, never of another's (`1000 N·m` is not written `1 kJ`).
 *
 * **Example** (Amounts as written in France)
 *
 * ```ts import.meta.vitest
 * import { BigDecimal, Result } from "effect"
 * import { Quantity, QuantityCodec } from "@lescommitters/effect-quantity"
 *
 * const Billing = QuantityCodec.vocabulary({ EUR: { "€": 0, "k€": 3 } })
 * const invoice = QuantityCodec.codec(Billing, {
 *   decimal: ",",
 *   group: " ",
 *   write: { scale: 2, mode: "half-even" }
 * })
 *
 * const total = Quantity.make(BigDecimal.fromStringUnsafe("1234.5"), Billing.units["€"])
 * QuantityCodec.encode(total, invoice) // => Result.succeed("1 234,50 €")
 * QuantityCodec.decodeUnsafe("1 234,5 €", invoice).amount // => BigDecimal.fromStringUnsafe("1234.5")
 * ```
 *
 * @stability unstable
 * @since 0.4.0
 */
export {
  codec,
  type CodecCheck,
  type CodecOptions,
  type Decimals,
  decoder,
  type DecoderOptions,
  encoder,
  type EncoderOptions,
  makeCodec as make,
  notations,
  type Precision,
  readings,
  type ReadOptions,
  type SignificantDigits,
  type UnitChoice,
  type UnitText,
  type Write
} from "./internal/quantity/codec.ts"
export { encode } from "./internal/quantity/quantity.ts"
export { decode, decodeUnsafe } from "./internal/quantity/read.ts"
export { withKinds } from "./internal/quantity/read.ts"
export {
  type Codec,
  type CodecBase,
  type Decoded,
  type Decoder,
  type DimensionsOf,
  type Encoder,
  isVocabulary,
  makeVocabulary,
  type Marks,
  merge,
  type Merged,
  type PlainMarks,
  type UnitTable,
  type Vocabulary,
  vocabulary,
  type VocabularyCheck,
  type VocabularyDefinition,
  type VocabularyUnits
} from "./internal/quantity/vocabulary.ts"
