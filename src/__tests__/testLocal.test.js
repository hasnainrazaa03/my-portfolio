// @vitest-environment node
/**
 * The local pre-merge test (scripts/testLocal.js) and the server it puts behind
 * `vercel dev` (scripts/serveDist.js).
 *
 * serveDist must answer like Vercel, not like `vite preview`: an unknown path is
 * a 404 with dist/404.html, never index.html with a 200. That difference once
 * hid /resume and /privacy 404ing in production for months.
 *
 * testLocal must never hand the local server production's analytics, Redis or
 * Sentry credentials, and must judge the UI only on problems production lacks.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveFile, createDistServer, sourceToRegExp, headerRules, headersFor } from '../../scripts/serveDist.js';
import {
  parseArgs,
  filled,
  serverEnv,
  readiness,
  newUiProblems,
  e2eOutcome,
  verdictOf,
  renderSummary,
  PRODUCTION_ONLY,
} from '../../scripts/testLocal.js';

let root;
let server;
let origin;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'serve-dist-'));
  mkdirSync(join(root, 'assets'));
  mkdirSync(join(root, 'projects'));
  mkdirSync(join(root, 'docs'));
  writeFileSync(join(root, 'index.html'), '<title>home</title>');
  writeFileSync(join(root, '404.html'), '<title>Page not found</title>');
  writeFileSync(join(root, 'resume.html'), '<title>resume</title>');
  writeFileSync(join(root, 'projects', 'vimaan.html'), '<title>vimaan</title>');
  writeFileSync(join(root, 'docs', 'index.html'), '<title>docs</title>');
  writeFileSync(join(root, 'assets', 'app.js'), 'console.log(1)');
  const rules = headerRules({
    headers: [
      { source: '/(.*)', headers: [{ key: 'X-Frame-Options', value: 'DENY' }, { key: 'Cache-Control', value: 'default' }] },
      { source: '/assets/(.*)', headers: [{ key: 'Cache-Control', value: 'immutable' }] },
    ],
  });
  server = createDistServer(root, { rules });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
});

afterAll(async () => {
  await new Promise((r) => server.close(r));
  rmSync(root, { recursive: true, force: true });
});

describe('serveDist resolves paths as Vercel does', () => {
  it('serves exact files, clean URLs and directory indexes', () => {
    expect(resolveFile(root, '/')).toBe(join(root, 'index.html'));
    expect(resolveFile(root, '/assets/app.js')).toBe(join(root, 'assets', 'app.js'));
    expect(resolveFile(root, '/resume')).toBe(join(root, 'resume.html'));
    expect(resolveFile(root, '/projects/vimaan')).toBe(join(root, 'projects', 'vimaan.html'));
    expect(resolveFile(root, '/docs')).toBe(join(root, 'docs', 'index.html'));
    expect(resolveFile(root, '/docs/')).toBe(join(root, 'docs', 'index.html'));
  });

  it('finds nothing for an unknown path, so it can 404', () => {
    expect(resolveFile(root, '/this-page-does-not-exist')).toBeNull();
    expect(resolveFile(root, '/projects/')).toBeNull();
  });

  it('never leaves the build directory', () => {
    writeFileSync(join(root, '..', 'serve-dist-outside.html'), 'secret');
    try {
      expect(resolveFile(root, '/../serve-dist-outside.html')).toBeNull();
      expect(resolveFile(root, '/%2e%2e/serve-dist-outside.html')).toBeNull();
      expect(resolveFile(root, '/a%00b')).toBeNull();
      expect(resolveFile(root, '/%E0%A4%A')).toBeNull();
    } finally {
      rmSync(join(root, '..', 'serve-dist-outside.html'), { force: true });
    }
  });
});

describe('serveDist answers over HTTP', () => {
  it('serves a real route with a 200 and the right type', async () => {
    const res = await fetch(`${origin}/resume`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/text\/html/);
    expect(await res.text()).toContain('resume');
    expect((await fetch(`${origin}/assets/app.js`)).headers.get('content-type')).toMatch(/javascript/);
  });

  it('answers an unknown path with 404.html and a 404, not the home page', async () => {
    const res = await fetch(`${origin}/no-such-page`);
    expect(res.status).toBe(404);
    expect(await res.text()).toContain('Page not found');
  });

  it('refuses methods a static host does not take', async () => {
    expect((await fetch(`${origin}/`, { method: 'POST' })).status).toBe(405);
    const head = await fetch(`${origin}/resume`, { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
  });
});

describe('serveDist sends vercel.json\'s headers, as Vercel does', () => {
  // vercel dev applies them to function routes only; without this, pages had
  // no CSP locally and a change that broke it passed.
  it('on pages and on the 404', async () => {
    expect((await fetch(`${origin}/resume`)).headers.get('x-frame-options')).toBe('DENY');
    expect((await fetch(`${origin}/no-such-page`)).headers.get('x-frame-options')).toBe('DENY');
  });

  it('with a later matching rule winning on the same header', async () => {
    expect((await fetch(`${origin}/assets/app.js`)).headers.get('cache-control')).toBe('immutable');
    expect((await fetch(`${origin}/resume`)).headers.get('cache-control')).toBe('default');
  });

  it('converts the source patterns vercel.json uses', () => {
    expect(sourceToRegExp('/(.*)').test('/anything/at/all')).toBe(true);
    expect(sourceToRegExp('/sw.js').test('/sw.js')).toBe(true);
    expect(sourceToRegExp('/sw.js').test('/swxjs')).toBe(false);
    expect(sourceToRegExp('/fonts/(.*)').test('/fonts/inter.woff2')).toBe(true);
    expect(sourceToRegExp('/fonts/(.*)').test('/other/inter.woff2')).toBe(false);
    expect(sourceToRegExp('/projects/:slug').test('/projects/vimaan')).toBe(true);
    expect(sourceToRegExp('/projects/:slug').test('/projects/a/b')).toBe(false);
  });

  it('refuses a pattern it cannot read, rather than matching nothing', () => {
    expect(() => sourceToRegExp('/(a|b)')).toThrow(/cannot read/);
  });

  it('reads every rule in the real vercel.json, and gives pages the CSP and Permissions-Policy', () => {
    const config = JSON.parse(readFileSync(join(__dirname, '..', '..', 'vercel.json'), 'utf8'));
    const rules = headerRules(config);
    expect(rules).toHaveLength(config.headers.length);
    const home = headersFor(rules, '/');
    expect(home['Content-Security-Policy']).toMatch(/default-src 'self'/);
    expect(home).toHaveProperty('Permissions-Policy');
    expect(home['X-Frame-Options']).toBe('DENY');
    expect(headersFor(rules, '/fonts/inter.woff2')['Cache-Control']).toMatch(/immutable/);
  });
});

describe('testLocal arguments', () => {
  it('defaults to the smoke chat suite on port 3000 with every step on', () => {
    expect(parseArgs([])).toEqual({ suite: 'smoke', port: 3000, verify: true, e2e: true, eval: true, ui: true, keepOpen: false });
  });

  it('turns steps off and takes the full suite', () => {
    const a = parseArgs(['--suite', 'full', '--port', '3001', '--no-ui', '--no-verify', '--keep-open']);
    expect(a).toMatchObject({ suite: 'full', port: 3001, ui: false, verify: false, keepOpen: true });
  });

  it('--serve only builds and serves, then stays up', () => {
    expect(parseArgs(['--serve'])).toMatchObject({ serve: true, verify: false, e2e: false, eval: false, ui: false, keepOpen: true });
  });

  it('rejects what it does not know', () => {
    expect(() => parseArgs(['--suite', 'huge'])).toThrow(/smoke or full/);
    expect(() => parseArgs(['--port', '80'])).toThrow(/1024/);
    expect(() => parseArgs(['--merge'])).toThrow(/unknown/);
  });
});

describe('the local server never gets production data credentials', () => {
  it('empties every production-only key, even when .env.local sets it', () => {
    const local = Object.fromEntries(PRODUCTION_ONLY.map((k) => [k, 'real-value']));
    const env = serverEnv({ PATH: '/bin', SUPABASE_URL: 'https://x.supabase.co' }, { ...local, ANTHROPIC_API_KEY: 'sk-ant-1', EVAL_TOKEN: 't' });
    for (const k of PRODUCTION_ONLY) expect(env[k], k).toBe('');
    expect(env).toMatchObject({ PATH: '/bin', ANTHROPIC_API_KEY: 'sk-ant-1', EVAL_TOKEN: 't' });
  });

  it('covers analytics, both Redis spellings and Sentry', () => {
    expect(PRODUCTION_ONLY).toEqual(expect.arrayContaining(['SUPABASE_URL', 'SUPABASE_SERVICE_KEY', 'UPSTASH_REDIS_REST_URL', 'KV_REST_API_URL', 'SENTRY_DSN']));
  });

  it('drops the preview bypass secret, which only the CI previews use', () => {
    expect(serverEnv({ VERCEL_AUTOMATION_BYPASS_SECRET: 's' }, {})).not.toHaveProperty('VERCEL_AUTOMATION_BYPASS_SECRET');
  });

  it('lets .env.local override the shell for everything else', () => {
    expect(serverEnv({ ANTHROPIC_MODEL: 'a' }, { ANTHROPIC_MODEL: 'b' }).ANTHROPIC_MODEL).toBe('b');
  });
});

describe('what .env.local needs', () => {
  const token = 'a'.repeat(48);

  it('is ready with an Anthropic key and a long token', () => {
    expect(readiness({ ANTHROPIC_API_KEY: 'sk-ant-api03-abc', EVAL_TOKEN: token })).toEqual([]);
  });

  it('says what is missing', () => {
    expect(readiness(null)[0]).toMatch(/no \.env\.local/);
    expect(readiness({ EVAL_TOKEN: token }).join()).toMatch(/ANTHROPIC_API_KEY/);
    expect(readiness({ GEMINI_API_KEY: 'g', EVAL_TOKEN: token }).join()).toMatch(/fallback provider/);
    expect(readiness({ ANTHROPIC_API_KEY: 'sk-ant-1', EVAL_TOKEN: 'short' }).join()).toMatch(/24 characters/);
  });

  it('does not count placeholders or masked copies as filled in', () => {
    for (const v of ['', '  ', '<your key>', 'xxxx', '****', 'sk-ant-••••••••', 'changeme']) expect(filled(v), JSON.stringify(v)).toBe(false);
    expect(filled('sk-ant-api03-real')).toBe(true);
  });
});

describe('UI problems count only when production lacks them', () => {
  const base = 'http://127.0.0.1:3000';
  const prod = 'https://hasnainrazaa.vercel.app';
  const shot = (site, route, problems, width = 390, theme = 'dark') => ({ site, route, width, theme, problems });

  it('ignores a problem production has at the same route, width and theme', () => {
    const shots = [
      shot(base, '/', [`HTTP 404: ${base}/missing.png`]),
      shot(prod, '/', [`HTTP 404: ${prod}/missing.png`]),
    ];
    expect(newUiProblems(shots, base, prod)).toEqual([]);
  });

  it('reports a problem only the local build has', () => {
    const shots = [shot(base, '/', ['horizontal overflow: 12px']), shot(prod, '/', [])];
    expect(newUiProblems(shots, base, prod)).toEqual(['/ @390 dark: horizontal overflow: 12px']);
  });

  it('does not match across widths or themes', () => {
    const shots = [shot(base, '/', ['page error: x'], 390, 'light'), shot(prod, '/', ['page error: x'], 390, 'dark')];
    expect(newUiProblems(shots, base, prod)).toHaveLength(1);
  });
});

describe('the E2E report and the verdict', () => {
  it('names the failing tests from nested suites', () => {
    const report = {
      stats: { expected: 55, unexpected: 2, flaky: 0, skipped: 0 },
      suites: [
        {
          title: 'smoke.spec.ts',
          specs: [{ title: 'loads', tests: [{ status: 'expected' }] }],
          suites: [{ title: 'unknown paths', specs: [{ title: 'render the not-found page', tests: [{ status: 'unexpected' }] }] }],
        },
        { title: 'api.spec.ts', specs: [{ title: 'health', tests: [{ status: 'unexpected' }] }] },
      ],
    };
    expect(e2eOutcome(report)).toEqual({
      passed: 55,
      failed: 2,
      flaky: 0,
      skipped: 0,
      titles: ['smoke.spec.ts › unknown paths › render the not-found page', 'api.spec.ts › health'],
    });
  });

  it('fails on any failed step, and flags skipped ones', () => {
    expect(verdictOf([{ status: 'pass' }, { status: 'pass' }])).toBe('PASS');
    expect(verdictOf([{ status: 'pass' }, { status: 'skip' }])).toBe('PASS, with steps to check');
    expect(verdictOf([{ status: 'skip' }, { status: 'fail' }])).toBe('FAIL');
  });

  it('writes a summary table with every step', () => {
    const md = renderSummary({
      verdict: 'PASS',
      branch: 'b',
      commit: 'abc1234',
      date: '2026-12-10 12:00',
      port: 3000,
      steps: [{ id: 'e2e', status: 'pass', seconds: 52, detail: '57 passed' }],
      notes: [],
    });
    expect(md).toContain('## Local test: PASS');
    expect(md).toContain('| e2e | pass | 52 s | 57 passed |');
  });
});

describe('wiring', () => {
  const read = (p) => readFileSync(join(__dirname, '..', '..', p), 'utf8');

  it('is an npm script, and its reports stay out of git', () => {
    const { scripts } = JSON.parse(read('package.json'));
    expect(scripts['test:local']).toBe('node scripts/testLocal.js');
    expect(scripts['serve:local']).toBe('node scripts/testLocal.js --serve');
    expect(read('.gitignore')).toMatch(/^\.local-test\/$/m);
    // vercel dev writes its state here; untracked, it would trip the pre-merge agent's clean-tree check
    expect(read('.gitignore')).toMatch(/^\.vercel\/$/m);
  });

  it('serves the BUILT site behind vercel dev, through serveDist', () => {
    expect(read('scripts/testLocal.js')).toContain("devCommand: 'node scripts/serveDist.js --port $PORT'");
  });
});
