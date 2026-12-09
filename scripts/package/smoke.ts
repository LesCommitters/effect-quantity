// Installs a packed tarball into an empty project, as a user would, and checks it works there:
// its types compile under strict settings, it runs, and a dimension error does not compile.
// Usage: node scripts/package/smoke.ts <path to the .tgz>
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const tarball = resolve(process.argv[2] ?? "")
const effect: string = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"))
  .peerDependencies.effect
const dir = mkdtempSync(join(tmpdir(), "effect-quantity-smoke-"))
const run = (command: string, args: ReadonlyArray<string>): string =>
  execFileSync(command, args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] })

writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "smoke", private: true, type: "module" }))
run("npm", ["install", "--no-audit", "--no-fund", "--silent", `effect@${effect}`, "typescript@5.9", `file:${tarball}`])
writeFileSync(
  join(dir, "tsconfig.json"),
  JSON.stringify({
    compilerOptions: {
      target: "ES2022",
      module: "NodeNext",
      strict: true,
      exactOptionalPropertyTypes: true,
      noEmit: true,
      skipLibCheck: false
    }
  })
)
writeFileSync(
  join(dir, "main.ts"),
  `import { BigDecimal, Result, Schema } from "effect"
import { Quantity, QuantitySchema, QuantitySI } from "@lescommitters/effect-quantity"

const { km, h, m, s } = QuantitySI.units
const of = (amount: string) => BigDecimal.fromStringUnsafe(amount)
const speed = Quantity.divide(Quantity.make(of("120"), km), Quantity.make(of("1.5"), h))
// a unit composed of symbols is known at runtime only
const kmh = Quantity.codec(QuantitySI.vocabulary, { unit: { "m·s^-1": "km/h" } } as Quantity.CodecOptions)
console.log(Quantity.isDefined(speed) ? Result.getOrThrow(Quantity.encode(speed, kmh)) : speed)
console.log(JSON.stringify(Schema.encodeUnknownSync(Schema.toCodecJson(QuantitySchema.Quantity))(Quantity.make(of("1.5"), km))))
// metres plus seconds: refused at compile time
export const refused = () =>
  // @ts-expect-error
  Quantity.sum(Quantity.make(of("1"), m), Quantity.make(of("1"), s))
`
)
run(join(dir, "node_modules", ".bin", "tsc"), ["-p", "."])
const output = run("node", ["--experimental-strip-types", "--no-warnings", "main.ts"])
const expected = `80 km/h\n{"amount":"1.5","dimension":"m","scale":3}\n`
if (output !== expected) {
  console.error(`the installed package printed:\n${output}\nexpected:\n${expected}`)
  process.exit(1)
}
console.log(`${tarball}: installs, type-checks and runs`)
