#!/usr/bin/env node
/**
 * serveDist.js — serve the built site the way Vercel does, for local full-stack tests.
 *
 *   node scripts/serveDist.js [--port 4174] [--dir dist] [--config vercel.json]
 *
 * `vite preview` answers every unknown path with index.html and a 200. Vercel
 * serves dist/404.html with a 404, and that difference once hid /resume and
 * /privacy 404ing in production for months. scripts/testLocal.js runs this
 * behind `vercel dev`, which adds vercel.json's redirects and the serverless
 * functions, so the E2E checks that need a real host run locally too.
 *
 * Lookup, as Vercel's cleanUrls does it: the exact file, then <path>.html, then
 * <path>/index.html. Anything else gets 404.html with status 404.
 *
 * Headers: `vercel dev` applies vercel.json's `headers` to function routes
 * only, so pages behind it got no CSP, Permissions-Policy or frame rules, and
 * a change that broke the CSP passed locally. This server applies those rules
 * to every response itself, as Vercel does.
 */
import { createServer } from 'node:http';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.map': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.xml': 'application/xml',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.pdf': 'application/pdf',
};

const isFile = (p) => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};

/** The file Vercel would serve for `pathname` from `root`, or null for a 404. */
export function resolveFile(root, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const base = resolve(root);
  const target = resolve(base, `.${decoded}`);
  if (target !== base && !target.startsWith(base + sep)) return null;
  const candidates = decoded.endsWith('/') ? [join(target, 'index.html')] : [target, `${target}.html`, join(target, 'index.html')];
  return candidates.find(isFile) ?? null;
}

/**
 * A vercel.json `source` as a RegExp. Supports what this repo's config uses:
 * literal paths, `(.*)` and `:name` / `:name*` segments. Anything else throws,
 * so a new pattern is noticed here instead of silently matching nothing.
 */
export function sourceToRegExp(source) {
  let out = '';
  for (const part of source.split(/(\(\.\*\)|:[A-Za-z_]\w*\*?)/)) {
    if (!part) continue;
    if (part === '(.*)') out += '(.*)';
    else if (part.startsWith(':')) out += part.endsWith('*') ? '(.*)' : '([^/]+)';
    else if (/[()[\]{}?+*|^$\\]/.test(part)) throw new Error(`serveDist cannot read the vercel.json source ${source}`);
    else out += part.replace(/[.]/g, '\\.');
  }
  return new RegExp(`^${out}$`);
}

/** vercel.json `headers` rules as matchers. Later rules win on the same key, as on Vercel. */
export function headerRules(config) {
  return (config?.headers ?? []).map((rule) => ({ pattern: sourceToRegExp(rule.source), headers: rule.headers }));
}

/** The headers Vercel would add for `pathname`. */
export function headersFor(rules, pathname) {
  const out = {};
  for (const rule of rules) {
    if (rule.pattern.test(pathname)) for (const { key, value } of rule.headers) out[key] = value;
  }
  return out;
}

export function createDistServer(root, { rules = [] } = {}) {
  return createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      res.end();
      return;
    }
    const { pathname } = new URL(req.url ?? '/', 'http://localhost');
    const extra = headersFor(rules, pathname);
    const found = resolveFile(root, pathname);
    const file = found ?? join(root, '404.html');
    if (!isFile(file)) {
      res.writeHead(404, { ...extra, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    res.writeHead(found ? 200 : 404, {
      ...extra,
      'Content-Type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': statSync(file).size,
    });
    if (req.method === 'HEAD') res.end();
    else createReadStream(file).pipe(res);
  });
}

function parseArgs(argv) {
  const args = { port: Number(process.env.PORT) || 4174, dir: join(ROOT, 'dist'), config: join(ROOT, 'vercel.json') };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--port') args.port = Number(argv[(i += 1)]);
    else if (argv[i] === '--dir') args.dir = resolve(argv[(i += 1)]);
    else if (argv[i] === '--config') args.config = resolve(argv[(i += 1)]);
    else throw new Error(`unknown argument ${argv[i]}`);
  }
  return args;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = parseArgs(process.argv.slice(2));
  if (!isFile(join(args.dir, 'index.html'))) {
    console.error(`${args.dir} has no index.html. Run npm run build first.`);
    process.exit(2);
  }
  // `localhost`, as vite preview binds: vercel dev finds the dev server there.
  const rules = headerRules(JSON.parse(readFileSync(args.config, 'utf8')));
  createDistServer(args.dir, { rules }).listen(args.port, 'localhost', () => {
    console.log(`serving ${args.dir} on http://localhost:${args.port}`);
  });
}
