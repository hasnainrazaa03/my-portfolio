#!/usr/bin/env node
/**
 * verify.js — run what CI runs, locally, and report every step in one table.
 *
 *   npm run verify                 all steps, E2E included
 *   npm run verify -- --no-e2e     skip the Playwright run (needs no browser)
 *   npm run verify -- --only lint,test
 *   npm run verify -- --json out.json
 *
 * Unlike `a && b && c`, a failing step does not hide the ones after it: every
 * step runs, and the summary says which failed with the tail of its output.
 * The steps and their order mirror .github/workflows/ci.yml, so a local pass
 * means the same checks will pass there. The verifier agent
 * (.claude/agents/verifier.md) runs this after every change.
 *
 * Exit 0 when every step that ran passed, 1 otherwise.
 */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

// CI builds with a placeholder DSN so the bundle matches production's shape
// (see the Build step in ci.yml); the bundle budget is meaningless without it.
const CI_BUILD_ENV = { VITE_SENTRY_DSN: 'https://ci0000000000000000000000000000@o0.ingest.us.sentry.io/0' };

const STEPS = [
  { id: 'lint', cmd: 'npm run lint' },
  { id: 'typecheck', cmd: 'npm run typecheck' },
  { id: 'sitemap', cmd: 'npm run sitemap:check' },
  { id: 'og-cards', cmd: 'npm run og:check' },
  { id: 'icons', cmd: 'npm run icons:check' },
  { id: 'test', cmd: 'npm run test:coverage' },
  { id: 'build', cmd: 'npm run build', env: CI_BUILD_ENV },
  { id: 'bundle', cmd: 'npm run check:bundle', needs: 'build' },
  { id: 'deps', cmd: 'npm run check:deps' },
  { id: 'e2e', cmd: 'npm run test:e2e', needs: 'build' },
];

function parseArgs(argv) {
  const args = { e2e: true };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--no-e2e') args.e2e = false;
    else if (a === '--only') args.only = argv[(i += 1)].split(',').map((s) => s.trim());
    else if (a === '--json') args.json = argv[(i += 1)];
    else throw new Error(`unknown argument ${a}`);
  }
  return args;
}

function run(step) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(step.cmd, { shell: true, env: { ...process.env, ...step.env, FORCE_COLOR: '0' } });
    let output = '';
    child.stdout.on('data', (d) => { output += d; });
    child.stderr.on('data', (d) => { output += d; });
    child.on('close', (code) => resolve({ id: step.id, cmd: step.cmd, pass: code === 0, code, seconds: (Date.now() - started) / 1000, output }));
  });
}

const tail = (text, n = 40) => text.trimEnd().split('\n').slice(-n).join('\n');

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const selected = STEPS.filter((s) => (args.only ? args.only.includes(s.id) : true)).filter((s) => args.e2e || s.id !== 'e2e');
  const results = [];

  for (const step of selected) {
    const dependency = step.needs && results.find((r) => r.id === step.needs);
    if (dependency && !dependency.pass) {
      results.push({ id: step.id, cmd: step.cmd, pass: false, skipped: `${step.needs} failed`, seconds: 0, output: '' });
      console.log(`skip ${step.id.padEnd(10)} (${step.needs} failed)`);
      continue;
    }
    process.stdout.write(`run  ${step.id.padEnd(10)} ${step.cmd} … `);
    const result = await run(step);
    results.push(result);
    console.log(`${result.pass ? 'pass' : 'FAIL'} (${result.seconds.toFixed(1)} s)`);
  }

  const failed = results.filter((r) => !r.pass);
  console.log('\n| Step | Result | Time |\n| --- | --- | --- |');
  for (const r of results) console.log(`| ${r.id} | ${r.pass ? 'pass' : r.skipped ? `skipped: ${r.skipped}` : 'FAIL'} | ${r.seconds.toFixed(1)} s |`);
  for (const r of failed.filter((f) => !f.skipped)) {
    console.log(`\n── ${r.id} failed: \`${r.cmd}\` exited ${r.code}. Last lines:\n${tail(r.output)}`);
  }
  console.log(failed.length ? `\n${failed.length} of ${results.length} steps failed.` : `\nAll ${results.length} steps passed.`);

  if (args.json) {
    writeFileSync(args.json, `${JSON.stringify(results.map((r) => ({ ...r, output: tail(r.output, 200) })), null, 2)}\n`);
  }
  return failed.length ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
