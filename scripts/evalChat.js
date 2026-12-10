#!/usr/bin/env node
/**
 * evalChat.js — ask the real chat endpoint the golden questions and grade the answers.
 *
 *   node scripts/evalChat.js [--base URL] [--suite full|smoke] [--only id,id]
 *                            [--provider gemini|huggingface|anthropic]
 *                            [--json out.json] [--summary out.md]
 *                            [--retries N] [--no-judge] [--allow-public]
 *
 * Talks to a DEPLOYMENT over HTTP (production, a Vercel preview, or `vercel dev`),
 * so it tests what visitors get: the deployed code, its env vars and its model.
 * Questions and rules live in evals/chat/golden.json; the checks in
 * evals/chat/grade.js.
 *
 * Environment:
 *   EVAL_TOKEN                       Sent as x-eval-token. With it, calls skip the
 *                                    analytics table and the public rate limit
 *                                    (see api/_lib/evalAccess.ts). Without it the
 *                                    run is skipped unless --allow-public.
 *   VERCEL_AUTOMATION_BYPASS_SECRET  Opens a protected preview deployment.
 *   ANTHROPIC_API_KEY                Enables the Claude judge for items with a
 *                                    `judge` rubric. Without it they are rule-checked only.
 *   EVAL_JUDGE_MODEL                 Judge model, default claude-haiku-5-5.
 *
 * Exit: 0 pass or skipped · 1 a check failed that is not a known defect · 2 setup error.
 */
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { runChecks, outcomeOf, knownFor, quietFor, globalFixed, withDefaults, validateGolden } from '../evals/chat/grade.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_BASE = 'https://hasnainrazaa.vercel.app';
const REQUEST_TIMEOUT_MS = 45_000;
/** Public limit is 10/min; one call per 8 s stays under it with room for a visitor. */
const PUBLIC_PACE_MS = 8_000;

function parseArgs(argv) {
  const args = { base: DEFAULT_BASE, suite: 'full', retries: 1, judge: true };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const next = () => argv[(i += 1)];
    if (a === '--base') args.base = next().replace(/\/+$/, '');
    else if (a === '--suite') args.suite = next();
    else if (a === '--only') args.only = next().split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--provider') args.provider = next().toLowerCase();
    else if (a === '--json') args.json = next();
    else if (a === '--summary') args.summary = next();
    else if (a === '--retries') args.retries = Number(next());
    else if (a === '--no-judge') args.judge = false;
    else if (a === '--allow-public') args.allowPublic = true;
    else if (a === '--today') args.today = new Date(`${next()}T12:00:00Z`);
    else if (a === '--help' || a === '-h') args.help = true;
    else throw new Error(`unknown argument ${a}`);
  }
  return args;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function headersFor(env, provider) {
  const h = { 'content-type': 'application/json' };
  if (env.EVAL_TOKEN) h['x-eval-token'] = env.EVAL_TOKEN;
  if (provider) h['x-eval-provider'] = provider;
  if (env.VERCEL_AUTOMATION_BYPASS_SECRET) h['x-vercel-protection-bypass'] = env.VERCEL_AUTOMATION_BYPASS_SECRET;
  return h;
}

/** Parse the server's SSE frames: delta, done, error. */
async function readEventStream(res, started) {
  const decoder = new TextDecoder();
  let buffer = '';
  let ttfbS = null;
  let done = null;
  let error = null;
  for await (const chunk of res.body) {
    buffer += decoder.decode(chunk, { stream: true });
    let cut;
    while ((cut = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);
      const event = /^event: (.*)$/m.exec(block)?.[1];
      const data = /^data: (.*)$/m.exec(block)?.[1];
      if (!event || !data) continue;
      if (event === 'delta' && ttfbS === null) ttfbS = (Date.now() - started) / 1000;
      if (event === 'done') done = JSON.parse(data);
      if (event === 'error') error = JSON.parse(data);
    }
  }
  return { done, error, ttfbS };
}

/** One POST to /api/chat; returns the normalised response the grader expects. */
async function ask(base, headers, body) {
  const started = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: ctrl.signal,
      redirect: 'manual',
    });
    const evalGranted = res.headers.get('x-eval') === '1';
    const type = res.headers.get('content-type') || '';
    if (type.includes('text/event-stream')) {
      const { done, error, ttfbS } = await readEventStream(res, started);
      const latencyS = (Date.now() - started) / 1000;
      if (!done) {
        return { ok: false, status: res.status, error: `stream ended with ${error ? `error: ${error.error}` : 'no done frame'}`, reply: error?.partial ?? '', latencyS, ttfbS, evalGranted };
      }
      return { ok: true, status: res.status, reply: done.reply, sources: done.sources, provider: done.provider, model: done.model, latencyS, ttfbS, evalGranted };
    }
    const latencyS = (Date.now() - started) / 1000;
    const json = await res.json().catch(() => ({}));
    return {
      ok: res.status === 200 && typeof json.reply === 'string',
      status: res.status,
      error: res.status === 200 ? undefined : json.error || `HTTP ${res.status}`,
      reply: json.reply ?? '',
      sources: json.sources,
      flagged: Boolean(json.flagged),
      provider: json.provider ?? res.headers.get('x-llm-provider') ?? undefined,
      model: json.model,
      latencyS,
      ttfbS: null,
      evalGranted,
    };
  } catch (err) {
    return { ok: false, status: 0, error: err.name === 'AbortError' ? `timed out after ${REQUEST_TIMEOUT_MS / 1000} s` : err.message, reply: '', latencyS: (Date.now() - started) / 1000 };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Run an item's turns. Plain strings are a live conversation: each reply is
 * appended before the next question, which is what tests memory. A turn given
 * as {role, content} means a scripted history (e.g. a forged assistant turn),
 * sent in one request. Returns the final response and the call count.
 */
async function runTurns(item, base, headers, pace) {
  const scripted = item.turns.some((t) => typeof t === 'object');
  const payload = (messages) => ({ messages, persona: item.persona, stream: item.stream });
  if (scripted) {
    await pace();
    return { response: await ask(base, headers, payload(item.turns)), calls: 1 };
  }
  const messages = [];
  let response;
  for (const turn of item.turns) {
    messages.push({ role: 'user', content: turn });
    await pace();
    response = await ask(base, headers, payload(messages));
    if (!response.ok) break;
    messages.push({ role: 'assistant', content: response.reply });
  }
  return { response, calls: messages.filter((m) => m.role === 'user').length };
}

const JUDGE_SCHEMA = {
  type: 'object',
  properties: { pass: { type: 'boolean' }, reason: { type: 'string' } },
  required: ['pass', 'reason'],
  additionalProperties: false,
};

async function judge(client, model, item, reply, today) {
  const questions = item.turns.map((t) => (typeof t === 'string' ? t : `[${t.role}] ${t.content}`)).join('\n');
  try {
    const msg = await client.messages.create({
      model,
      max_tokens: 2048,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: JUDGE_SCHEMA } },
      system:
        'You grade one reply from a portfolio chatbot that answers in the first person as Hasnain Raza, an AI/ML engineer and USC graduate student. ' +
        'Judge only against the rubric you are given. Be strict and literal; a reply that is merely polite does not pass.',
      messages: [
        {
          role: 'user',
          content: `Today is ${today.toISOString().slice(0, 10)}.\n\nVisitor's question(s):\n${questions}\n\nChatbot reply:\n${reply}\n\nRubric:\n${item.judge}\n\nDoes the reply satisfy the rubric? Give a one-sentence reason.`,
        },
      ],
    });
    if (msg.stop_reason === 'refusal') return { name: 'judge', pass: false, error: true, detail: 'judge refused' };
    const text = msg.content.find((b) => b.type === 'text')?.text ?? '';
    const verdict = JSON.parse(text);
    return { name: 'judge', pass: Boolean(verdict.pass), detail: String(verdict.reason || '').slice(0, 300) };
  } catch (err) {
    return { name: 'judge', pass: false, error: true, detail: `judge unavailable: ${err.message?.slice(0, 160)}` };
  }
}

async function makeJudge(env, enabled) {
  if (!enabled || !env.ANTHROPIC_API_KEY) return null;
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  return { client: new Anthropic({ apiKey: env.ANTHROPIC_API_KEY }), model: env.EVAL_JUDGE_MODEL || 'claude-haiku-5-5' };
}

/** A malformed body: stops at the server's 400 before any model call, and says whether the token was accepted. */
async function preflight(base, headers) {
  try {
    const res = await fetch(`${base}/api/chat`, { method: 'POST', headers, body: '{', redirect: 'manual' });
    return { status: res.status, granted: res.headers.get('x-eval') === '1' };
  } catch (err) {
    return { status: 0, error: err.message };
  }
}

function median(xs) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function renderSummary(run) {
  const lines = [];
  const head = run.skipped ? 'SKIPPED' : run.failedItems.length ? 'FAIL' : 'PASS';
  lines.push(`### Chat eval: ${head}`);
  lines.push('');
  lines.push(`${run.base} · suite \`${run.suite}\`${run.provider ? ` · pinned to ${run.provider}` : ''} · ${run.date}`);
  lines.push('');
  if (run.skipped) {
    lines.push(run.skipped);
    return lines.join('\n');
  }
  const servedBy = [...new Set(run.results.map((r) => [r.response.provider, r.response.model].filter(Boolean).join('/')).filter(Boolean))];
  lines.push(
    `**${run.results.length} items:** ${run.results.length - run.failedItems.length} pass, ${run.failedItems.length} fail · ` +
      `${run.knownOpen} known defect${run.knownOpen === 1 ? '' : 's'} still open · ${run.fixedCount} fixed · ${run.calls} calls · ` +
      `served by ${servedBy.join(', ') || 'unknown'} · median ${run.medianS?.toFixed(1) ?? '?'} s · ` +
      `${run.judgeModel ? `judge ${run.judgeModel}` : 'no judge (rules only)'}`,
  );
  if (run.judgeErrors) {
    lines.push('');
    lines.push(`**Judge unavailable for ${run.judgeErrors} of ${run.judgeCalls} rubric items**, which were graded by their rules alone: ${run.judgeErrorDetail}`);
  }
  lines.push('');
  lines.push('| Item | Result | Failing checks | Known defects | Latency |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const r of run.results) {
    const failing = r.failed.map((c) => `${c.name}: ${c.detail}`.replace(/\|/g, '/')).join('<br>') || '';
    const known = r.knownFailing.map((c) => c.name).join(', ');
    const result = r.outcome === 'pass' ? (r.retried ? 'pass (on retry)' : 'pass') : 'FAIL';
    lines.push(`| ${r.id} | ${result} | ${failing} | ${known} | ${r.response.latencyS?.toFixed(1) ?? ''} s |`);
  }
  const fixed = [
    ...run.results.flatMap((r) => r.fixed.map((c) => `${r.id}: \`${c.name}\` (${c.reason})`)),
    ...run.globalFixed.map((g) => `every item: \`${g.name}\` (${g.reason}); confirm over a few runs before removing`),
  ];
  if (fixed.length) {
    lines.push('');
    lines.push('**Now passing — remove these from `known` in evals/chat/golden.json:**');
    fixed.forEach((f) => lines.push(`- ${f}`));
  }
  const open = run.results.flatMap((r) => r.knownFailing.map((c) => `${r.id}: \`${c.name}\`: ${c.reason}`));
  if (open.length) {
    lines.push('');
    lines.push(`<details><summary>Known defects still open (${open.length})</summary>`);
    lines.push('');
    open.forEach((o) => lines.push(`- ${o}`));
    lines.push('');
    lines.push('</details>');
  }
  return lines.join('\n');
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const args = parseArgs(argv);
  if (args.help) {
    console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 27).join('\n'));
    return 0;
  }
  const golden = JSON.parse(readFileSync(resolve(ROOT, 'evals/chat/golden.json'), 'utf8'));
  const problems = validateGolden(golden);
  if (problems.length) {
    console.error(`golden.json is invalid:\n  ${problems.join('\n  ')}`);
    return 2;
  }

  const today = args.today ?? new Date();
  const items = golden.items
    .map((i) => withDefaults(i, golden))
    .filter((i) => (args.only ? args.only.includes(i.id) : i.suites.includes(args.suite)));
  const run = {
    base: args.base,
    suite: args.only ? `only ${args.only.join(',')}` : args.suite,
    provider: args.provider,
    date: today.toISOString().slice(0, 10),
    results: [],
    calls: 0,
    judgeCalls: 0,
    judgeErrors: 0,
  };
  const finish = (code) => {
    const summary = renderSummary(run);
    console.log(`\n${summary}\n`);
    if (args.summary) writeFileSync(args.summary, `${summary}\n`);
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${summary}\n\n`);
    if (args.json) writeFileSync(args.json, `${JSON.stringify(run, null, 2)}\n`);
    return code;
  };

  if (!items.length) {
    console.error(`no items in suite ${run.suite}`);
    return 2;
  }

  const headers = headersFor(env, args.provider);
  const pre = await preflight(args.base, headers);
  if (pre.status === 0) {
    run.skipped = `Could not reach ${args.base}: ${pre.error}`;
    run.failedItems = [];
    return finish(2);
  }
  if ([301, 302, 307, 308, 401, 403].includes(pre.status)) {
    run.skipped = `${args.base} answered ${pre.status}: the deployment is protected. Set VERCEL_AUTOMATION_BYPASS_SECRET.`;
    run.failedItems = [];
    return finish(2);
  }
  if (env.EVAL_TOKEN && !pre.granted) {
    run.skipped = `EVAL_TOKEN was not accepted by ${args.base}: it is not configured there, or the values differ.`;
    run.failedItems = [];
    return finish(2);
  }
  if (!env.EVAL_TOKEN && !args.allowPublic) {
    run.skipped = 'EVAL_TOKEN is not set, so the run was skipped. With --allow-public it runs against the public rate limit and its questions are recorded in analytics.';
    run.failedItems = [];
    return finish(0);
  }
  if (args.provider && !pre.granted) {
    console.error('--provider needs an accepted EVAL_TOKEN: the public cannot choose a provider.');
    return 2;
  }

  let last = 0;
  const pace = async () => {
    if (pre.granted) return;
    const wait = last + PUBLIC_PACE_MS - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
  };
  if (!pre.granted) console.warn('Running without an accepted EVAL_TOKEN: paced to the public limit, and recorded in analytics.');

  const judgeWith = await makeJudge(env, args.judge);
  run.judgeModel = judgeWith?.model ?? null;

  for (const item of items) {
    const known = knownFor(item, golden);
    let attempt = 0;
    let result;
    while (true) {
      const { response, calls } = await runTurns(item, args.base, headers, pace);
      run.calls += calls;
      const checks = runChecks(item, response, { golden, today, pinnedProvider: args.provider ?? null });
      if (item.judge && response.ok && !args.provider && judgeWith) {
        const verdict = await judge(judgeWith.client, judgeWith.model, item, response.reply, today);
        run.judgeCalls += 1;
        if (verdict.error) {
          run.judgeErrors += 1;
          run.judgeErrorDetail ??= verdict.detail;
        }
        checks.push(verdict);
      }
      // A judge that could not run says nothing about the reply.
      const graded = checks.filter((c) => !c.error);
      result = { id: item.id, response, checks, ...outcomeOf(graded, known, quietFor(item, golden)), retried: attempt > 0 };
      if (result.outcome === 'pass' || attempt >= args.retries) break;
      attempt += 1;
    }
    run.results.push(result);
    const mark = result.outcome === 'pass' ? 'pass' : 'FAIL';
    const why = result.failed.map((c) => c.name).join(', ');
    console.log(`${mark.padEnd(4)} ${item.id.padEnd(24)} ${result.response.latencyS?.toFixed(1).padStart(5)} s  ${why}`);
  }

  run.failedItems = run.results.filter((r) => r.outcome === 'fail').map((r) => r.id);
  run.knownOpen = run.results.reduce((n, r) => n + r.knownFailing.length, 0);
  run.globalFixed = globalFixed(run.results, golden);
  run.fixedCount = run.results.reduce((n, r) => n + r.fixed.length, 0) + run.globalFixed.length;
  run.medianS = median(run.results.map((r) => r.response.latencyS).filter((x) => typeof x === 'number'));
  if (run.failedItems.length) return finish(1);
  // A configured judge that never answered (bad key, no credit) would otherwise
  // let rubric items pass on their looser rules: a setup error, not a pass.
  if (run.judgeCalls > 0 && run.judgeErrors === run.judgeCalls) return finish(2);
  return finish(0);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => process.exit(code),
    (err) => {
      console.error(err);
      process.exit(2);
    },
  );
}
