import { describe, it } from "@effect/vitest"
import { deepStrictEqual } from "@effect/vitest/utils"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dirname, "..")
const version: string = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version
const newer = (a: string, b: string): boolean => {
  const [x, y] = [a.split(".").map(Number), b.split(".").map(Number)]
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]
  return false
}

describe("package", () => {
  // A @since past the package's version reads as an unreleased API, and copied tags drift from the releases
  it("dates every API at or before the package's version", () => {
    const late: Array<string> = []
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name)
        if (entry.isDirectory()) walk(path)
        else if (path.endsWith(".ts")) {
          for (const [, since] of readFileSync(path, "utf8").matchAll(/@since (\d+\.\d+\.\d+)/g)) {
            if (newer(since, version)) late.push(`${path.slice(root.length + 1)}: @since ${since}`)
          }
        }
      }
    }
    walk(join(root, "src"))
    deepStrictEqual([...new Set(late)], [])
  })

  // An example fenced without the marker is never run by the documentation tests, so it may stop being true
  it("runs every TypeScript example in the sources", () => {
    const unrun: Array<string> = []
    for (const file of readdirSync(join(root, "src"), { recursive: true, encoding: "utf8" })) {
      if (!file.endsWith(".ts")) continue
      readFileSync(join(root, "src", file), "utf8").split("\n").forEach((line, i) => {
        if (/^\s*\*\s*```(ts|typescript)\b/.test(line) && !line.includes("import.meta.vitest")) {
          unrun.push(`src/${file}:${i + 1}`)
        }
      })
    }
    deepStrictEqual(unrun, [])
  })
})
