#!/usr/bin/env node
/**
 * testLocal.js — test the current checkout as a local copy of production, before it is merged.
 *
 *   npm run test:local -- [--suite smoke|full] [--port 3000] [--keep-open]
 *                         [--no-verify] [--no-e2e] [--no-eval] [--no-ui]
 *   npm run serve:local   build and serve the local copy to try by hand; no tests
 *
 * Merging to main deploys to the live site, so every pull request is first run
 * here, on the owner's machine, the way production runs it:
 *
 *   verify     every CI check except Playwright (scripts/verify.js --no-e2e), which also builds dist/
 *   server     `vercel dev --local` on localhost:<port>: the real serverless functions with
 *              .env.local's keys, vercel.json's redirects and headers, and the built site
 *              (scripts/serveDist.js, which 404s like Vercel). --local needs no Vercel login
 *              and downloads no cloud env vars.
 *   e2e        the whole Playwright suite against it, including the checks only a real host
 *              can pass (404 pages, every API endpoint loading)
 *   chat-eval  the golden chat eval against it: smoke by default, --suite full for chat or
 *              content changes. Spends a few cents of the owner's Anthropic credit.
 *   ui         screenshots at three widths in both themes, next to production; a runtime
 *              problem counts only if production does not have it too
 *
 * Isolation: the server never gets the analytics, Redis or Sentry credentials, even when
 * .env.local has them (they are set empty, and the process environment wins over any file),
 * so a local run writes nothing to production's data.
 *
 * --keep-open leaves the server running afterwards, to try the site by hand; --serve
 * (npm run serve:local) skips the tests and only does that.
 * Reports: .local-test/ (summary.md, server.log, chat-eval.md, ui/summary.md, e2e.json).
 * Exit: 0 every step passed or was skipped · 1 a step failed · 2 setup error.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, '.local-test');
const PRODUCTION = 'https://hasnainrazaa.vercel.app';
/** Pinned so a CLI release cannot change what "local" means; a global `vercel` is used if present. */
const VERCEL_CLI = 'vercel@68';
const SERVER_TIMEOUT_MS = 180_000;

/** Server-side credentials that write to production's data. Never given to the local server. */
export const PRODUCTION_ONLY = [
  'SUPABASE_URL',
  'SUPABASE_SERVICE_KEY',
  'ANALYTICS_SECRET_TOKEN',
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
  'KV_REST_API_URL',
  'KV_REST_API_TOKEN',
  'SENTRY_DSN',
];

const PROVIDER_KEYS = ['ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'HUGGINGFACE_API_KEY'];

export function parseArgs(argv) {
  const args = { suite: 'smoke', port: 3000, verify: true, e2e: true, eval: true, ui: true, keepOpen: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--suite') args.suite = argv[(i += 1)];
    else if (a === '--port') args.port = Number(argv[(i += 1)]);
    else if (a === '--keep-open') args.keepOpen = true;
    else if (a === '--serve') Object.assign(args, { serve: true, verify: false, e2e: false, eval: false, ui: false, keepOpen: true });
    else if (a === '--no-verify') args.verify = false;
    else if (a === '--no-e2e') args.e2e = false;
    else if (a === '--no-eval') args.eval = false;
    else if (a === '--no-ui') args.ui = false;
    else if (a === '--help' || a === '-h') args.help = true;
    else throw new Error(`unknown argument ${a}`);
  }
  if (!['smoke', 'full'].includes(args.suite)) throw new Error('--suite is smoke or full');
  if (!Number.isInteger(args.port) || args.port < 1024) throw new Error('--port must be 1024 or higher');
  return args;
}

/** A value a person actually filled in: not empty, not a placeholder, not a masked copy. */
export function filled(value) {
  return typeof value === 'string' && value.trim() !== '' && !/^(<.*>|x+|\*+|•+|changeme)$/i.test(value.trim()) && !/[•*]{4,}/.test(value);
}

/** The local server's environment: ours, then .env.local, minus anything that touches production data. */
export function serverEnv(base, local) {
  const env = { ...base, ...local };
  for (const key of PRODUCTION_ONLY) env[key] = '';
  delete env.VERCEL_AUTOMATION_BYPASS_SECRET;
  return env;
}

/** What .env.local is missing for each step, as advice. Empty means ready. */
export function readiness(local) {
  const problems = [];
  if (!local) return ['There is no .env.local. Copy .env.example to .env.local and fill in ANTHROPIC_API_KEY and EVAL_TOKEN.'];
  if (!PROVIDER_KEYS.some((k) => filled(local[k]))) problems.push('No AI provider key: set ANTHROPIC_API_KEY in .env.local.');
  else if (!filled(local.ANTHROPIC_API_KEY)) problems.push('ANTHROPIC_API_KEY is not set, so replies come from a fallback provider and the eval\'s provider check fails.');
  if (!filled(local.EVAL_TOKEN) || local.EVAL_TOKEN.trim().length < 24) problems.push('EVAL_TOKEN is missing or shorter than 24 characters: set it in .env.local (openssl rand -hex 24).');
  return problems;
}

/** Problems on the local site that production does not also have, matched by route, width and theme. */
export function newUiProblems(shots, base, compare) {
  const strip = (text) => text.split(base).join('').split(compare ?? '\0').join('');
  const key = (s) => `${s.route} @${s.width} ${s.theme}`;
  const prod = new Map(shots.filter((s) => s.site === compare).map((s) => [key(s), new Set(s.problems.map(strip))]));
  const fresh = [];
  for (const s of shots.filter((x) => x.site === base)) {
    const known = prod.get(key(s)) ?? new Set();
    for (const p of s.problems) if (!known.has(strip(p))) fresh.push(`${key(s)}: ${p}`);
  }
  return fresh;
}

/** Failed test titles and counts from Playwright's JSON report. */
export function e2eOutcome(report) {
  const failed = [];
  // Top-level suites are spec files; their titles lead each name.
  const walk = (suite, trail) => {
    const here = [...trail, suite.title];
    for (const spec of suite.specs ?? []) {
      if (spec.tests?.some((t) => t.status === 'unexpected')) failed.push([...here, spec.title].filter(Boolean).join(' › '));
    }
    for (const child of suite.suites ?? []) walk(child, here);
  };
  for (const suite of report.suites ?? []) walk(suite, []);
  const s = report.stats ?? {};
  return { passed: s.expected ?? 0, failed: s.unexpected ?? failed.length, flaky: s.flaky ?? 0, skipped: s.skipped ?? 0, titles: failed };
}

export function renderSummary(run) {
  const icon = { pass: 'pass', fail: 'FAIL', skip: 'skipped', warn: 'check' };
  const lines = [
    `## Local test: ${run.verdict}`,
    '',
    `\`${run.branch}\` at ${run.commit} · ${run.date} · http://localhost:${run.port}`,
    '',
    '| Step | Result | Time | Detail |',
    '| --- | --- | --- | --- |',
    ...run.steps.map((s) => `| ${s.id} | ${icon[s.status]} | ${s.seconds.toFixed(0)} s | ${(s.detail ?? '').replace(/\|/g, '/').replace(/\n/g, '<br>')} |`),
  ];
  if (run.notes.length) lines.push('', ...run.notes.map((n) => `- ${n}`));
  lines.push('', 'Reports: .local-test/summary.md, server.log, chat-eval.md, ui/summary.md (screenshots in ui/).');
  return lines.join('\n');
}

export function verdictOf(steps) {
  if (steps.some((s) => s.status === 'fail')) return 'FAIL';
  if (steps.some((s) => s.status === 'skip' || s.status === 'warn')) return 'PASS, with steps to check';
  return 'PASS';
}

const git = (...a) => spawnSync('git', a, { cwd: ROOT, encoding: 'utf8' }).stdout.trim();

function run(cmd, args, env = process.env) {
  const started = Date.now();
  const res = spawnSync(cmd, args, { cwd: ROOT, env, stdio: 'inherit' });
  return { code: res.status ?? 1, seconds: (Date.now() - started) / 1000 };
}

const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
};

function portFree(port) {
  return new Promise((done) => {
    const probe = createServer()
      .once('error', () => done(false))
      .once('listening', () => probe.close(() => done(true)))
      .listen(port, '127.0.0.1');
  });
}

function vercelCommand() {
  const found = spawnSync('vercel', ['--version'], { encoding: 'utf8' });
  return found.status === 0 ? ['vercel', []] : ['npx', ['--yes', VERCEL_CLI]];
}

async function startServer(port, env) {
  // vercel.json plus a dev command that serves the BUILT site, so this tests what ships.
  const config = { ...readJson(join(ROOT, 'vercel.json')), devCommand: 'node scripts/serveDist.js --port $PORT' };
  const configPath = join(OUT, 'vercel.json');
  writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);
  const [cmd, pre] = vercelCommand();
  const log = openSync(join(OUT, 'server.log'), 'w');
  const child = spawn(cmd, [...pre, 'dev', '--local', '--local-config', configPath, '--listen', `127.0.0.1:${port}`, '--yes'], {
    cwd: ROOT,
    env,
    detached: true, // its own process group, so stopping it also stops vercel's worker processes
    stdio: ['ignore', log, log],
  });
  let exited = null;
  child.on('exit', (code) => (exited = code ?? 1));
  const until = Date.now() + SERVER_TIMEOUT_MS;
  while (Date.now() < until && exited === null) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) return child;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  stopServer(child);
  const tail = readFileSync(join(OUT, 'server.log'), 'utf8').trimEnd().split('\n').slice(-15).join('\n');
  throw new Error(`the local server did not come up${exited !== null ? ` (exited ${exited})` : ' within 3 minutes'}. Last lines of .local-test/server.log:\n${tail}`);
}

function stopServer(child) {
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    /* already gone */
  }
}

async function main(argv) {
  const args = parseArgs(argv);
  if (args.help) {
    console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0]);
    return 0;
  }
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });

  const envPath = join(ROOT, '.env.local');
  const local = existsSync(envPath) ? parseEnv(readFileSync(envPath, 'utf8')) : null;
  const missing = readiness(local);
  const base = `http://127.0.0.1:${args.port}`;
  const steps = [];
  const notes = [...missing];
  const record = (id, status, seconds, detail) => {
    steps.push({ id, status, seconds, detail });
    console.log(`\n── ${id}: ${status}${detail ? ` · ${detail.split('\n')[0]}` : ''}\n`);
  };

  if (!(await portFree(args.port))) {
    console.error(`Port ${args.port} is in use. Stop whatever runs there (an earlier --keep-open?) or pass --port 3001.`);
    return 2;
  }

  // 1. Every CI check except Playwright; it builds dist/ on the way.
  if (args.verify) {
    const res = run('node', ['scripts/verify.js', '--no-e2e', '--json', join(OUT, 'verify.json')]);
    const failed = (readJson(join(OUT, 'verify.json')) ?? []).filter((r) => !r.pass).map((r) => r.id);
    record('verify', res.code === 0 ? 'pass' : 'fail', res.seconds, res.code === 0 ? 'lint, types, generated files, unit tests, build, bundle, deps' : `failed: ${failed.join(', ') || 'see output'}`);
  } else {
    const res = run('node', ['scripts/verify.js', '--only', 'build']);
    if (res.code !== 0) {
      console.error('The build failed, so there is nothing to serve.');
      return 2;
    }
  }
  if (!existsSync(join(ROOT, 'dist', 'index.html'))) {
    record('server', 'fail', 0, 'no build to serve: the build step failed');
    return finish(args, steps, notes);
  }

  // 2. The local copy of production.
  const started = Date.now();
  let server;
  try {
    server = await startServer(args.port, serverEnv(process.env, local ?? {}));
  } catch (err) {
    console.error(err.message);
    record('server', 'fail', (Date.now() - started) / 1000, err.message.split('\n')[0]);
    finish(args, steps, notes);
    return 2;
  }
  record('server', 'pass', (Date.now() - started) / 1000, `${base} · functions, vercel.json headers and redirects, built site`);
  const stop = () => stopServer(server);
  process.once('SIGINT', () => {
    stop();
    process.exit(130);
  });
  if (args.serve) {
    console.log(`\nThe local copy of the site is running at http://localhost:${args.port}. Press Ctrl+C to stop it.\n${missing.map((m) => `- ${m}`).join('\n')}`);
    await new Promise(() => {});
  }

  try {
    // 3. The E2E suite, as the preview and production checks run it.
    if (args.e2e) {
      const env = { ...process.env, E2E_BASE_URL: base, PLAYWRIGHT_JSON_OUTPUT_NAME: join(OUT, 'e2e.json') };
      delete env.VERCEL_AUTOMATION_BYPASS_SECRET;
      delete env.CI;
      const res = run('npx', ['playwright', 'test', '--reporter=list,json', '--output', join(OUT, 'e2e-artifacts')], env);
      const report = readJson(join(OUT, 'e2e.json'));
      const o = report ? e2eOutcome(report) : null;
      const detail = o
        ? `${o.passed} passed${o.failed ? `, ${o.failed} failed: ${o.titles.join('; ')}` : ''}${o.flaky ? `, ${o.flaky} flaky` : ''}${o.skipped ? `, ${o.skipped} skipped` : ''}`
        : `playwright exited ${res.code}`;
      record('e2e', res.code === 0 ? 'pass' : 'fail', res.seconds, detail);
    } else record('e2e', 'skip', 0, '--no-e2e');

    // 4. The chat, graded against the golden answers.
    const evalReady = local && filled(local.EVAL_TOKEN) && local.EVAL_TOKEN.trim().length >= 24 && PROVIDER_KEYS.some((k) => filled(local[k]));
    if (!args.eval) record('chat-eval', 'skip', 0, '--no-eval');
    else if (!evalReady) record('chat-eval', 'skip', 0, 'needs EVAL_TOKEN and ANTHROPIC_API_KEY in .env.local');
    else {
      const env = { ...process.env, EVAL_TOKEN: local.EVAL_TOKEN.trim() };
      if (filled(local.ANTHROPIC_API_KEY)) env.ANTHROPIC_API_KEY = local.ANTHROPIC_API_KEY;
      delete env.VERCEL_AUTOMATION_BYPASS_SECRET;
      delete env.GITHUB_STEP_SUMMARY;
      const res = run('node', ['scripts/evalChat.js', '--base', base, '--suite', args.suite, '--json', join(OUT, 'chat-eval.json'), '--summary', join(OUT, 'chat-eval.md')], env);
      const r = readJson(join(OUT, 'chat-eval.json'));
      let detail = `eval exited ${res.code}`;
      if (r?.skipped) detail = r.skipped;
      else if (r?.results) {
        detail = `${args.suite}: ${r.results.length - r.failedItems.length}/${r.results.length} items pass · ${r.knownOpen} known defects open · ${r.fixedCount} fixed · ${r.calls} model calls`;
        if (r.failedItems.length) detail += ` · failing: ${r.failedItems.join(', ')}`;
      }
      record('chat-eval', res.code === 0 && !r?.skipped ? 'pass' : res.code === 0 ? 'skip' : 'fail', res.seconds, detail);
    }

    // 5. Screenshots beside production; only problems production lacks count.
    if (args.ui) {
      const res = run('node', ['scripts/reviewUi.js', '--base', base, '--compare', PRODUCTION, '--out', join(OUT, 'ui')]);
      const shots = readJson(join(OUT, 'ui', 'summary.json'));
      if (!shots) record('ui', 'fail', res.seconds, `review exited ${res.code} without a summary`);
      else {
        const fresh = newUiProblems(shots, base, PRODUCTION);
        const localShots = shots.filter((s) => s.site === base);
        const shared = localShots.reduce((n, s) => n + s.problems.length, 0) - fresh.length;
        const detail = fresh.length
          ? `${fresh.length} problems production does not have: ${fresh.slice(0, 3).join('; ')}${fresh.length > 3 ? ' …' : ''}`
          : `${localShots.length} screenshots, no new problems${shared ? ` (${shared} also on production)` : ''}`;
        record('ui', fresh.length ? 'fail' : 'pass', res.seconds, detail);
        if (fresh.length) writeFileSync(join(OUT, 'ui', 'new-problems.txt'), `${fresh.join('\n')}\n`);
      }
    } else record('ui', 'skip', 0, '--no-ui');
  } finally {
    if (!args.keepOpen) stop();
  }

  const code = finish(args, steps, notes);
  if (args.keepOpen) {
    console.log(`\nThe site is still running at http://localhost:${args.port}: try it in your browser. Press Ctrl+C to stop it.\n`);
    await new Promise(() => {});
  }
  return code;
}

function finish(args, steps, notes) {
  const summary = {
    verdict: verdictOf(steps),
    branch: git('rev-parse', '--abbrev-ref', 'HEAD'),
    commit: git('rev-parse', '--short', 'HEAD'),
    date: new Date().toISOString().slice(0, 16).replace('T', ' '),
    port: args.port,
    steps,
    notes,
  };
  const md = renderSummary(summary);
  writeFileSync(join(OUT, 'summary.md'), `${md}\n`);
  writeFileSync(join(OUT, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
  console.log(`\n${md}\n`);
  return summary.verdict === 'FAIL' ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err) => {
      console.error(err.message ?? err);
      process.exit(2);
    },
  );
}
