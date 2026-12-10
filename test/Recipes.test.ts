// The README's recipes are the files of examples/recipes, quoted whole: each is run here, and the README is held to
// quote each one exactly, so that what a newcomer copies runs
import { describe, it } from "@effect/vitest"
import { assertTrue } from "@effect/vitest/utils"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dirname, "..")
const folder = join(root, "examples", "recipes")
const readme = readFileSync(join(root, "README.md"), "utf8")

describe("README recipes", () => {
  const files = readdirSync(folder).filter((f) => f.endsWith(".ts")).sort()

  it("has the recipes of a first contact", () => {
    assertTrue(
      [
        "cart.ts",
        "compound.ts",
        "currencies.ts",
        "display.ts",
        "money.ts",
        "reading.ts",
        "storage.ts",
        "temperature.ts"
      ].every((f) => files.includes(f))
    )
  })

  for (const file of files) {
    it(file, async () => {
      // runs its assertions
      await import(join(folder, file))
      const code = readFileSync(join(folder, file), "utf8")
      assertTrue(readme.includes("```ts\n" + code + "```"), `the README quotes ${file} as it is`)
    })
  }
})
