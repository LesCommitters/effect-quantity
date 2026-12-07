// The value of a limit case, checked as the specification states it (quantity-spec D58): by equality with its normal
// form `q · 10^e` (`limit.far`), or by every probe where it is too large to write (`limit.probes`). A value is taken in
// the library's own form, `sign · digits · 10^e · f/h` (amount, power of ten, unit factor), never expanded.

/** A value as the library holds it: `sign · digits · 10^e · f/h`, `digits`, `f`, `h` positive. */
export interface Held {
  readonly sign: 1 | -1 // a zero's sign is read from its digits, 0
  readonly digits: bigint
  readonly e: bigint
  readonly f: bigint
  readonly h: bigint
}

/** The probes this runner computes, by the names of the specification's catalogue (spec/probes.json). */
export const implemented = [
  "sign",
  "order",
  "leading",
  "nu2",
  "nu5",
  "unit2",
  "unit5",
  "lengthNum",
  "lengthDen",
  "residues"
] as const

const M64 = 1n << 64n
const M5 = 5n ** 28n
const gcd = (a: bigint, b: bigint): bigint => {
  while (b !== 0n) [a, b] = [b, a % b]
  return a < 0n ? -a : a
}
const mod = (a: bigint, m: bigint) => {
  const r = a % m
  return r < 0n ? r + m : r
}
const modinv = (a: bigint, m: bigint): bigint => {
  let [r0, r1, s0, s1] = [mod(a, m), m, 1n, 0n]
  while (r1 !== 0n) {
    const q = r0 / r1
    ;[r0, r1] = [r1, r0 - q * r1]
    ;[s0, s1] = [s1, s0 - q * s1]
  }
  if (r0 !== 1n) throw new Error("not invertible")
  return mod(s0, m)
}
const modpow = (b: bigint, e: bigint, m: bigint): bigint => {
  let r = 1n
  b = mod(b, m)
  while (e > 0n) {
    if (e & 1n) r = r * b % m
    b = b * b % m
    e >>= 1n
  }
  return r
}
const modpowS = (b: bigint, e: bigint, m: bigint) => e < 0n ? modpow(modinv(b, m), -e, m) : modpow(b, e, m)
const pow10 = (k: number): bigint => 10n ** BigInt(k)
const bitLen = (m: bigint) => {
  const s = m.toString(16)
  return (s.length - 1) * 4 + (32 - Math.clz32(parseInt(s[0], 16)))
}
// ⌊log₁₀ m⌋ for m > 0, from the binary length, corrected (a decimal text of a million digits is slow to build)
const floorLog10 = (m: bigint): number => {
  if (m < 1n << 52n) return m.toString().length - 1
  let k = Math.floor((bitLen(m) - 1) * 0.30102999566398114)
  while (m >= pow10(k + 1)) k++
  while (m < pow10(k)) k--
  return k
}
const nu2 = (n: bigint): number => bitLen(n & -n) - 1
// the 5-adic valuation by squaring: divide by 5^(2^i) from the largest power that divides
const strip5 = (n: bigint): [bigint, number] => {
  if (n % 5n !== 0n) return [n, 0]
  const pw = [5n]
  while (n % (pw[pw.length - 1] ** 2n) === 0n) pw.push(pw[pw.length - 1] ** 2n)
  let count = 0
  for (let i = pw.length - 1; i >= 0; i--) {
    if (n % pw[i] === 0n) {
      n /= pw[i]
      count += 2 ** i
    }
  }
  while (n % 5n === 0n) {
    n /= 5n
    count++
  }
  return [n, count]
}
// n = a · 2^c2 · 5^c5, a coprime to 10
const strip = (n: bigint): [bigint, bigint, bigint] => {
  const c2 = nu2(n)
  n >>= BigInt(c2)
  const [a, c5] = strip5(n)
  return [a, BigInt(c2), BigInt(c5)]
}
const floorLog10Ratio = (a: bigint, b: bigint): number => {
  const m = floorLog10(a) - floorLog10(b)
  return m >= 0 ? (a >= b * pow10(m) ? m : m - 1) : (a * pow10(-m) >= b ? m : m - 1)
}

/** The probes of a held value, written as the specification writes them: every integer a decimal text. */
export const probesOf = (v: Held, primes: ReadonlyArray<bigint>): Record<string, unknown> => {
  let { f, h } = v
  const g1 = gcd(f, h)
  f /= g1
  h /= g1
  const D = v.digits
  const g = gcd(h, D % h)
  const Dg = D / g
  const H0 = h / g
  const [a, a2, a5] = strip(Dg * f)
  const [b, b2, b5] = strip(H0)
  const x = a2 - b2 + v.e
  const y = a5 - b5 + v.e
  const t = x < y ? x : y
  const u = Number(x - t)
  const w = Number(y - t)
  const c = (a << BigInt(u)) * (w ? 5n ** BigInt(w) : 1n)
  const L0 = floorLog10Ratio(c, b)
  const sgn = BigInt(v.sign)
  const sh = 29 - L0
  const lead = sh >= 0 ? c * pow10(sh) / b : (c / pow10(-sh)) / b
  let lenN: bigint
  let lenD: bigint
  if (t >= 0n) {
    lenN = t + BigInt(floorLog10(c))
    lenD = BigInt(floorLog10(b))
  } else {
    const T = -t
    const i = BigInt(u) < T ? BigInt(u) : T
    const j = BigInt(w) < T ? BigInt(w) : T
    const n1 = a * (1n << (BigInt(u) - i)) * 5n ** (BigInt(w) - j)
    const p2 = T - i
    const q5 = T - j
    const mn = p2 < q5 ? p2 : q5
    const d1 = b * (1n << (p2 - mn)) * 5n ** (q5 - mn)
    lenN = BigInt(floorLog10(n1))
    lenD = mn + BigInt(floorLog10(d1))
  }
  const unit2 = mod(sgn * (a % M64) * modinv(b, M64) * modpowS(5n, y, M64), M64)
  const unit5 = mod(sgn * (a % M5) * modinv(b, M5) * modpowS(2n, x, M5), M5)
  const residues = primes.map((p) => ({
    prime: String(p),
    residue: H0 % p === 0n
      ? "∞"
      : String(mod(sgn * ((Dg % p) * f % p) * modinv(H0, p) * modpowS(10n, v.e, p), p))
  }))
  return {
    sign: String(v.sign),
    order: String(t + BigInt(L0)),
    leading: lead.toString(),
    nu2: String(x),
    nu5: String(y),
    unit2: String(unit2),
    unit5: String(unit5),
    lengthNum: String(lenN),
    lengthDen: String(lenD),
    residues
  }
}

/** The normal form `q · 10^e` of a held value: `q`'s denominator coprime to 10, its numerator not a multiple of 10. */
export const farOf = (v: Held): { sign: string; num: bigint; den: bigint; exponent: bigint } => {
  if (v.digits === 0n) return { sign: "0", num: 0n, den: 1n, exponent: 0n }
  let num = v.digits * v.f
  let den = v.h
  const g = gcd(num, den)
  num /= g
  den /= g
  let e = v.e
  const [b, i, j] = strip(den)
  const m = i > j ? i : j
  num *= (1n << (m - i)) * 5n ** (m - j)
  den = b
  e -= m
  const [a, n2, n5] = strip(num)
  const z = n2 < n5 ? n2 : n5
  num = a * (1n << (n2 - z)) * 5n ** (n5 - z)
  e += z
  return { sign: String(v.sign), num, den, exponent: e }
}

/**
 * Whether a library's value is the limit the case states. A limit naming a probe this runner lacks fails loudly: the
 * catalogue grew, and the runner must follow it.
 */
export const holds = (limit: any, v: Held): boolean => {
  if (limit?.far !== undefined) {
    const x = farOf(v)
    // more than a thousand digits cannot equal a written term: decided on the binary length, no text built
    if (bitLen(x.num) > 3400 || bitLen(x.den) > 3400) return false
    return x.sign === limit.far.sign && String(x.num) === limit.far.num && String(x.den) === limit.far.den &&
      String(x.exponent) === limit.far.exponent
  }
  if (limit?.probes !== undefined) {
    for (const k of Object.keys(limit.probes)) {
      if (!(implemented as ReadonlyArray<string>).includes(k)) {
        throw new Error(`probe ${k}: not implemented by the runner`)
      }
    }
    for (const k of implemented) if (!(k in limit.probes)) throw new Error(`probe ${k}: not stated by the case`)
    const primes = limit.probes.residues.map((r: { prime: string }) => BigInt(r.prime))
    const mine = probesOf(v, primes)
    return implemented.every((k) => JSON.stringify(mine[k]) === JSON.stringify(limit.probes[k]))
  }
  throw new Error(`a limit value neither far nor probes: ${JSON.stringify(limit).slice(0, 80)}`)
}
