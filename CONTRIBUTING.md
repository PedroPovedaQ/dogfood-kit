# Contributing

Thanks for helping. Bug reports, documentation fixes, new examples and code are all welcome.

## Setup

You need Node 24 or newer.

```sh
git clone https://github.com/PedroPovedaQ/dogfood-kit.git
cd dogfood-kit
corepack enable
pnpm install
pnpm exec playwright install chromium
pnpm check
```

`pnpm check` runs everything CI runs:

| Command | What it does |
| --- | --- |
| `pnpm test` | The test suite (`node --test`). No model key or database needed. |
| `pnpm typecheck` | Regenerates `types/` from the JSDoc in `src/`, then compiles a small TypeScript consumer against them |
| `pnpm smoke` | The Chromium smoke example |

## Making a change

1. Open an issue first for anything larger than a small fix, so we can agree on the approach.
2. Add or update a test. Behaviour around confinement, budgets and verification always needs one.
3. If you changed a public signature or its JSDoc, run `pnpm build:types` and commit the updated `types/` folder. CI fails when it is out of date.
4. Add a line to `CHANGELOG.md` under an "Unreleased" heading.
5. Open a pull request and fill in the template.

## Ground rules for the code

- **No runtime dependencies.** The library uses Node built-ins only. Playwright is an optional peer dependency.
- **Workers are untrusted.** Never evaluate worker output in the coordinator process, widen what crosses the sandbox bridge without a test, or put secrets, answer keys or grader data in a prompt.
- **No app-specific code.** Anything that knows about a particular product belongs in that product's adapter.
- **Unknown is not zero.** Missing costs are charged in full and missing metrics are reported as unknown.
- Keep the style of the file you are editing: ES modules, two spaces, single quotes, lines up to about 110 characters.

## Releasing (maintainers)

1. Update the version in `package.json` and move the changelog entries under the new version.
2. Tag and push: `git tag v0.2.0 && git push origin v0.2.0`.
3. The `Release` workflow runs the checks and publishes to npm with provenance.

Publishing needs an `NPM_TOKEN` repository secret (an npm automation token with publish rights, added under Settings → Secrets and variables → Actions). Until that secret exists the workflow still runs the checks, then skips publishing with a notice. After adding the secret, re-run the workflow for the tag to publish it.

## Conduct

This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md). Security problems go through [SECURITY.md](SECURITY.md), not public issues.
