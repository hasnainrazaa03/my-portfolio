/**
 * chatEvalAccess.test.js — the eval token on /api/chat.
 *
 * The daily and PR chat checks (scripts/evalChat.js) call the real endpoint.
 * With the token they must stay out of the analytics table, get their own rate
 * budget, see which model answered, and may pin one provider. Without it — or
 * with a wrong, short or absent token — a request is an ordinary visitor's.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { evalAccess } from '../../api/_lib/evalAccess';

const runChain = vi.fn();
const runChainStream = vi.fn();
const recordInteraction = vi.fn().mockResolvedValue(undefined);

vi.mock('../../api/_lib/llm', async (importOriginal) => ({
  ...(await importOriginal()),
  runChain: (...args) => runChain(...args),
  runChainStream: (...args) => runChainStream(...args),
}));
vi.mock('../../api/_lib/analyticsLog', () => ({ recordInteraction: (...a) => recordInteraction(...a) }));

const TOKEN = 'eval-token-0123456789abcdef-xyz';

function makeRes() {
  const res = { statusCode: 200, headers: {}, body: undefined, chunks: [] };
  res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v; return res; };
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (b) => { res.body = b; return res; };
  res.write = (c) => { res.chunks.push(String(c)); return true; };
  res.flushHeaders = () => {};
  res.end = () => res;
  return res;
}

/** SSE frames written by the handler, parsed. */
function frames(res) {
  return res.chunks.join('').split('\n\n').filter(Boolean).map((block) => {
    const event = /^event: (.*)$/m.exec(block)?.[1];
    const data = /^data: (.*)$/m.exec(block)?.[1];
    return { event, data: data ? JSON.parse(data) : null };
  });
}

let ipCounter = 0;
function makeReq(body, headers = {}) {
  const ip = `198.51.100.${(ipCounter += 1)}`;
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, ...headers },
    socket: { remoteAddress: ip },
    body,
    on() { return this; },
  };
}

async function handler() {
  return (await import('../../api/chat')).default;
}

beforeEach(() => {
  runChain.mockReset().mockResolvedValue({ text: 'I study at USC.', provider: 'anthropic', model: 'claude-test' });
  runChainStream.mockReset().mockImplementation(async (_s, _t, onDelta) => {
    onDelta('I study at USC.');
    return { text: 'I study at USC.', provider: 'anthropic', model: 'claude-test' };
  });
  recordInteraction.mockClear();
  delete process.env.SENTRY_DSN;
});

afterEach(() => {
  delete process.env.EVAL_TOKEN;
});

describe('evalAccess', () => {
  it('grants nothing when EVAL_TOKEN is not configured', () => {
    expect(evalAccess({ 'x-eval-token': TOKEN })).toEqual({ granted: false, provider: null });
  });

  it('grants access only for the exact token', () => {
    process.env.EVAL_TOKEN = TOKEN;
    expect(evalAccess({ 'x-eval-token': TOKEN }).granted).toBe(true);
    expect(evalAccess({ 'x-eval-token': `${TOKEN}x` }).granted).toBe(false);
    expect(evalAccess({ 'x-eval-token': TOKEN.slice(0, -1) }).granted).toBe(false);
    expect(evalAccess({}).granted).toBe(false);
  });

  it('ignores a configured token that is too short to be safe', () => {
    process.env.EVAL_TOKEN = 'short-token';
    expect(evalAccess({ 'x-eval-token': 'short-token' }).granted).toBe(false);
  });

  it('ignores a masked placeholder stored as the token', () => {
    process.env.EVAL_TOKEN = '•'.repeat(32);
    expect(evalAccess({ 'x-eval-token': '•'.repeat(32) }).granted).toBe(false);
  });

  it('pins a provider only from the fixed list, and only with the token', () => {
    process.env.EVAL_TOKEN = TOKEN;
    expect(evalAccess({ 'x-eval-token': TOKEN, 'x-eval-provider': 'Gemini' }).provider).toBe('gemini');
    expect(evalAccess({ 'x-eval-token': TOKEN, 'x-eval-provider': 'openai' }).provider).toBe(null);
    expect(evalAccess({ 'x-eval-provider': 'gemini' }).provider).toBe(null);
  });
});

describe('POST /api/chat with the eval token', () => {
  it('a visitor request is recorded and carries no eval marker or model id', async () => {
    process.env.EVAL_TOKEN = TOKEN;
    const res = makeRes();
    await (await handler())(makeReq({ message: 'Where do you study?' }), res);

    expect(res.statusCode).toBe(200);
    expect(res.headers['x-eval']).toBeUndefined();
    expect(res.body.model).toBeUndefined();
    expect(recordInteraction).toHaveBeenCalledTimes(1);
  });

  it('an eval request is marked, skips analytics, and reports the model', async () => {
    process.env.EVAL_TOKEN = TOKEN;
    const res = makeRes();
    await (await handler())(makeReq({ message: 'Where do you study?' }, { 'x-eval-token': TOKEN }), res);

    expect(res.statusCode).toBe(200);
    expect(res.headers['x-eval']).toBe('1');
    expect(res.headers['x-ratelimit-limit']).toBe('60');
    expect(res.body).toMatchObject({ provider: 'anthropic', model: 'claude-test' });
    expect(recordInteraction).not.toHaveBeenCalled();
  });

  it('marks the preflight (a malformed body) before any model call', async () => {
    process.env.EVAL_TOKEN = TOKEN;
    const req = makeReq(undefined, { 'x-eval-token': TOKEN });
    Object.defineProperty(req, 'body', { get() { throw new SyntaxError('bad json'); } });
    const res = makeRes();
    await (await handler())(req, res);

    expect(res.statusCode).toBe(400);
    expect(res.headers['x-eval']).toBe('1');
    expect(runChain).not.toHaveBeenCalled();
  });

  it('a wrong token is an ordinary visitor request', async () => {
    process.env.EVAL_TOKEN = TOKEN;
    const res = makeRes();
    await (await handler())(makeReq({ message: 'Where do you study?' }, { 'x-eval-token': 'nope' }), res);

    expect(res.headers['x-eval']).toBeUndefined();
    expect(recordInteraction).toHaveBeenCalledTimes(1);
  });

  it('shares one eval rate budget across all addresses', async () => {
    process.env.EVAL_TOKEN = TOKEN;
    const h = await handler();
    const a = makeRes();
    const b = makeRes();
    await h(makeReq({ message: 'Where do you study?' }, { 'x-eval-token': TOKEN }), a);
    await h(makeReq({ message: 'Where do you study?' }, { 'x-eval-token': TOKEN }), b);
    // Two different IPs (makeReq gives each its own), one bucket: the second sees one fewer.
    expect(Number(b.headers['x-ratelimit-remaining'])).toBe(Number(a.headers['x-ratelimit-remaining']) - 1);
  });

  it('pins the chain to the requested provider', async () => {
    process.env.EVAL_TOKEN = TOKEN;
    await (await handler())(
      makeReq({ message: 'Where do you study?' }, { 'x-eval-token': TOKEN, 'x-eval-provider': 'huggingface' }),
      makeRes(),
    );
    const registry = runChain.mock.calls[0][3];
    expect(Object.keys(registry)).toEqual(['huggingface']);
  });

  it('never pins a provider for a visitor, even if asked', async () => {
    process.env.EVAL_TOKEN = TOKEN;
    await (await handler())(makeReq({ message: 'Where do you study?' }, { 'x-eval-provider': 'huggingface' }), makeRes());
    expect(runChain.mock.calls[0][3]).toBeUndefined();
  });

  it('streams with the model id in the done frame and skips analytics', async () => {
    process.env.EVAL_TOKEN = TOKEN;
    const res = makeRes();
    await (await handler())(makeReq({ message: 'Where do you study?', stream: true }, { 'x-eval-token': TOKEN }), res);

    const done = frames(res).find((f) => f.event === 'done');
    expect(done.data).toMatchObject({ provider: 'anthropic', model: 'claude-test' });
    expect(recordInteraction).not.toHaveBeenCalled();
  });

  it('a visitor stream records the exchange and omits the model id', async () => {
    process.env.EVAL_TOKEN = TOKEN;
    const res = makeRes();
    await (await handler())(makeReq({ message: 'Where do you study?', stream: true }), res);

    const done = frames(res).find((f) => f.event === 'done');
    expect(done.data.model).toBeUndefined();
    expect(recordInteraction).toHaveBeenCalledTimes(1);
  });
});
