// Quantity, internal: read. The public module is src/Quantity.ts, which re-exports what it states
import { dual } from "effect/Function"
import * as Result from "effect/Result"
import * as Dimension from "../../Dimension.ts"
import * as internal from "../../internal/dimension.ts"
import {
  decimalsIn$ as decimalsIn,
  type Notation,
  notationNames$ as notationNames,
  precisionFor$ as precisionFor,
  type Reading,
  spaceSeparators$ as spaceSeparators,
  writesFractions$ as writesFractions
} from "./codec.ts"
import {
  absDigits$ as absDigits,
  add$ as add,
  attempt$ as attempt,
  compareValues$ as compareValues,
  demote$ as demote,
  divideShifted$ as divideShifted,
  divideUnit,
  factoredUnit$ as factoredUnit,
  groupDigits$ as groupDigits,
  invalid$ as invalid,
  multiplyUnit,
  negateDigits$ as negateDigits,
  one,
  type Quantity,
  QuantityError,
  type QuantityImpl$ as QuantityImpl,
  raiseUnit$ as raiseUnit,
  type ReadingReason,
  signDigits$ as signDigits,
  strip$ as strip,
  tenTo$ as tenTo,
  unchecked$ as unchecked,
  type Unit,
  type UnitImpl$ as UnitImpl,
  withKind
} from "./quantity.ts"
import {
  cachedLength$ as cachedLength,
  caseKey$ as caseKey,
  type Decoded,
  type Decoder,
  type Encoder,
  Lexicon$ as Lexicon,
  lexiconOf$ as lexiconOf,
  parsedLimit$ as parsedLimit,
  quantitiesCache$ as quantitiesCache,
  unitsCache$ as unitsCache,
  type UnitTable
} from "./vocabulary.ts"

// ---------------------------------------------------------------------------
// Reading units and quantities
// ---------------------------------------------------------------------------

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

const spaceClass = "[ \\t\\u00A0\\u202F\\u2009]"

// The amount's pattern for a notation: sign, integer digits, fraction, exponent, then the unit's text
const amountPattern = ({ decimal, group, grouping, read, space: unitSpace }: Notation): RegExp => {
  const signs = "\\-" + (read.plus ? "+" : "") + (read.unicodeMinus ? "−" : "") + (read.lookalikes ? "–" : "")
  const separator = group === ""
    ? undefined
    : read.lookalikes && (spaceSeparators as ReadonlyArray<string>).includes(group)
    ? "[ \\u00A0\\u202F\\u2009]"
    : read.lookalikes && (group === "'" || group === "’")
    ? "['’]"
    : escapeRegExp(group)
  const head = read.leadingZeros ? "\\d" : "[1-9]"
  // A grouped integer starts with 1 to 9 whatever the reading: `0,500` is no thousand but a decimal in another
  // notation, refused rather than read 1000 times too large
  const plainInteger = read.leadingZeros ? "\\d+" : "(?:0|[1-9]\\d*)"
  const integer = separator === undefined
    ? plainInteger
    : grouping === "indian"
    // Groups of two, then the last three digits
    ? `(?:[1-9]\\d?(?:${separator}\\d{2})*${separator}\\d{3}${
      read.ungrouped ? `|${plainInteger}` : `|${head}\\d{0,2}|0`
    })`
    : `(?:[1-9]\\d{0,2}(?:${separator}\\d{3})+${read.ungrouped ? `|${plainInteger}` : `|${head}\\d{0,2}|0`})`
  const number = `((?:${integer})${read.bareFraction ? "?" : ""})(?:${escapeRegExp(decimal)}(\\d${
    read.trailingPoint ? "*" : "+"
  }))?`
  // A form switched off never matches but keeps its groups, so the groups keep their numbers
  const off = (on: boolean) => on ? "" : "(?!)"
  const space = read.extraSpace ? "\\s*" : ""
  const exponent = `(?:${off(read.scientific)}[eE]([${signs}]?\\d+)|` +
    `${off(read.timesTen)}${space}[×*]${space}10(?:\\^([${signs}]?\\d+)|([⁻]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)))?`
  // What separates the amount from its unit
  const gap = read.extraSpace
    ? (unitSpace === "" || read.attachedUnit ? `${spaceClass}*` : `${spaceClass}+`)
    : read.attachedUnit && unitSpace !== ""
    ? `(?:${escapeRegExp(unitSpace)})?`
    : escapeRegExp(unitSpace)
  const edge = read.extraSpace ? `${spaceClass}*` : ""
  return new RegExp(`^${edge}([${signs}]?)${number}${exponent}(?:${gap}(\\S.*?))?${edge}$`, "su")
}

const readExponentText = (text: string, maximum: number): number => {
  const exponent = Number(text.replace("−", "-"))
  if (!(Math.abs(exponent) <= maximum)) {
    return invalid(`the exponent ${text} exceeds the maximum of ${maximum} in absolute value`, "range")
  }
  return exponent
}

// Applies the reading option for decimals beyond the precision, in the unit written
const withinPrecision = (lexicon: Lexicon, self: QuantityImpl): Quantity => {
  const excess = lexicon.notation.read.excessDecimals
  if (excess === "keep") return self
  const given = precisionFor(lexicon.notation, self.unit.dimension)
  // Zero is within every precision, tens and hundreds included; significant digits count in the unit read (D77)
  if (given === undefined || signDigits(self.digits) === 0) return self
  const precision = decimalsIn(given, self, self.unit as UnitImpl)
  if (strip(self.digits, self.exponent) >= -precision.scale) return self
  // "unnecessary" asks for no rounding: excess decimals are refused, as "reject" refuses them (D79)
  if (excess === "reject" || precision.mode === "unnecessary") {
    return invalid(`more than ${precision.scale} decimals`, "excessDecimals")
  }
  const digits = divideShifted(self.digits, self.exponent + precision.scale, 1, precision.mode)
  return unchecked(self.unit, digits, -precision.scale)
}

const isDigitCode = (c: number): boolean => c >= 48 && c <= 57

const isSpaceCode = (c: number): boolean => c === 32 || c === 9 || c === 0xA0 || c === 0x202F || c === 0x2009

// The common shapes, scanned without the pattern: an optional "-", digits grouped exactly as the notation
// writes them or not at all, an optional fraction, then the end or the notation's space and a unit. Anything
// else returns undefined for the pattern to decide, so both always agree.
const readSimple = (lexicon: Lexicon, input: string): Quantity | undefined => {
  const notation = lexicon.notation
  const read = notation.read
  const length = input.length
  let i = 0
  let negative = false
  if (input.charCodeAt(0) === 45) {
    negative = true
    i = 1
  }
  const group = notation.group.length === 1 ? notation.group.charCodeAt(0) : -1
  if (notation.group.length > 1 || notation.grouping === "indian") return undefined
  let value = 0
  let count = 0
  // Digits since the last group separator, and whether a separator was seen
  let run = 0
  let grouped = false
  const start = i
  for (; i < length; i++) {
    const c = input.charCodeAt(i)
    if (isDigitCode(c)) {
      value = value * 10 + (c - 48)
      count++
      run++
    } else if (c === group) {
      if (grouped ? run !== 3 : run < 1 || run > 3 || input.charCodeAt(start) === 48) return undefined
      grouped = true
      run = 0
    } else break
  }
  if (count === 0 || (grouped && run !== 3)) return undefined
  if (group !== -1 && !grouped && count > 3 && !read.ungrouped) return undefined
  if (!read.leadingZeros && input.charCodeAt(start) === 48 && i - start > 1) return undefined
  let fraction = 0
  if (i < length && input.charCodeAt(i) === notation.decimal.charCodeAt(0)) {
    const from = ++i
    for (; i < length && isDigitCode(input.charCodeAt(i)); i++) {
      value = value * 10 + (input.charCodeAt(i) - 48)
      count++
    }
    fraction = i - from
    if (fraction === 0) return undefined
  }
  if (count > 15) return undefined
  const signed = negative && value !== 0 ? -value : value
  if (i === length) {
    return read.unitless ? withinPrecision(lexicon, unchecked(one, signed, -fraction || 0) as QuantityImpl) : undefined
  }
  // Exactly the notation's space, then a unit that starts and ends without spaces and is not an exponent
  const space = notation.space
  if (space.length !== 1 || input.charCodeAt(i) !== space.charCodeAt(0)) return undefined
  const ulen = length - i - 1
  const first = input.charCodeAt(i + 1)
  const uslot = ((ulen * 31) ^ first ^ (ulen > 1 ? input.charCodeAt(length - 1) * 7 : 0)) & 15
  const last = lexicon.lastUnitTexts?.[uslot]
  let unit: Unit
  if (
    last !== undefined && last.length === ulen &&
    (ulen === 1
      ? first === last.charCodeAt(0)
      : ulen === 2
      ? first === last.charCodeAt(0) && input.charCodeAt(i + 2) === last.charCodeAt(1)
      : ulen === 3
      ? first === last.charCodeAt(0) && input.charCodeAt(i + 2) === last.charCodeAt(1) &&
        input.charCodeAt(i + 3) === last.charCodeAt(2)
      : ulen === 4
      ? first === last.charCodeAt(0) && input.charCodeAt(i + 2) === last.charCodeAt(1) &&
        input.charCodeAt(i + 3) === last.charCodeAt(2) && input.charCodeAt(i + 4) === last.charCodeAt(3)
      : input.endsWith(last))
  ) unit = lexicon.lastUnits![uslot]!
  else {
    if (i + 1 >= length || isSpaceCode(first) || first === 0xD7 || first === 0xB7 || first === 42) return undefined
    if (isSpaceCode(input.charCodeAt(length - 1))) return undefined
    // A unit has no space: what follows is more than a unit, not to be hashed for the cache
    if (input.indexOf(" ", i + 2) !== -1) return undefined
    const rest = input.slice(i + 1)
    const cached = unitsCache(lexicon).get(rest)
    if (cached === undefined || Result.isFailure(cached)) return undefined
    unit = cached.success
    const texts = lexicon.lastUnitTexts ??= new Array(16)
    const units = lexicon.lastUnits ??= new Array(16)
    texts[uslot] = rest
    units[uslot] = unit
  }
  return withinPrecision(lexicon, unchecked(unit, signed, -fraction || 0) as QuantityImpl)
}

const isSignCode = (c: number): boolean => c === 45 || c === 43 || c === 0x2212 || c === 0x2013
const isSuperscriptCode = (c: number): boolean => c === 0xB9 || c === 0xB2 || c === 0xB3 || (c >= 0x2070 && c <= 0x2079)
// Where an amount starts: a digit, or a decimal separator before one
const startsAmount = (text: string, i: number): boolean => {
  const c = text.charCodeAt(i)
  return isDigitCode(c) || ((c === 46 || c === 44) && isDigitCode(text.charCodeAt(i + 1)))
}

// Accounting parentheses and a unit written before the amount, rearranged into the usual form: sign,
// amount, the notation's space, unit. A text in neither form, or not quite in one, is returned as it is,
// to fail as it would have.
const rearranged = (notation: Notation, input: string): string => {
  const read = notation.read
  let text = input
  if (read.extraSpace) {
    // The spaces the pattern allows around the text, not all of Unicode's
    let a = 0
    let b = text.length
    while (a < b && (isSpaceCode(text.charCodeAt(a)) || text.charCodeAt(a) === 9)) a++
    while (b > a && (isSpaceCode(text.charCodeAt(b - 1)) || text.charCodeAt(b - 1) === 9)) b--
    text = text.slice(a, b)
  }
  let negative = false
  if (read.parentheses || notation.negative === "parentheses") {
    const open = text.indexOf("(")
    const close = text.indexOf(")")
    if (open !== -1) {
      if (close < open || text.indexOf("(", open + 1) !== -1 || text.indexOf(")", close + 1) !== -1) return input
      const inner = text.slice(open + 1, close)
      const last = inner.charCodeAt(inner.length - 1)
      // Around the whole text, or around the amount alone
      const whole = open === 0 && close === text.length - 1
      if (!whole && !(startsAmount(inner, 0) && (isDigitCode(last) || isSuperscriptCode(last)))) return input
      text = text.slice(0, open) + inner + text.slice(close + 1)
      negative = true
    }
  }
  if (read.unitBefore || notation.position === "before") {
    const signed = isSignCode(text.charCodeAt(0)) ? 1 : 0
    const first = text.charCodeAt(signed)
    if (signed < text.length && !startsAmount(text, signed) && !isSpaceCode(first) && first !== 9) {
      // The unit runs to a space, a digit (but an exponent's: m^2, m^-1) or a sign before one
      let end = signed
      let exponent = false
      for (; end < text.length; end++) {
        const c = text.charCodeAt(end)
        if (isSpaceCode(c) || c === 9) break
        // Parentheses are not part of a unit: left for the pattern to refuse
        if (c === 40 || c === 41) return input
        if (c === 94) exponent = true
        else if (exponent && (isDigitCode(c) || (c === 45 && isDigitCode(text.charCodeAt(end + 1))))) continue
        else {
          exponent = false
          if (startsAmount(text, end)) break
          if (isSignCode(c) && startsAmount(text, end + 1)) break
        }
      }
      let at = end
      while (at < text.length && (isSpaceCode(text.charCodeAt(at)) || text.charCodeAt(at) === 9)) at++
      const gap = text.slice(end, at)
      const rest = text.slice(at)
      if (!(gap === notation.space || read.extraSpace || (gap === "" && read.attachedUnit))) return input
      // Attached, a unit ending in a letter reads as a power, unless the codec writes it so: `cm3` is no 3 cm but a
      // cube, `m2` no 2 m but a square; `€12` is twelve euros
      if (gap === "" && notation.space !== "" && /[\p{L}\p{M}]$/u.test(text.slice(signed, end))) return input
      // A unit on each side of the amount (`m 5 km`) is no unit before it: left for the pattern to refuse
      if (/[^\p{Nd}\p{No}eE\s.,'’+\-−–/^×⁻()]/u.test(rest)) return input
      text = text.slice(0, signed) + rest + notation.space + text.slice(signed, end)
    }
  }
  if (!negative) return text
  // A sign inside the parentheses too: refused
  return isSignCode(text.charCodeAt(0)) ? input : "-" + text
}

const readAmount = (lexicon: Lexicon, input: string): Quantity => {
  const read = lexicon.notation.read
  if (input.length > read.maximumLength) {
    return invalid(`the text is longer than the maximum of ${read.maximumLength} characters`, "range")
  }
  // decode has run the fast reader on this text already (readSimpleOrNot): only the full readers remain
  if (read.compound) {
    const parts = compoundParts(input)
    if (parts !== undefined) {
      // Not every space before a digit separates parts: `€ 12.50`, `1.5 × 10^3 €` read as one amount
      try {
        return readCompound(lexicon, parts)
      } catch (compound) {
        try {
          return readSingle(lexicon, input)
        } catch {
          throw compound
        }
      }
    }
  }
  return readSingle(lexicon, input)
}

// A compound amount: parts split where a unit is followed by spaces then a digit, `1 km 200 m`
const compoundParts = (input: string): Array<string> | undefined => {
  let parts: Array<string> | undefined
  let start = 0
  const length = input.length
  for (let i = 1; i < length; i++) {
    if (!isSpaceCode(input.charCodeAt(i))) continue
    const before = input.charCodeAt(i - 1)
    if (
      isDigitCode(before) || isSpaceCode(before) || before === 46 || before === 44 || before === 39 || before === 0x2019
    ) {
      continue
    }
    let j = i + 1
    while (j < length && isSpaceCode(input.charCodeAt(j))) j++
    if (j < length && isDigitCode(input.charCodeAt(j))) {
      ;(parts ??= []).push(input.slice(start, i))
      start = j
      i = j
    }
  }
  if (parts === undefined) return undefined
  parts.push(input.slice(start))
  return parts
}

// Parts of one dimension, units decreasing, summed exactly in the last unit; the first part's sign is the whole's
const readCompound = (lexicon: Lexicon, parts: ReadonlyArray<string>): Quantity => {
  const values = parts.map((part) =>
    (readSimple(lexicon, part) ?? readMatched(lexicon, part, ` ${JSON.stringify(part)}`)) as QuantityImpl
  )
  const first = values[0]
  // From the text, so that `-0 km 200 m` is negative
  const head = parts[0].charCodeAt(0)
  const negative = head === 45 || head === 0x2212 || head === 0x2013
  let total = values[values.length - 1]
  for (let i = values.length - 1; i > 0; i--) {
    const smaller = values[i]
    const larger = values[i - 1]
    if (Dimension.isDimensionless(larger.unit.dimension) || Dimension.isDimensionless(smaller.unit.dimension)) {
      return invalid("each part needs a unit")
    }
    if (!Dimension.Equivalence(larger.unit.dimension, smaller.unit.dimension)) {
      return invalid("its parts are of different dimensions", "compoundOrder")
    }
    // By their factors, not their scales: a foot and an inch share a scale
    if (
      !(compareValues(unchecked(larger.unit, 1, 0) as QuantityImpl, unchecked(smaller.unit, 1, 0) as QuantityImpl) > 0)
    ) {
      return invalid("the units of its parts must decrease", "compoundOrder")
    }
    // A later part is less than one of the unit before: `1 h 70 min` is no compound amount
    const magnitude = unchecked(smaller.unit, absDigits(smaller.digits), smaller.exponent) as QuantityImpl
    if (!(compareValues(magnitude, unchecked(larger.unit, 1, 0) as QuantityImpl) < 0)) {
      return invalid("a part is not less than one of the unit before it", "compoundOrder")
    }
  }
  // The parts after the first carry no sign: they add to its magnitude
  for (let i = values.length - 2; i > 0; i--) total = add(total, values[i], false) as QuantityImpl
  return add(negative ? negateImpl(total) : total, first, false)
}

const negateImpl = (self: QuantityImpl): QuantityImpl =>
  unchecked(self.unit, negateDigits(self.digits), self.exponent) as QuantityImpl

// One amount: rearranged when the codec reads a unit before it or parentheses, then matched
const readSingle = (lexicon: Lexicon, input: string): Quantity => {
  const notation = lexicon.notation
  const read = notation.read
  // Only codecs that read these forms pay for looking for them; a fraction is read after the unit too (`h 1/3`)
  const text =
    read.unitBefore || read.parentheses || notation.position === "before" || notation.negative === "parentheses"
      ? rearranged(notation, input)
      : input
  if (read.fractions || writesFractions(notation)) {
    const fraction = readFraction(lexicon, input) ?? (text === input ? undefined : readFraction(lexicon, text))
    if (fraction !== undefined) return fraction
  }
  return readMatched(lexicon, text, "")
}

// `n/d unit`: `n` of the unit divided by `d`, exactly; undefined when the text is not a fraction
const vulgarFractions: ReadonlyMap<string, readonly [number, number]> = new Map([
  ["½", [1, 2]],
  ["⅓", [1, 3]],
  ["⅔", [2, 3]],
  ["¼", [1, 4]],
  ["¾", [3, 4]],
  ["⅕", [1, 5]],
  ["⅖", [2, 5]],
  ["⅗", [3, 5]],
  ["⅘", [4, 5]],
  ["⅙", [1, 6]],
  ["⅚", [5, 6]],
  ["⅐", [1, 7]],
  ["⅛", [1, 8]],
  ["⅜", [3, 8]],
  ["⅝", [5, 8]],
  ["⅞", [7, 8]],
  ["⅑", [1, 9]],
  ["⅒", [1, 10]]
])

// A fraction read is held in its unit divided by its denominator (`1/60 h`: 1 of h/60, the very unit `min` is)
const readFraction = (lexicon: Lexicon, input: string): Quantity | undefined => {
  // A sign, an optional whole part, then `n/d` or a fraction character: `1/3 h`, `1 1/2 h`, `1½ h`, `½ h`
  const match =
    /^(\s*[-−–+]?)(?:(\d+)(?:[ \u00A0\u202F](?=\d+\/|[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅐⅛⅜⅝⅞⅑⅒])|(?=[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅐⅛⅜⅝⅞⅑⅒])))?(?:(\d+)\/(\d+)|([½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅐⅛⅜⅝⅞⅑⅒]))(?![\d/])(.*)$/s
      .exec(input)
  if (match === null) return undefined
  const [, sign, whole, n, denominatorText, character, rest] = match
  const vulgar = character === undefined ? undefined : vulgarFractions.get(character)!
  const d = BigInt(vulgar === undefined ? denominatorText : vulgar[1])
  if (d === BigInt(0)) return invalid("a zero denominator", "zeroDenominator")
  // After a whole part, a proper fraction only: `10 000/3` grouped by spaces is no `10 0/3`
  if (whole !== undefined && vulgar === undefined && (n.charCodeAt(0) === 48 || BigInt(n) >= d)) {
    return invalid("a whole part before an improper fraction", "improperFraction")
  }
  const numerator = BigInt(whole ?? 0) * d + BigInt(vulgar === undefined ? n : vulgar[0])
  // Read as the codec writes an integer, grouped: a strict codec takes it (`1234567/60 min`)
  const q = readSingle(lexicon, sign + groupDigits(`${numerator}`, lexicon.notation) + rest) as QuantityImpl
  // The amount is the numerator alone: decimals, groups, an exponent or another fraction after the denominator
  // (`1/3.5`, `1/3 000`, `1/3e2`, `3 4/5 6/7`, `1/3¾`) are refused, never joined to it
  const read = BigInt(q.digits)
  const signed = /[-−–]/.test(sign) ? -numerator : numerator
  if (
    q.exponent >= 0
      ? read * tenTo(q.exponent) !== signed
      : read !== signed * tenTo(-q.exponent)
  ) {
    return invalid("more digits after a fraction")
  }
  const unit = q.unit as UnitImpl
  return unchecked(
    factoredUnit(unit.dimension, unit.exponent, unit.numerator, unit.denominator * d),
    q.digits,
    q.exponent
  )
}

// Reads `input` with the codec's pattern; `part` quotes it in messages when it is a part of the text (a compound's)
const readMatched = (lexicon: Lexicon, input: string, part: string): Quantity => {
  const read = lexicon.notation.read
  const match = (lexicon.pattern ??= amountPattern(lexicon.notation)).exec(input)
  if (match === null) return invalid(`invalid amount${part}`)
  const [, sign, integer = "", fraction = "", e, power, superscript, rest] = match
  const digits = (lexicon.notation.group === "" ? integer : integer.replace(/\D/g, "")) + fraction
  if (digits === "") return invalid(`invalid amount${part}`)
  const exponent = e !== undefined
    ? readExponentText(e, read.maximumExponent)
    : power !== undefined
    ? readExponentText(power, read.maximumExponent)
    : superscript !== undefined
    ? readExponentText(
      Array.from(superscript, (c) => c === "⁻" ? "-" : internal.superscripts.get(c)).join(""),
      read.maximumExponent
    )
    : 0
  // Digits straight from the text: a number while it is exact, no BigDecimal on the way
  const magnitude = digits.length <= 15 ? Number(digits) : demote(BigInt(digits))
  const value = (sign === "-" || sign === "−" || sign === "–") && magnitude !== 0 ? negateDigits(magnitude) : magnitude
  const at = exponent - fraction.length || 0
  if (rest === undefined) {
    return read.unitless
      ? withinPrecision(lexicon, unchecked(one, value, at) as QuantityImpl)
      : invalid(`expected a unit after the amount${part}`)
  }
  // With spaces as group marks, `5 1/m` is also digits grouped: a unit one over a symbol is refused as ambiguous
  if (
    rest.charCodeAt(0) === 49 && rest.charCodeAt(1) === 47 && symbolCode(rest.codePointAt(2)) &&
    lexicon.notation.group !== "" && isSpaceCode(lexicon.notation.group.charCodeAt(0))
  ) {
    return invalid(
      `a unit starting with a digit after an amount grouped by spaces${part}`,
      "ambiguous"
    )
  }
  // Units repeat far more than amounts: the unit's text is looked up in the unit cache first
  const cached = unitsCache(lexicon).get(rest)
  if (cached !== undefined && Result.isSuccess(cached)) {
    return withinPrecision(lexicon, unchecked(cached.success, value, at) as QuantityImpl)
  }
  const unit = attempt(() => readUnit(lexicon, rest))
  if (Result.isSuccess(unit)) {
    const units = unitsCache(lexicon)
    if (rest.length <= cachedLength) internal.remember(units, parsedLimit, rest, unit)
    return withinPrecision(lexicon, unchecked(unit.success, value, at) as QuantityImpl)
  }
  // What looks like more of the amount is reported as such, not as an unknown unit
  if (/^[\d.,'’]/.test(rest)) {
    const hint = /^\d/.test(rest) && lexicon.notation.group === "" ? ": digit groups need a codec with grouping" : ""
    return invalid(`invalid amount${part}${hint}`)
  }
  throw unit.failure
}

// A character a symbol may hold (quantity-spec TV1): none of a number's, a product's or a power's
const symbolCode = (c: number | undefined): boolean =>
  c !== undefined && !isSpaceCode(c) && !/[\p{Nd}\p{No}\s+\-−–.,'’()·*/^×⁻]/u.test(String.fromCodePoint(c))

const readToken = (lexicon: Lexicon, token: string): Unit =>
  lexicon.tokens.get(token) ??
    (lexicon.notation.read.anyCase ? foldedTokens(lexicon).get(caseKey(token)) : undefined) ??
    // A token that cannot be a symbol is no unknown one: the text is not one the grammar reads
    invalid(
      `unknown unit ${JSON.stringify(token)}`,
      token !== "" && Array.from(token).every((c) => symbolCode(c.codePointAt(0))) ? "unknownSymbol" : undefined
    )

const foldedTokens = (lexicon: Lexicon): Map<string, Unit> => {
  if (lexicon.folded !== undefined) return lexicon.folded
  const folded = new Map<string, Unit>()
  for (const [token, unit] of lexicon.tokens) {
    const key = caseKey(token)
    if (!folded.has(key)) folded.set(key, unit)
  }
  return lexicon.folded = folded
}

const readExponent = (input: string): number =>
  internal.readExponent(input) ?? invalid(`invalid exponent ${JSON.stringify(input)}`)

// Trailing superscript digits are an exponent: `m²`, `m⁻¹`, `m¹⁰`
// A unit's exponent is at most 1000, whatever the profile: no physical unit has a larger one, and its power is
// computed before its size can be bounded; a unit with a larger exponent is neither read nor written
const maximumUnitExponent = 1000

const boundedExponent = (n: number): number =>
  Math.abs(n) > maximumUnitExponent ? invalid(`an exponent past ${maximumUnitExponent} in a unit`, "range") : n

const readFactor = (lexicon: Lexicon, factor: string): Unit => {
  const parts = factor.split("^")
  if (parts.length === 2) {
    return raiseUnit(readToken(lexicon, parts[0]), boundedExponent(readExponent(parts[1])))
  }
  if (parts.length > 2) return invalid(`invalid factor ${JSON.stringify(factor)}`)
  let start = factor.length
  let exponent = ""
  while (start > 0) {
    const digit = internal.superscripts.get(factor[start - 1])
    if (digit === undefined) break
    exponent = digit + exponent
    start--
  }
  if (start === factor.length) return readToken(lexicon, factor)
  return raiseUnit(readToken(lexicon, factor.slice(0, start)), boundedExponent(readExponent(exponent)))
}

const readProduct = (lexicon: Lexicon, input: string): Unit =>
  input.split("·").reduce((acc: Unit, factor) => multiplyUnit(acc, readFactor(lexicon, factor)), one)

// A unit read from text, its power of ten bounded as the amount's exponent is
const readUnit = (lexicon: Lexicon, input: string): Unit => {
  const unit = readUnitUnbounded(lexicon, input)
  // The vocabulary's own units always read, whatever the bound
  const maximum = Math.max(lexicon.notation.read.maximumExponent, lexicon.largestScale)
  if (!(Math.abs(unit.exponent) <= maximum)) {
    return invalid(`the unit's power of ten exceeds the maximum of ${maximum} in absolute value`, "range")
  }
  return unit
}

const readUnitUnbounded = (lexicon: Lexicon, input: string): Unit => {
  // Spaces between units are products, when the codec reads them so
  const text = (lexicon.notation.read.spaceProduct && /\S\s+\S/.test(input)
    ? input.trim().replace(/\s+/g, "·")
    : input).replaceAll("*", "·")
  const unit = readUnitText(lexicon, text)
  // The kind its text names (VIM 1.2): a symbol the codec gives one (`Gy`, `N·m`), or a ratio of one dimension
  // written as one (`m/m`, `µm/m`: the SI Brochure's Table 4 tells angle apart from other length ratios)
  const kind = lexicon.kinds?.get(text) ?? ratioKind(lexicon, unit, text)
  return kind === undefined ? unit : withKind(unit, kind)
}

// A ratio of one dimension written as one (`m/m`, `µm/m`): a dimensionless unit over a denominator of a dimension
// (not `1/m`, nor `%/‰`), its kind that dimension's ratio
const ratioKind = (lexicon: Lexicon, unit: Unit, text: string): string | undefined => {
  const parts = text.split("/")
  if (parts.length !== 2 || /[()·]/.test(text) || !Dimension.isDimensionless(unit.dimension)) return undefined
  const denominator = readFactor(lexicon, parts[1]).dimension
  return Dimension.isDimensionless(denominator) ? undefined : `ratio of ${Dimension.format(denominator)}`
}

const readUnitText = (lexicon: Lexicon, text: string): Unit => {
  const parts = text.split("/")
  switch (parts.length) {
    case 1:
      return readProduct(lexicon, parts[0])
    case 2: {
      const [numerator, denominator] = parts
      if (numerator.includes("(") || numerator.includes(")")) return invalid("parentheses only around a denominator")
      const n = numerator === "1" ? one : readProduct(lexicon, numerator)
      // Several factors below the solidus in parentheses, as the SI writes them (`J/(kg·K)`); none nested
      if (denominator.startsWith("(") && denominator.endsWith(")")) {
        const inner = denominator.slice(1, -1)
        if (inner === "" || inner.includes("(") || inner.includes(")")) {
          return invalid("one pair of parentheses, not empty")
        }
        return divideUnit(n, readProduct(lexicon, inner))
      }
      if (denominator.includes("(") || denominator.includes(")")) {
        return invalid("parentheses around the whole denominator")
      }
      if (denominator.includes("·")) {
        return invalid("a denominator of several factors is in parentheses: `a/(b·c)`, not `a/b·c`")
      }
      return divideUnit(n, readFactor(lexicon, denominator))
    }
    default:
      return invalid("at most one `/` is allowed")
  }
}

// A cached result first, with no allocation
// The reading options in the order a refusal names them (quantity-spec TR25)
const readingFlags = [
  "scientific",
  "timesTen",
  "plus",
  "unicodeMinus",
  "bareFraction",
  "trailingPoint",
  "leadingZeros",
  "extraSpace",
  "attachedUnit",
  "lookalikes",
  "ungrouped",
  "unitless",
  "unitBefore",
  "parentheses",
  "anyCase",
  "compound",
  "fractions",
  "spaceProduct"
] as const

// Refusals of a text whose form the codec reads: nothing another reading would change
const textReasons: ReadonlySet<string | undefined> = new Set<ReadingReason | undefined>([
  "range",
  "ambiguous",
  "zeroDenominator",
  "improperFraction",
  "compoundOrder",
  "excessDecimals"
])

// The ASCII digits, and the decimal digits of every other script
const otherDigits = /(?![0-9])\p{Nd}/u

// Read under the codec's notation with more reading options: whether the text's form is read (read, or refused for
// a reason of the text itself), or the reason it is not
const readsWith = (lexicon: Lexicon, input: string, flags: ReadonlyArray<string>): ReadingReason | true => {
  const read: Record<string, unknown> = { ...lexicon.notation.read }
  for (const flag of flags) read[flag] = true
  const wider = new Lexicon(
    lexicon.dimensions,
    lexicon.tokens,
    lexicon.names,
    { ...lexicon.notation, read: read as Reading },
    lexicon
  )
  try {
    readAmount(wider, input)
    return true
  } catch (error) {
    // readAmount is a reader: it names reading reasons only (writing reasons come from the writers alone)
    const reason = (error as QuantityError).reason as ReadingReason | undefined
    return isTextReason(reason) ? true : reason ?? "syntax"
  }
}

// Why a text is refused (quantity-spec TR25): the reason of the text itself; else the first reading option, in
// order, of the smallest set of them that would read its form; else unknownSymbol, noAmount (a unit alone), syntax
// A reason of the text itself, not of the codec's readings (a writing reason is never one)
const isTextReason = (reason: QuantityError["reason"]): reason is ReadingReason =>
  reason !== undefined && textReasons.has(reason)

// What each reading option reads, for the message of a text only it would read (quantity-spec TR1-TR18)
const readingForms: { readonly [flag in typeof readingFlags[number]]: string } = {
  scientific: "an exponent (5e3)",
  timesTen: "a power of ten (5×10^3)",
  plus: "a plus sign",
  unicodeMinus: "a minus sign other than '-'",
  bareFraction: "an amount starting with its decimal mark (.5)",
  trailingPoint: "an amount ending with its decimal mark (5.)",
  leadingZeros: "leading zeros",
  extraSpace: "extra spaces",
  attachedUnit: "a unit attached to its amount (5m)",
  lookalikes: "a look-alike of a space, a quote or a minus",
  ungrouped: "an amount without its digit groups",
  unitless: "an amount with no unit",
  unitBefore: "a unit before its amount",
  parentheses: "an amount in parentheses",
  anyCase: "a unit in another letter case",
  compound: "a compound amount (1 h 30 min)",
  fractions: "a fraction (1/3)",
  spaceProduct: "units multiplied by a space (m s^-1)"
}

// A refusal's message from its reason, the one diagnosed (TR25), not the reader's first failure: the form and the
// option that reads it; a unit alone; else what the reader said, an amount the notation's marks would not read
const toldFor = (lexicon: Lexicon, named: ReadingReason, message: string): string => {
  const form = (readingForms as Record<string, string | undefined>)[named]
  if (form !== undefined) return `${form}: read with { read: { ${named}: true } }`
  if (named === "noAmount") return "a unit with no amount"
  if (named === "unknownSymbol" && !message.startsWith("unknown")) return "a symbol this codec does not know"
  return message.startsWith("invalid amount") && named === "syntax"
    ? `${message}: this codec reads amounts written as ${
      JSON.stringify(`1${lexicon.notation.group}234${lexicon.notation.decimal}5`)
    }; for another notation, make it with one of QuantityCodec.notations (${notationNames})`
    : message
}

const readingReason = (lexicon: Lexicon, input: string, reason: QuantityError["reason"]): ReadingReason => {
  const notation = lexicon.notation
  const read = notation.read
  if (input.length > read.maximumLength) return "range"
  if (otherDigits.test(input)) return "digits"
  if (isTextReason(reason)) return reason
  // What the codec reads by its notation, whatever its reading: what it writes
  const own = (flag: string) =>
    (read as Record<string, unknown>)[flag] === true ||
    (flag === "parentheses" && notation.negative === "parentheses") ||
    (flag === "unitBefore" && notation.position === "before") || (flag === "fractions" && writesFractions(notation))
  const missing = readingFlags.filter((flag) => !own(flag))
  const all = readsWith(lexicon, input, missing)
  if (all !== true) {
    // A unit alone fails to read as a quantity for its syntax, or its symbol, whatever the options: no amount
    const alone = attempt(() => readUnit(lexicon, input.trim()))
    return Result.isSuccess(alone) ? "noAmount" : all
  }
  // Sets of options by size, each in order: the first that reads names the option
  const search = (from: number, size: number, chosen: Array<string>): string | undefined => {
    if (size === 0) return readsWith(lexicon, input, chosen) === true ? chosen[0] : undefined
    for (let i = from; i <= missing.length - size; i++) {
      const found = search(i + 1, size - 1, [...chosen, missing[i]])
      if (found !== undefined) return found
    }
    return undefined
  }
  // the whole set reads the text (readsWith above): sets by size end there at the latest
  for (let size = 1;; size++) {
    const found = search(0, size, [])
    if (found !== undefined) return found as ReadingReason
  }
}

const withLexicon = <A>(
  label: string,
  input: string,
  vocabulary: Encoder | Decoder,
  cache: (lexicon: Lexicon) => Map<string, Result.Result<A, QuantityError>>,
  read: (lexicon: Lexicon, input: string) => A
): Result.Result<A, QuantityError> => {
  const lexicon = lexiconOf(vocabulary)
  const cached = cache(lexicon).get(input)
  return cached !== undefined ? cached : readAndCache(label, input, lexicon, cache, read)
}

// Kept apart from the cached path: its closure would make every call allocate a context
const readAndCache = <A>(
  label: string,
  input: string,
  lexicon: Lexicon,
  cache: (lexicon: Lexicon) => Map<string, Result.Result<A, QuantityError>>,
  read: (lexicon: Lexicon, input: string) => A
): Result.Result<A, QuantityError> => {
  const parsed = cache(lexicon)
  let result: Result.Result<A, QuantityError>
  // A direct try: no closures on the way
  try {
    result = Result.succeed(read(lexicon, input))
  } catch (error) {
    // The readers throw only QuantityError: a text cannot make a dimension's exponent leave the safe integers (a
    // factor's exponent is bounded by the reading, a text by its length)
    const { message, reason } = error as QuantityError
    const named = label === "Quantity" ? readingReason(lexicon, input, reason) : reason
    const told = label === "Quantity" ? toldFor(lexicon, named as ReadingReason, message) : message
    result = Result.fail(
      new QuantityError({
        message: `Invalid ${label} ${JSON.stringify(input)}: ${told}`,
        input,
        ...(named === undefined ? {} : { reason: named })
      })
    )
  }
  // Short inputs only: a cache must not keep large attacker-chosen strings alive
  if (input.length <= cachedLength) internal.remember(parsed, parsedLimit, input, result)
  return result
}

/**
 * A vocabulary or codec whose unit texts name kinds of quantity (VIM 1.2):
 * reading a text listed under a kind gives its unit naming that kind
 * (`QuantityUnit.withKind`), so quantities of two kinds are not added,
 * subtracted or compared.
 *
 * **Details**
 *
 * The texts are units as written (`Gy`, `N·m`), each read by the
 * vocabulary, each naming one kind: a kind is the meaning of a unit's name,
 * not of its dimension (`J` and `N·m`). A text named again names its
 * new kind. Values are written in texts of their kind, else of none, never
 * of another (quantity-spec D88). A ratio of one dimension written as one
 * (`m/m`) names its own kind, `ratio of m`, in every codec. `QuantitySI`'s codecs name the
 * SI's kinds.
 *
 * **Example** (Absorbed dose and dose equivalent)
 *
 * ```ts import.meta.vitest
 * import { QuantityCodec } from "@lescommitters/effect-quantity"
 *
 * const Dose = QuantityCodec.withKinds(
 *   QuantityCodec.vocabulary({ m: {}, s: {}, "m^2·s^-2": { Gy: 0, Sv: 0 } }),
 *   { Gy: "absorbed dose", Sv: "dose equivalent" }
 * )
 * QuantityCodec.decodeUnsafe("2 Sv", Dose).unit.kind // => "dose equivalent"
 * ```
 *
 * @stability unstable
 * @category combinators
 * @since 0.7.0
 */
export const withKinds: {
  (kinds: { readonly [text: string]: string }): <C extends Decoder>(self: C) => C
  <C extends Decoder>(self: C, kinds: { readonly [text: string]: string }): C
} = dual(2, (self: Decoder, kinds: { readonly [text: string]: string }): Decoder => {
  const lexicon = lexiconOf(self)
  const next = new Lexicon(lexicon.dimensions, lexicon.tokens, lexicon.names, lexicon.notation, lexicon)
  next.encoder = lexicon.encoder
  for (const [text, kind] of Object.entries(kinds)) {
    // a kind has a name (quantity-spec D89); a text the vocabulary does not read names nothing: refused now, not at
    // the first read
    if (kind === "") invalid(`${JSON.stringify(text)} names a kind with no name`)
    readUnitText(next, text)
  }
  const map = new Map([...lexicon.kinds ?? [], ...Object.entries(kinds)])
  next.kinds = map
  // its units, by symbol, name their kinds: `units.Gy` is the unit `Gy` reads
  const units: { [token: string]: Unit } = { ...lexicon.units }
  for (const [text, kind] of map) if (units[text] !== undefined) units[text] = withKind(units[text], kind)
  ;(next as { units: UnitTable }).units = units
  return next as unknown as Decoder
})

/**
 * Reads a unit from text through a declared vocabulary, failing with
 * `QuantityError` for unknown tokens, invalid syntax, or an invalid
 * vocabulary.
 *
 * **Details**
 *
 * The text is factors joined by `·` or `*`, optionally followed by one `/` and
 * a single factor (`a/b·c` and `a/b/c` are ambiguous and refused). A factor is
 * a token, `token^n`, or a token with superscript digits (`m²`, `m⁻¹`). A
 * token is one of the vocabulary's symbols, or else one of its declared
 * dimension names at scale `0`. `1` is accepted only as a whole numerator
 * (`1/s`). No whitespace is allowed.
 *
 * Symbol and dimension names must satisfy `Dimension.isValidName`. The
 * result's dimension is known only at runtime.
 *
 * **Example** (Reading finance jargon)
 *
 * ```ts import.meta.vitest
 * import { Result } from "effect"
 * import { QuantityCodec, QuantityUnit } from "@lescommitters/effect-quantity"
 *
 * const vocabulary = QuantityCodec.vocabulary({ EUR: { "€": 0, "k€": 3 }, seat: {}, "1": { "%": -2 } })
 *
 * QuantityUnit.format(QuantityUnit.parseUnsafe("k€/seat", vocabulary)) // => "EUR·seat^-1×10^3"
 * QuantityUnit.format(QuantityUnit.parseUnsafe("€·%", vocabulary)) // => "EUR×10^-2"
 * Result.isFailure(QuantityUnit.parse("k$", vocabulary)) // => true
 * ```
 *
 * @see {@link parseUnitUnsafe} for throwing validation
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const parseUnit: {
  (decoder: Decoder): (input: string) => Result.Result<Unit, QuantityError>
  (input: string, decoder: Decoder): Result.Result<Unit, QuantityError>
} = dual(
  2,
  (input: string, vocabulary: Decoder): Result.Result<Unit, QuantityError> =>
    withLexicon("Unit", input, vocabulary, unitsCache, readUnit)
)

/**
 * Reads a unit from text through a declared vocabulary and throws
 * `QuantityError` for invalid input.
 *
 * @see {@link parseUnit} for non-throwing validation
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const parseUnitUnsafe: {
  (decoder: Decoder): (input: string) => Unit
  (input: string, decoder: Decoder): Unit
} = dual(2, (input: string, vocabulary: Decoder): Unit => Result.getOrThrow(parseUnit(input, vocabulary)))

const readQuantity = (lexicon: Lexicon, input: string): Quantity => readAmount(lexicon, input)

/**
 * Reads a quantity from text through a declared vocabulary, failing with
 * `QuantityError` for an invalid amount, unit, or vocabulary.
 *
 * **Details**
 *
 * The text is a decimal amount, optionally followed by one space and a unit
 * in the syntax of `parseUnit`; an amount alone is dimensionless. The
 * result's dimension is known only at runtime.
 *
 * @see {@link encode} for the inverse operation
 * @see {@link refine} for typing the result
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const decode: {
  <Units extends UnitTable>(
    decoder: Decoder<Units>
  ): (input: string) => Result.Result<Quantity<Decoded<Units>>, QuantityError>
  <Units extends UnitTable>(
    input: string,
    decoder: Decoder<Units>
  ): Result.Result<Quantity<Decoded<Units>>, QuantityError>
} = dual(
  2,
  (input: string, decoder: Decoder): Result.Result<Quantity, QuantityError> => {
    const lexicon = lexiconOf(decoder)
    const length = input.length
    // Texts just read come back: a slot chosen without hashing, then one comparison
    const slot = length === 0 ? 0 : (length * 31 + input.charCodeAt(0) + input.charCodeAt(length - 1) * 7) & 15
    const recent = lexicon.recent ??= new Array(32)
    if (recent[slot << 1] === input) return recent[(slot << 1) + 1]
    // A usual text is read faster than a fresh one is hashed for the cache: the cache keeps the other forms
    const simple = length <= lexicon.notation.read.maximumLength ? readSimpleOrNot(lexicon, input) : undefined
    const result = simple !== undefined
      ? Result.succeed(simple)
      : withLexicon("Quantity", input, decoder, quantitiesCache, readQuantity)
    if (length <= cachedLength) {
      recent[slot << 1] = input
      recent[(slot << 1) + 1] = result
    }
    return result
  }
)

// The fast paths, or undefined: whatever they would refuse, the full reader reads and reports
const readSimpleOrNot = (lexicon: Lexicon, input: string): Quantity | undefined => {
  try {
    const simple = readSimple(lexicon, input)
    if (simple !== undefined || !lexicon.notation.read.compound) return simple
    const parts = compoundParts(input)
    return parts === undefined ? undefined : readCompound(lexicon, parts)
  } catch {
    return undefined
  }
}

/**
 * Reads a quantity from text through a declared vocabulary and throws
 * `QuantityError` for invalid input.
 *
 * @see {@link decode} for non-throwing validation
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const decodeUnsafe: {
  <Units extends UnitTable>(decoder: Decoder<Units>): (input: string) => Quantity<Decoded<Units>>
  <Units extends UnitTable>(input: string, decoder: Decoder<Units>): Quantity<Decoded<Units>>
} = dual(2, (input: string, decoder: Decoder): Quantity => Result.getOrThrow(decode(input, decoder)))

// What other internal modules use of this one. They import these aliases, never the declarations: V8 reads an
// exported binding through a checked module cell on every use, even inside its own module, and on hot paths that
// costs inlining (sum ran ~20% slower). Hot paths stay within one module for the same reason.
export const isDigitCode$ = isDigitCode
export const maximumUnitExponent$ = maximumUnitExponent
