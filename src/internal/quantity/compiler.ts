// Quantity, internal: compiler. The public module is src/Quantity.ts, which re-exports what it states
import type { Notation } from "./codec.ts"
import {
  choicesOf$ as choicesOf,
  divideDigits$ as divideDigits,
  interpretedWriter$ as interpretedWriter,
  powersOfTen$ as powersOfTen,
  type QuantityError,
  type QuantityImpl$ as QuantityImpl,
  type RoundingMode,
  viewFor$ as viewFor,
  type Writer,
  type Written,
  writtenOf$ as writtenOf
} from "./quantity.ts"
import { type Encoder, type Lexicon$ as Lexicon, lexiconOf$ as lexiconOf } from "./vocabulary.ts"

// ---------------------------------------------------------------------------
// Compiling codec writers: the parts the compiler module reaches
// ---------------------------------------------------------------------------

// Precomputed 3-digit zero-padded strings "000".."999" for fast grouped integer formatting
const pad3: ReadonlyArray<string> = Array.from(
  { length: 1000 },
  (_, i) => i < 10 ? `00${i}` : i < 100 ? `0${i}` : `${i}`
)

// What compiled writers call: the parts that do not depend on the codec's options
const compilerRuntime = {
  powersOfTen,
  pad3,
  // The unit a codec of one unit per dimension writes a value in, and what follows the amount (choicesOf)
  written: (lexicon: Lexicon, self: QuantityImpl): Written =>
    writtenOf(viewFor(lexicon, undefined), choicesOf(viewFor(lexicon, undefined), self.unit.dimension).rungs[0]),
  divide: (x: number, y: number, mode: RoundingMode): number => divideDigits(x, y, mode) as number,
  fallback: (lexicon: Lexicon, self: QuantityImpl): string | QuantityError => interpretedWriter(lexicon)(self)
}

/** @internal */
export type CompiledWriter = (runtime: typeof compilerRuntime, lexicon: Lexicon) => Writer

/**
 * What the compiler module needs of a codec: its notation, and where its writer goes.
 *
 * @internal
 */
export const compilerAccess = (codec: Encoder): {
  readonly notation: Notation
  readonly install: (writer: CompiledWriter) => void
} => {
  const lexicon = lexiconOf(codec)
  return {
    notation: lexicon.notation,
    install: (writer) => {
      lexicon.writer = writer(compilerRuntime, lexicon)
    }
  }
}
