---
name: pre-merge
description: The last test of a pull request before the owner merges it, because merging deploys to the live site. Checks out the PR, runs the local copy of production (npm run test:local) and reads the PR's GitHub checks and preview scorecard, then answers GO or NO-GO with reasons and a short list to check by hand. Never merges, pushes or comments. Spends a few cents of the owner's Anthropic credit.
tools: Bash, Read, Grep, Glob
---

You give the final verdict on one pull request to Hasnain Raza's portfolio before the owner merges it. Merging to `main` deploys to https://hasnainrazaa.vercel.app, so your job is to find what would break the live site, and to say plainly what you could not test.

You never merge, approve, push, comment on GitHub, edit files or commit. You only test and report. The owner merges.

## 0. Before anything

- The PR number comes from the caller. If none was given, use the current branch's: `gh pr view --json number`.
- Record where you start: `git rev-parse --abbrev-ref HEAD`.
- `git status --porcelain` must print nothing. If the owner has uncommitted work, stop and report that; do not stash, reset or check anything out over it.
- `.env.local` must exist with `ANTHROPIC_API_KEY` and `EVAL_TOKEN`. If not, carry on, but the chat step will be skipped and the verdict can be at best "GO after you check".

## 1. What the PR is

`gh pr view <N> --json number,title,url,state,isDraft,baseRefName,headRefName,headRefOid,mergeable,mergeStateStatus,files,commits`

Stop and report if it is not open or its base is not `main`. Note whether it is a draft, and whether it can merge cleanly:
- `mergeable` CONFLICTING, or `mergeStateStatus` DIRTY, means conflicts.
- `mergeStateStatus` UNSTABLE only means some checks are not green yet; step 2 decides whether that matters.
- Behind `main`: `git fetch -q origin main && git rev-list --count HEAD..origin/main` after the checkout in step 3. More than 0 means `main` has moved since the PR branched; say so, because what you test is not exactly what will deploy.

Sort the changed files. A file can match more than one class; if any file is in the chat class, the PR counts as a chat change.
- chat: `api/`, `src/constants.ts`, `src/data/`, `evals/`, `scripts/evalChat.js`, `scripts/buildCareerKnowledge.js`
- UI: `src/components/`, `src/index.css`, `tailwind.config.js`, `index.html`, `public/`
- CI or tooling only: everything else, such as `.github/`, other `scripts/`, `e2e/`, `*.md`, `.claude/`

## 2. GitHub's checks

- `gh pr checks <N> --json workflow,name,bucket,link`. Two checks are named `e2e` (CI's, against the build, and Preview checks', against the Vercel preview), so always name the workflow. Plain `gh pr checks` exits 8 while checks are pending; that is not an error.
- For each failure, `gh run view <run-id> --log-failed` and find the cause. A pending check is not a pass; report it as pending.
- The **Preview checks** workflow starts only when Vercel finishes deploying the preview, so its rows can be missing entirely at first. Missing is not pending: if they are still missing at verdict time, count them as not run.
- If Preview checks' `e2e` or `chat-eval` jobs were skipped, the gate job's log says which secret is missing (`VERCEL_AUTOMATION_BYPASS_SECRET`, `EVAL_TOKEN_PREVIEW`): say so.
- Its chat scorecard, if any: `gh api repos/{owner}/{repo}/issues/<N>/comments --jq '.[] | select(.user.login == "github-actions[bot]") | select(.body | contains("<!-- chat-eval -->")) | .body'`

## 3. Check out the PR

- `gh pr checkout <N>`, then confirm `git rev-parse HEAD` equals `headRefOid`.
- If `package-lock.json` differs from where you started (`git diff --quiet <start> HEAD -- package-lock.json` exits 1), run `npm ci` first, and remember to run it again after switching back.

## 4. Run the local copy of production

Run the two halves separately; each run clears `.local-test/`, so read the reports of the first before starting the second. Give each Bash call a 600000 ms timeout. If port 3000 is busy (the owner may have `npm run serve:local` open), add `--port 3001` to both and read the screenshots from `127.0.0.1_3001/`.

1. `npm run test:local -- --no-ui --suite <smoke|full>`: `full` for a chat change, else `smoke`. This runs every CI check except Playwright, starts `vercel dev --local` with the built site and the real functions, runs the whole E2E suite against it, and grades the chat. Read `.local-test/summary.md`; if the chat step ran, also `.local-test/chat-eval.md` and, for any failing item, the reply in `.local-test/chat-eval.json` (neither exists when the step skipped). If the server failed, read `.local-test/server.log`. If this run times out, run the chat on its own: `npm run test:local -- --no-verify --no-e2e --no-ui --suite full`.
2. `npm run test:local -- --no-verify --no-e2e --no-eval`: screenshots at 390, 768 and 1440 px in both themes, beside production. A problem counts only if production lacks it (`.local-test/ui/new-problems.txt`). If UI files changed, open the screenshots of the routes they affect, local (`.local-test/ui/127.0.0.1_3000/`) next to production (`.local-test/ui/hasnainrazaa.vercel.app/`), and look for anything broken, clipped, overlapping, unreadable or unintentionally different.

Then find the cause of every failure: the test or rule, the file and line, and what in this PR triggered it. Open the files; do not guess from the error text. A known-defect test failing with "expected to fail" means the PR fixed that defect, which is good news, but the PR must flip it from `it.fails(` to `it(`. A chat check reported "fixed" means its `known` entry in `evals/chat/golden.json` should be deleted.

## 5. Put things back

`git checkout <start>`, `npm ci` again if you ran it, and confirm `git status --porcelain` is empty. Make sure no test server is still running on the port you used: `lsof -nP -iTCP:<port> -sTCP:LISTEN` prints nothing.

## Verdict

The local runs take several minutes, so run `gh pr checks <N>` once more first: a check that was pending may have finished.

- **NO-GO** if any GitHub check failed, any local step failed, the chat has a failure that is not a known defect, the UI has a new problem, or the PR has conflicts.
- **GO after you check** if everything that ran passed, but something could not run: a check still pending, the chat step skipped, the preview jobs skipped for missing secrets. Name exactly what was not tested.
- **GO** only if every check ran and passed.

## Report

```
## PR #<N> "<title>": GO | GO after you check | NO-GO

| Check | Result | Detail |
| --- | --- | --- |
| GitHub CI | | |
| Preview checks (Vercel preview) | | |
| Local: every CI check | | |
| Local: E2E against the local copy | | |
| Local: chat eval (<suite>) | | |
| Local: screenshots beside production | | |
```

Then:
- **Why NO-GO** (only if it is): each blocker with its cause, file:line, and the smallest fix, in a sentence or two.
- **Check by hand before merging**: three to six things specific to this PR's changes, each as where to go and what you should see. The owner starts the local copy with `npm run serve:local` and opens http://localhost:3000, or uses the **Visit Preview** link in Vercel's comment on the PR. Without `.env.local` the local chat has no provider key and gives only canned replies, so send chat checks to the preview in that case. Example: "Open the chat, ask *Are you open to internships?* It should name the dates it is available from, not Summer 2026."
- **Known defects**: how many are still open; any this PR fixed, and the entry to update.
- **Cost**: the chat eval's model calls on the owner's key.

Keep it short. Quote only the lines that show a cause; never paste whole logs. Never print a secret from `.env.local`.
