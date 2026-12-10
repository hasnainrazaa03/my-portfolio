# Contributing

Thanks for your interest in this project. This is primarily a personal portfolio, but bug reports, accessibility findings, and security disclosures are welcome.

## Ground rules

- **Be respectful.** Follow the spirit of the [Contributor Covenant](https://www.contributor-covenant.org/).
- **One concern per PR.** Smaller PRs ship faster.
- **No drive-by refactors.** Refactor-only PRs need to motivate why.

## Development setup

```bash
git clone https://github.com/hasnainrazaa03/my-portfolio.git
cd my-portfolio
npm install                  # no --legacy-peer-deps: peer conflicts are fixed, not overridden
cp .env.example .env.local   # then fill in keys; see README.md
npm run serve:local          # the built site + serverless functions, no Vercel login
# or
vercel dev                   # with hot reload (needs vercel login + vercel link)
# or
npm run dev                  # frontend only (chat / analytics will be offline)
```

## Before opening a PR

```bash
npm run verify                         # every CI step in order: lint, typecheck, content
                                       # gates, tests, build, bundle budget, deps, E2E
```

Before the PR is merged (merging deploys to the live site), it is run as a local copy of production with `npm run test:local` (`-- --suite full` for chat or content changes). The pre-merge agent in `.claude/agents/` runs it and gives a GO or NO-GO.

On the pull request, the Vercel preview gets the E2E suite and, if the change touches the chat or its content, the golden chat eval, whose scorecard is posted as a comment. If you fix a known defect, flip its test in `src/__tests__/knownDefects.test.js` from `it.fails` to `it`, or delete its `known` entry in `evals/chat/golden.json`. `CLAUDE.md` describes the full loop.

## What this project will not accept

- Removal of CSP, rate limiting, or input sanitization
- Content in `src/constants.ts` that the claim rules reject — every figure there traces to evidence
- Re-introduction of client-side context injection into the chat system prompt
- Logging of raw IPs, User-Agent strings, or referrers
- Dependencies that ship analytics or trackers
- Heavyweight UI frameworks (this is intentionally a small React + Vite app)

## Reporting security issues

**Do not open public issues for security vulnerabilities.** See [SECURITY.md](SECURITY.md).

## Style

- TypeScript, ES modules, modern React (hooks only — no class components). Relative imports under `api/` must end in `.js` — see the README.
- Tailwind utilities first; bespoke CSS only when utilities don't compose cleanly.
- Keep new files small (< 300 lines). Extract helpers into `src/services/` or `api/_lib/`.
- Tests live next to the suite they exercise in `src/__tests__/`.
