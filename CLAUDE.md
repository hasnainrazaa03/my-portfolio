# Working on this repo

Hasnain Raza's portfolio: a React 19 + Vite 7 + TypeScript single-page app on Vercel, with serverless functions under `api/` (chat, fit, github, analytics, health, csp-report). Live at https://hasnainrazaa.vercel.app. README.md explains the architecture; this file is how to change it safely.

## The feedback loop

Every change goes through checks until they are green, and only then becomes a commit.

1. Make the change on a branch, never on `main`.
2. Run the **verifier** agent (`.claude/agents/verifier.md`), or `npm run verify` yourself.
3. Depending on what changed, also run:
   - **chat-evaluator** for `api/`, `src/constants.ts`, `src/data/` or `evals/`
   - **ui-reviewer** for anything under `src/components/`, styles, or `index.html`
   - **content-checker** for `src/constants.ts`, `src/data/`, the résumé, or chat persona text
4. Fix what they report and re-run until green, then commit.
5. Open a pull request. On the Vercel preview, `.github/workflows/preview.yml` runs the E2E suite and, for chat or content changes, the golden chat eval, and posts its scorecard on the PR.
6. Before the owner merges, run the **pre-merge** agent on the PR. Merging deploys to the live site, so it tests the PR as a local copy of production (`npm run test:local`: every CI check, `vercel dev --local` with the built site and real functions, the full E2E suite, the chat eval, screenshots beside production), reads the PR's checks, and answers GO or NO-GO with a short list for the owner to try by hand (`npm run serve:local`).
7. The owner merges one PR at a time, only on GO, and lets it deploy before the next is tested on top of the new `main`. After deploy, `production.yml` re-checks the live site daily, including two live chat questions; `chat-fallback.yml` checks the fallback providers weekly.

Known defects are written down, not hidden:
- `src/__tests__/knownDefects.test.js` holds code-level defects as `it.fails`. When you fix one, its test turns red: change it to `it(...)` in the same commit.
- `evals/chat/golden.json` holds answer-level defects under `known`. When the eval reports one as fixed, delete its entry.

## Commands

| Command | What it does |
| --- | --- |
| `npm run verify` | Every CI step in order, one summary table (`-- --no-e2e` to skip Playwright) |
| `npm run test:run` | Unit and component tests (Vitest) |
| `npm run test:e2e` | Playwright against the built site (`npm run build` first) |
| `npm run test:local` | The pre-merge test: a local copy of production, E2E, chat eval (`-- --suite full` for chat changes) and screenshots; reports in `.local-test/` |
| `npm run serve:local` | Build and serve that local copy at http://localhost:3000, to try by hand |
| `npm run eval:chat -- --base <url>` | Golden chat eval against a deployment; needs `EVAL_TOKEN` |
| `npm run review:ui -- --serve --compare https://hasnainrazaa.vercel.app` | Screenshots and runtime problems, before and after |
| `npm run knowledge:build` / `knowledge:check` | Regenerate / check the chat's career corpus |

## House rules

- Commits: conventional prefixes (`feat`, `fix`, `test`, `ci`, `chore`, `docs`, `refactor`); the body says why. No `Co-Authored-By` trailer.
- Relative imports inside `api/` end in `.js`. Vercel runs each handler as ESM without bundling; an extensionless import takes every endpoint down. `apiEsmImports.test.js` enforces it.
- A raster image added to `public/` needs a `.webp` sibling, or `LazyImage` serves a broken `<source>` (README, "Asset pipeline").
- Site content has one source: `src/constants.ts`, plus two companions keyed by project title that stay out of the entry bundle: `src/data/caseStudies.ts` (case-study prose) and `src/data/architectures.ts` (diagrams). The chat's system prompt is generated from it plus `src/data/careerKnowledge.generated.ts`; do not hand-edit facts into `api/chat.ts`.
- Never call `/api/chat` or `/api/fit` unmocked from a test. They cost money, spend the rate limit and write to the analytics table. Use `scripts/evalChat.js` with `EVAL_TOKEN`.
- `npm run test:local` reads `.env.local`, which needs only `ANTHROPIC_API_KEY` and a local `EVAL_TOKEN`. It never passes the analytics, Redis or Sentry credentials to the local server, so local runs write nothing to production's data. Never print `.env.local`.
- Claude model IDs and their request shapes change; `tuningFor` in `api/_lib/llm.ts` must accept the configured `ANTHROPIC_MODEL`.
- Every factual claim on the site must be supported by the owner's master documents (private, outside this repo) and résumé. The repo is public: never copy private master text into it beyond what the site already publishes.
- `_roadmap/` and `AUDIT_CHECKLIST.md` are local planning notes and are gitignored.
