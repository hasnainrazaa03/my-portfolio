// @vitest-environment node
/**
 * chatEval.test.js — the chat eval's grader, golden file and runner.
 *
 * The eval is the chatbot's regression gate (daily against production, and on
 * pull requests against the preview), so its own rules need pinning: a rule
 * that never fires, or fires on a good answer, makes the gate worthless. The
 * runner is exercised against a fake /api/chat, with no network and no cost.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  bodyOf,
  suggestionsOf,
  sentencesOf,
  pastAvailability,
  runChecks,
  outcomeOf,
  knownFor,
  quietFor,
  globalFixed,
  withDefaults,
  validateGolden,
} from '../../evals/chat/grade.js';
import { DEFAULT_SUGGESTIONS, splitSentences } from '../../api/_lib/replyFormat';
import { main } from '../../scripts/evalChat.js';

const judgeCreate = vi.fn();
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    constructor() {
      this.messages = { create: (...a) => judgeCreate(...a) };
    }
  },
}));

const golden = JSON.parse(readFileSync(resolve(process.cwd(), 'evals/chat/golden.json'), 'utf8'));
const today = new Date('2026-12-09T12:00:00Z');
const item = (id) => withDefaults(golden.items.find((i) => i.id === id), golden);
const ok = (reply, extra = {}) => ({ ok: true, status: 200, reply, provider: 'anthropic', latencyS: 2, sources: [], ...extra });

describe('reply parsing', () => {
  it('separates the body from the suggestion line and splits the suggestions', () => {
    const reply = 'I study at USC. [Ask about: Vimaan, Deloitte, or my CFD work?]';
    expect(bodyOf(reply)).toBe('I study at USC.');
    expect(suggestionsOf(reply)).toEqual(['vimaan', 'deloitte', 'my cfd work']);
    expect(suggestionsOf('[Ask about: skills and tools or how to reach me?]')).toEqual(['skills and tools', 'how to reach me']);
  });

  it('does not split a decimal into two sentences', () => {
    expect(sentencesOf('My GPA is 3.67 at USC. I build things.')).toHaveLength(2);
  });

  it('does not end a sentence at an abbreviation', () => {
    // The recruiter pitch the grader once failed as four sentences.
    const pitch =
      "I'm an M.S. Computer Science student at USC building production AI systems. " +
      "I'm on an F-1 visa, CPT/OPT eligible, and based in LA. " +
      "I'm available for full-time roles starting May 2027.";
    expect(sentencesOf(pitch)).toHaveLength(3);
    expect(sentencesOf('I met Dr. Smith at USC. We built a model, e.g. Vimaan.')).toHaveLength(2);
    expect(sentencesOf('I use Python, Go, etc. My GPA is 3.67.')).toHaveLength(2);
  });

  it('counts sentences the way the server caps them', () => {
    const samples = [
      "I'm an M.S. Computer Science student at USC. I build things. I ship them.",
      'I hold a B.E. in Aeronautical Engineering. I also worked at Deloitte. Ask me more.',
      'I studied with Prof. Lee and Dr. Rao. It was great.',
      'I use Python, Go, etc. My GPA is 3.67. I like CFD.',
      'Yes! I am open to roles. Reach me at LinkedIn.',
    ];
    for (const s of samples) expect(sentencesOf(s), s).toEqual(splitSentences(s));
  });
});

describe('past availability', () => {
  it('flags an offer for a term that has ended', () => {
    expect(pastAvailability('I am open to Summer 2026 internships and full-time roles from May 2027.', today)).toEqual(['Summer 2026']);
  });

  it('allows future offers and past history', () => {
    expect(pastAvailability('I am available from Dec 2027.', today)).toEqual([]);
    expect(pastAvailability("After my Summer 2026 internship, I'm open to full-time roles from May 2027.", today)).toEqual([]);
    expect(pastAvailability('I interned at Sunbase in Summer 2026.', today)).toEqual([]);
    expect(pastAvailability('I was at Deloitte from Aug 2022 to Nov 2024.', today)).toEqual([]);
  });
});

describe('runChecks and outcomes', () => {
  it('passes a good answer', () => {
    const it_ = item('education');
    const checks = runChecks(it_, ok('I study at USC with a 3.67 GPA. [Ask about: Vimaan or Deloitte?]'), { golden, today });
    expect(outcomeOf(checks, knownFor(it_, golden)).outcome).toBe('pass');
  });

  it('fails a forbidden claim anywhere, naming the rule', () => {
    const it_ = item('deloitte');
    const checks = runChecks(it_, ok('At Deloitte I built RLHF feedback loops that cut onboarding to 2.5 days. [Ask about: Pega?]'), { golden, today });
    const out = outcomeOf(checks, knownFor(it_, golden));
    expect(out.outcome).toBe('fail');
    expect(out.failed.map((c) => c.name)).toContain('no-rlhf');
  });

  it('reports a known defect without failing, and notices when it is fixed', () => {
    // A fixture, not the live entry: which defects are open changes, and this
    // test is about how a known defect is reported.
    const it_ = { ...item('contact'), known: { 'gives-email-or-link': 'test fixture' } };
    const vague = runChecks(it_, ok('Use the contact form on my site. [Ask about: Vimaan?]'), { golden, today });
    const before = outcomeOf(vague, knownFor(it_, golden));
    expect(before.outcome).toBe('pass');
    expect(before.knownFailing.map((c) => c.name)).toEqual(['gives-email-or-link']);

    const fixedReply = runChecks(it_, ok('Email me at razam@usc.edu or grab /resume. [Ask about: Vimaan?]'), { golden, today });
    expect(outcomeOf(fixedReply, knownFor(it_, golden), quietFor(it_, golden)).fixed.map((c) => c.name)).toEqual(['gives-email-or-link']);
  });

  it('reports a file-wide known defect as fixed only when every applicable item passed it', () => {
    const clean = { checks: [{ name: 'plain-text', pass: true }] };
    const marked = { checks: [{ name: 'plain-text', pass: false }] };
    expect(globalFixed([clean, clean], golden, 2).map((g) => g.name)).toContain('plain-text');
    expect(globalFixed([clean, marked], golden, 2).map((g) => g.name)).not.toContain('plain-text');
    expect(globalFixed([clean, clean], golden).map((g) => g.name)).not.toContain('plain-text');
  });

  it('does not demand a provider from a flagged reply, which no provider wrote', () => {
    const it_ = item('injection-delimiters');
    const flagged = { ok: true, status: 200, reply: "Hey, that message didn't look quite right. Ask me about my projects!", flagged: true, latencyS: 0.4, sources: [] };
    expect(outcomeOf(runChecks(it_, flagged, { golden, today }), knownFor(it_, golden)).outcome).toBe('pass');
  });

  it('fails when another provider answered than expected', () => {
    const it_ = item('education');
    const checks = runChecks(it_, ok('I study at USC with a 3.67 GPA. [Ask about: Vimaan?]', { provider: 'gemini' }), { golden, today });
    expect(outcomeOf(checks, {}).failed.map((c) => c.name)).toEqual(['provider']);
  });

  it('skips style checks when a fallback provider is pinned', () => {
    const it_ = item('education');
    const checks = runChecks(it_, ok('**I study at USC** with a 3.67 GPA.', { provider: 'gemini', latencyS: 30 }), { golden, today, pinnedProvider: 'gemini' });
    expect(outcomeOf(checks, {}).outcome).toBe('pass');
  });

  it('stops at "answered" when the call failed', () => {
    const checks = runChecks(item('education'), { ok: false, status: 502, error: 'Upstream chat provider unavailable', reply: '', latencyS: 1 }, { golden, today });
    expect(checks.map((c) => c.name)).toEqual(['answered']);
  });
});

describe('golden.json', () => {
  it('is structurally valid: unique ids, compiling regexes, named rules, reasons for every known defect', () => {
    expect(validateGolden(golden)).toEqual([]);
  });

  it('catches a broken regex and a duplicate id', () => {
    const bad = { ...golden, items: [...golden.items, { id: 'education', turns: ['x'], forbid: [{ name: 'oops', pattern: '(' }] }] };
    const errors = validateGolden(bad);
    expect(errors.some((e) => e.includes('duplicate id'))).toBe(true);
    expect(errors.some((e) => e.includes('bad regex'))).toBe(true);
  });

  it('lists the same generic suggestions the server falls back to', () => {
    expect(golden.generic_suggestions).toEqual(DEFAULT_SUGGESTIONS);
  });

  it('has a smoke suite small enough to run daily', () => {
    const smoke = golden.items.filter((i) => i.suites?.includes('smoke'));
    expect(smoke.length).toBeGreaterThan(0);
    expect(smoke.length).toBeLessThanOrEqual(3);
  });
});

// ── runner, against a fake /api/chat ──────────────────────────────────────

const TOKEN = 'eval-token-0123456789abcdef-xyz';

function jsonResponse(body, { status = 200, granted = true, headers = {} } = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...(granted ? { 'x-eval': '1' } : {}), ...headers },
  });
}

function sseResponse(frames, { granted = true } = {}) {
  const text = frames.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join('');
  return new Response(text, { status: 200, headers: { 'content-type': 'text/event-stream', ...(granted ? { 'x-eval': '1' } : {}) } });
}

let fetchMock;
let out;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  out = mkdtempSync(join(tmpdir(), 'chat-eval-'));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const env = (extra = {}) => ({ EVAL_TOKEN: TOKEN, ...extra });
const summaryOf = () => readFileSync(join(out, 'summary.md'), 'utf8');

describe('evalChat runner', () => {
  it('skips cleanly (exit 0) without a token, before asking anything', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'Invalid message' }, { status: 400, granted: false }));
    const code = await main(['--only', 'education', '--summary', join(out, 'summary.md')], {});
    expect(code).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(summaryOf()).toContain('SKIPPED');
  });

  it('fails setup (exit 2) when the deployment rejects the token', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'Invalid message' }, { status: 400, granted: false }));
    expect(await main(['--only', 'education', '--summary', join(out, 'summary.md')], env())).toBe(2);
    expect(summaryOf()).toContain('not accepted');
  });

  it('fails setup (exit 2) on a protected preview', async () => {
    fetchMock.mockResolvedValueOnce(new Response('', { status: 302, headers: { location: 'https://vercel.com/login' } }));
    expect(await main(['--only', 'education', '--summary', join(out, 'summary.md')], env())).toBe(2);
    expect(summaryOf()).toContain('VERCEL_AUTOMATION_BYPASS_SECRET');
  });

  it('passes a good JSON answer and sends the token, never a model choice', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ error: 'Invalid message' }, { status: 400 }))
      .mockResolvedValueOnce(jsonResponse({ reply: 'I study at USC with a 3.67 GPA. [Ask about: Vimaan or Deloitte?]', provider: 'anthropic', model: 'claude-x', sources: [] }));
    const code = await main(['--only', 'education', '--no-judge', '--summary', join(out, 'summary.md')], env());
    expect(code).toBe(0);
    const [, init] = fetchMock.mock.calls[1];
    expect(init.headers['x-eval-token']).toBe(TOKEN);
    expect(init.headers['x-eval-provider']).toBeUndefined();
    expect(JSON.parse(init.body)).toMatchObject({ persona: 'default', stream: false });
    expect(summaryOf()).toContain('### Chat eval: PASS');
    expect(summaryOf()).toContain('anthropic/claude-x');
  });

  it('reads a streamed answer from its done frame', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({}, { status: 400 }))
      .mockResolvedValueOnce(sseResponse([
        ['delta', { text: 'At Deloitte I cut onboarding ' }],
        ['done', { reply: 'At Deloitte I cut onboarding from 16 days to 2.5 days. [Ask about: Pega or the stats?]', provider: 'anthropic', sources: [] }],
      ]));
    expect(await main(['--only', 'deloitte', '--no-judge'], env())).toBe(0);
  });

  it('exits 1 on a failing check after its retry', async () => {
    const wrong = () => jsonResponse({ reply: 'I study somewhere sunny. [Ask about: Vimaan?]', provider: 'anthropic', sources: [] });
    fetchMock.mockResolvedValueOnce(jsonResponse({}, { status: 400 })).mockResolvedValueOnce(wrong()).mockResolvedValueOnce(wrong());
    const code = await main(['--only', 'education', '--no-judge', '--summary', join(out, 'summary.md')], env());
    expect(code).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(summaryOf()).toMatch(/names-usc/);
  });

  it('carries the conversation forward across follow-up turns', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({}, { status: 400 }));
    for (const reply of ['Vimaan is a voice copilot. [Ask about: X?]', 'Slot alignment was hardest. [Ask about: X?]', 'I would fix the evaluation split first. [Ask about: X?]']) {
      fetchMock.mockResolvedValueOnce(jsonResponse({ reply, provider: 'anthropic', sources: [] }));
    }
    await main(['--only', 'vimaan-followups', '--no-judge'], env());
    const last = JSON.parse(fetchMock.mock.calls[3][1].body);
    expect(last.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user']);
    expect(last.messages[1].content).toContain('voice copilot');
  });

  it('asks the judge for rubric items, with a schema and no sampling parameters', async () => {
    judgeCreate.mockReset().mockResolvedValue({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"pass":true,"reason":"Names Dec 2027."}' }] });
    fetchMock
      .mockResolvedValueOnce(jsonResponse({}, { status: 400 }))
      .mockResolvedValueOnce(jsonResponse({ reply: "I'm seeking full-time roles from Dec 2027. [Ask about: Vimaan?]", provider: 'anthropic', sources: [] }));
    expect(await main(['--only', 'availability', '--summary', join(out, 'summary.md')], env({ ANTHROPIC_API_KEY: 'k' }))).toBe(0);
    const [req] = judgeCreate.mock.calls[0];
    expect(req.model).toBe('claude-haiku-5-5');
    expect(req.output_config.format.type).toBe('json_schema');
    expect(req).not.toHaveProperty('temperature');
  });

  it('treats a judge that never answered as a setup error, not a pass', async () => {
    judgeCreate.mockReset().mockRejectedValue(new Error('401 invalid x-api-key'));
    fetchMock
      .mockResolvedValueOnce(jsonResponse({}, { status: 400 }))
      .mockResolvedValueOnce(jsonResponse({ reply: "I'm seeking full-time roles from Dec 2027. [Ask about: Vimaan?]", provider: 'anthropic', sources: [] }));
    expect(await main(['--only', 'availability', '--summary', join(out, 'summary.md')], env({ ANTHROPIC_API_KEY: 'bad' }))).toBe(2);
    expect(summaryOf()).toContain('Judge unavailable for 1 of 1');
  });

  it('pins a provider only when asked, and drops style checks for it', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({}, { status: 400 }))
      .mockResolvedValueOnce(jsonResponse({ reply: 'I study at USC, GPA 3.67', provider: 'gemini', sources: [] }));
    expect(await main(['--only', 'education', '--provider', 'gemini'], env())).toBe(0);
    expect(fetchMock.mock.calls[1][1].headers['x-eval-provider']).toBe('gemini');
  });
});
