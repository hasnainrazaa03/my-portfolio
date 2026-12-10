#!/usr/bin/env node
/**
 * reviewUi.js — screenshots and runtime problems across routes, widths and themes.
 *
 *   npm run review:ui -- [--base URL] [--compare URL] [--routes /,/resume]
 *                        [--widths 390,768,1440] [--themes dark,light]
 *                        [--out DIR] [--serve]
 *
 * For every route × width × theme it saves a full-page screenshot and records
 * console errors, uncaught page errors, failed requests, horizontal overflow
 * and broken images. With --compare (usually production) it shoots the same
 * matrix there too, so a reviewer can put before and after side by side.
 * --serve starts `vite preview` on :4173 for the existing dist/ build.
 *
 * Writes DIR/summary.json and DIR/summary.md; screenshots are DIR/<site>/<route>-<width>-<theme>.png.
 * The ui-reviewer agent (.claude/agents/ui-reviewer.md) runs this and looks at
 * the screenshots.
 *
 * Like the E2E fixtures, it blocks the analytics beacon and never calls the
 * paid chat or fit APIs, so it is safe to point at production.
 * VERCEL_AUTOMATION_BYPASS_SECRET opens a protected preview (same-origin only).
 *
 * Exit 0 when no route showed a runtime problem, 1 otherwise.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const DEFAULT_ROUTES = ['/', '/resume', '/fit', '/privacy', '/projects/project-vimaan', '/this-page-does-not-exist'];
const NOT_FOUND = '/this-page-does-not-exist';
/** Requests this script aborts itself, so the page's complaints about them are noise. */
const BLOCKED = /\/_vercel\/|\/api\/(chat|fit)(\?|$)/;

function parseArgs(argv) {
  const args = {
    base: 'http://localhost:4173',
    routes: DEFAULT_ROUTES,
    widths: [390, 768, 1440],
    themes: ['dark', 'light'],
    out: join(tmpdir(), `ui-review-${new Date().toISOString().replace(/[:.]/g, '-')}`),
  };
  const list = (v) => v.split(',').map((s) => s.trim()).filter(Boolean);
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const next = () => argv[(i += 1)];
    if (a === '--base') args.base = next().replace(/\/+$/, '');
    else if (a === '--compare') args.compare = next().replace(/\/+$/, '');
    else if (a === '--routes') args.routes = list(next());
    else if (a === '--widths') args.widths = list(next()).map(Number);
    else if (a === '--themes') args.themes = list(next());
    else if (a === '--out') args.out = next();
    else if (a === '--serve') args.serve = true;
    else throw new Error(`unknown argument ${a}`);
  }
  return args;
}

async function waitFor(url, ms = 60_000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${url} did not come up within ${ms / 1000} s`);
}

const slug = (route) => (route === '/' ? 'home' : route.replace(/^\//, '').replace(/[^a-z0-9]+/gi, '_'));

async function shoot(browser, site, args) {
  const origin = new URL(site).origin;
  const shots = [];
  const dir = join(args.out, new URL(site).host.replace(/[^a-z0-9.-]/gi, '_'));
  mkdirSync(dir, { recursive: true });

  for (const theme of args.themes) {
    for (const width of args.widths) {
      const context = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, deviceScaleFactor: 1 });
      await context.addInitScript((t) => {
        try {
          window.localStorage.setItem('theme', t);
        } catch {
          /* private mode */
        }
      }, theme);
      await context.route('**/_vercel/insights/**', (r) => r.abort());
      await context.route('**/_vercel/speed-insights/**', (r) => r.abort());
      await context.route(/\/api\/(chat|fit)(\?|$)/, (r) => r.abort());
      const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
      if (bypass) {
        // Registered last, so it runs FIRST: it must fall back (with the header
        // added) rather than continue, or the aborts above would never see the
        // request and a preview run would call the paid APIs.
        await context.route('**/*', (r) =>
          new URL(r.request().url()).origin === origin
            ? r.fallback({ headers: { ...r.request().headers(), 'x-vercel-protection-bypass': bypass } })
            : r.fallback(),
        );
      }

      for (const route of args.routes) {
        const page = await context.newPage();
        const problems = [];
        page.on('console', (m) => {
          if (m.type() !== 'error') return;
          // Requests this script aborts on purpose (analytics, paid APIs) log a failed load; so does the 404 page's own status.
          if (BLOCKED.test(m.location()?.url ?? '')) return;
          if (route === NOT_FOUND && /404|ERR_FAILED/.test(m.text()) && !(m.location()?.url ?? '').startsWith(origin + '/assets')) return;
          problems.push(`console: ${m.text().slice(0, 200)}${m.location()?.url ? ` (${m.location().url})` : ''}`);
        });
        page.on('pageerror', (e) => problems.push(`page error: ${e.message.slice(0, 200)}`));
        page.on('response', (res) => {
          const url = res.url();
          if (res.status() >= 400 && !(route === NOT_FOUND && url.endsWith(NOT_FOUND)) && !url.includes('/_vercel/')) {
            problems.push(`HTTP ${res.status()}: ${url}`);
          }
        });
        page.on('requestfailed', (req) => {
          const url = req.url();
          if (!BLOCKED.test(url)) problems.push(`request failed: ${url} (${req.failure()?.errorText})`);
        });

        try {
          await page.goto(`${site}${route}`, { waitUntil: 'networkidle', timeout: 45_000 });
        } catch (err) {
          problems.push(`navigation: ${err.message.split('\n')[0]}`);
        }
        await page.waitForTimeout(800);
        const layout = await page.evaluate(() => ({
          overflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
          brokenImages: [...document.images].filter((img) => img.complete && img.naturalWidth === 0 && img.loading !== 'lazy').map((img) => img.currentSrc || img.src),
          heightPx: document.documentElement.scrollHeight,
          title: document.title,
        })).catch(() => ({ overflowPx: 0, brokenImages: [], heightPx: 0, title: '' }));
        if (layout.overflowPx > 1) problems.push(`horizontal overflow: ${layout.overflowPx}px`);
        layout.brokenImages.forEach((src) => problems.push(`broken image: ${src}`));

        const file = join(dir, `${slug(route)}-${width}-${theme}.png`);
        await page.screenshot({ path: file, fullPage: true }).catch((e) => problems.push(`screenshot: ${e.message}`));
        shots.push({ site, route, width, theme, file, title: layout.title, heightPx: layout.heightPx, problems });
        console.log(`${problems.length ? 'ISSUE' : 'ok   '} ${site}${route} @${width} ${theme}${problems.length ? ` (${problems.length})` : ''}`);
        await page.close();
      }
      await context.close();
    }
  }
  return shots;
}

function renderSummary(args, shots) {
  const lines = ['### UI review', '', `Base ${args.base}${args.compare ? ` · compared with ${args.compare}` : ''} · screenshots in \`${args.out}\``, ''];
  lines.push('| Site | Route | Width | Theme | Problems | Page height |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  for (const s of shots) {
    const p = s.problems.length ? s.problems.map((x) => x.replace(/\|/g, '/')).join('<br>') : 'none';
    lines.push(`| ${new URL(s.site).host} | ${s.route} | ${s.width} | ${s.theme} | ${p} | ${s.heightPx}px |`);
  }
  return lines.join('\n');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  mkdirSync(args.out, { recursive: true });
  let server;
  if (args.serve) {
    server = spawn('npx vite preview --port 4173 --strictPort', { shell: true, stdio: 'ignore', detached: true });
    await waitFor('http://localhost:4173/');
  }
  const browser = await chromium.launch();
  try {
    const shots = await shoot(browser, args.base, args);
    if (args.compare) shots.push(...(await shoot(browser, args.compare, args)));
    writeFileSync(join(args.out, 'summary.json'), `${JSON.stringify(shots, null, 2)}\n`);
    const summary = renderSummary(args, shots);
    writeFileSync(join(args.out, 'summary.md'), `${summary}\n`);
    const withProblems = shots.filter((s) => s.site === args.base && s.problems.length);
    console.log(`\n${shots.length} screenshots in ${args.out}. ${withProblems.length} on ${args.base} showed problems; see summary.md.`);
    return withProblems.length ? 1 : 0;
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
