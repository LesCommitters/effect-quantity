// The library's own promise about refusals, beside the specification (which makes reasons normative, not messages):
// a refusal's message tells the reason it names, and how to read the text when a reading option would
const flags = new Set([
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
])

export const refusals = { support: 0, violations: [] as Array<string> }

// What a refusal of `input` for `reason` must say: the option to read it with, no amount for a unit alone, the
// input quoted once
export const messageTells = (input: string, reason: string | undefined, message: string): void => {
  refusals.support++
  const quoted = message.split(JSON.stringify(input)).length - 1
  const fault = quoted > 1
    ? "quotes the input more than once"
    : reason !== undefined && flags.has(reason) && !message.includes(`read: { ${reason}: true }`)
    ? `does not name the reading option ${reason}`
    : reason === "unknownSymbol" && !/unknown|does not know/.test(message)
    ? "does not say the symbol is unknown"
    : reason === "noAmount" && !message.includes("no amount")
    ? "does not say there is no amount"
    : undefined
  const what = `${JSON.stringify(input)} (${reason}): ${fault}: ${message}`
  if (fault !== undefined && !refusals.violations.includes(what)) refusals.violations.push(what)
}
