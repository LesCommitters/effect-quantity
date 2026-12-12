# Contributing

## Checks

```sh
pnpm install
pnpm check        # types (effect-tsgo)
pnpm lint         # oxlint and dprint
pnpm vitest run   # tests, the conformance suite included
pnpm test-types   # type tests (tstyche)
pnpm doctest      # documentation examples
```

Releases are made by CI from a tag: push `v<version>` matching `package.json`, and the release workflow runs every
check, builds and packs the package, installs it in an empty project, and attaches it to a GitHub release and publishes it to npm by trusted
publishing (no npm token is stored), with provenance.

## Conformance

The library runs the public [quantity-spec](https://github.com/LesCommitters/quantity-spec) conformance suite under its
own profile (`quantity-ts`), vendored in `test/fixtures/quantity-spec` and pinned by release and SHA-256
(`pin.json`). Every case must agree; known disagreements, if any, are listed in `disagreements.txt` and the run must
find exactly those.

- `pnpm quantity-vendor <version>`: vendor a release of the suite (checked against its `SHA256SUMS`)
- `pnpm quantity-codegen`: regenerate `QuantitySI`'s vocabulary from the vendored specification; a test fails while it
  is stale
- `pnpm coverage-spec`: the coverage of the library by the conformance suite alone, which must be 100% (statements,
  branches, functions), with no exemption list. A branch the suite misses gets a case proposed to the specification,
  or is shown unreachable and removed.
