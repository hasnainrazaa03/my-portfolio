// @vitest-environment node
/**
 * The exact request the chat sends to each Claude model.
 *
 * Every model family accepts a different spelling of "don't think" and of
 * sampling, and the wrong one is a 400. A 400 does not show: the chain falls
 * through to Gemini, so the chat keeps answering, just from the wrong model.
 * These tests pin the request body per model, through the real call paths
 * (plain and streaming) with the SDK mocked, so nothing here calls the API.
 *
 * Rules, from Anthropic's migration notes:
 *   Sonnet 5.5   `disabled` thinking 400s; `between_tools` turns it off
 *   Opus 5.5     thinking cannot be turned off; `disabled` 400s
 *   Haiku 5.5    any temperature / top_p / top_k 400s; `disabled` is accepted
 *   Fable 5.x    thinking always on; `disabled` 400s
 *   Sonnet 5, Opus 5 / 4.8 / 4.7   `disabled` accepted, temperature 400s
 *   between_tools on any model but Sonnet 5.5 is itself a 400
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { tuningFor, anthropicParams, pinnedProviders, pinnedStreamProviders } from '../../api/_lib/llm';

const create = vi.fn();
const stream = vi.fn();
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    constructor() {
      this.messages = { create: (...a) => create(...a), stream: (...a) => stream(...a) };
    }
  },
}));

/** A stream that yields one text delta, after a thinking delta the chat must skip. */
function fakeStream(text) {
  return {
    abort: vi.fn(),
    async *[Symbol.asyncIterator]() {
      yield { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: '' } };
      yield { type: 'content_block_delta', delta: { type: 'text_delta', text } };
    },
  };
}

const KNOWN = [
  'claude-sonnet-5-5',
  'claude-opus-5-5',
  'claude-haiku-5-5',
  'claude-fable-5',
  'claude-fable-5-2',
  'claude-mythos-5',
  'claude-sonnet-5',
  'claude-opus-5',
  'claude-opus-4-8',
  'claude-opus-4-7',
  'claude-sonnet-4-6',
  'claude-opus-4-6',
  'claude-sonnet-4-5',
  'claude-haiku-4-5',
  'claude-haiku-4-5-20251001',
];

const body = (model) => anthropicParams(tuningFor(model));

describe('the request each model gets', () => {
  it('Sonnet 5.5: thinking off with between_tools, never disabled, no temperature', () => {
    expect(body('claude-sonnet-5-5')).toEqual({
      max_tokens: 1024,
      thinking: { type: 'between_tools' },
      output_config: { effort: 'low' },
    });
  });

  it('Opus 5.5: no thinking field at all, since it cannot be turned off; room for thinking', () => {
    expect(body('claude-opus-5-5')).toEqual({ max_tokens: 4096, output_config: { effort: 'low' } });
  });

  it('Haiku 5.5: no temperature; thinking disabled at low effort', () => {
    expect(body('claude-haiku-5-5')).toEqual({
      max_tokens: 1024,
      thinking: { type: 'disabled' },
      output_config: { effort: 'low' },
    });
  });

  it('Fable 5.x and Mythos: no thinking field, room for thinking', () => {
    for (const m of ['claude-fable-5', 'claude-fable-5-1', 'claude-fable-5-2', 'claude-mythos-5']) {
      expect(body(m), m).toEqual({ max_tokens: 4096, output_config: { effort: 'low' } });
    }
  });

  it('Sonnet 5 and Opus 5 / 4.8 / 4.7 keep their working shape', () => {
    for (const m of ['claude-sonnet-5', 'claude-opus-5', 'claude-opus-4-8', 'claude-opus-4-7']) {
      expect(body(m), m).toEqual({ max_tokens: 1024, thinking: { type: 'disabled' }, output_config: { effort: 'low' } });
    }
  });

  it('Haiku 4.5 and Sonnet 4.5, dated or not, get no effort and keep their temperature', () => {
    for (const m of ['claude-haiku-4-5', 'claude-haiku-4-5-20251001', 'claude-sonnet-4-5', 'claude-sonnet-4-20250514', 'claude-3-5-haiku-latest']) {
      expect(body(m), m).toEqual({ max_tokens: 1024, temperature: 0.4 });
    }
  });

  it('a dated snapshot is tuned like its alias', () => {
    expect(body('claude-sonnet-5-20260301')).toEqual(body('claude-sonnet-5'));
    expect(body('claude-haiku-5-5-20261001')).toEqual(body('claude-haiku-5-5'));
  });
});

describe('the rules no model may break', () => {
  it('between_tools goes only to Sonnet 5.5', () => {
    for (const m of KNOWN.filter((x) => x !== 'claude-sonnet-5-5')) {
      expect(body(m).thinking?.type, m).not.toBe('between_tools');
    }
  });

  it('disabled never goes to Sonnet 5.5, Opus 5.5, Fable or Mythos', () => {
    for (const m of ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-fable-5', 'claude-fable-5-2', 'claude-mythos-5']) {
      expect(body(m).thinking?.type, m).not.toBe('disabled');
    }
  });

  it('temperature goes only to the 4.6 family and older', () => {
    for (const m of ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5', 'claude-fable-5', 'claude-sonnet-5', 'claude-opus-4-7']) {
      expect(body(m), m).not.toHaveProperty('temperature');
    }
  });

  it('a model newer than this code gets only what every model accepts', () => {
    // The 5.5 models would have matched the old `sonnet-5` prefix and been sent
    // `disabled`; a future 5.x must not repeat that.
    for (const m of ['claude-sonnet-5-6', 'claude-opus-6', 'claude-haiku-6', 'some-future-model']) {
      expect(body(m), m).toEqual({ max_tokens: 4096 });
    }
  });
});

describe('the real call paths send that request', () => {
  const saved = { ...process.env };
  beforeEach(() => {
    process.env.ANTHROPIC_API_KEY = 'sk-ant-test';
    create.mockReset().mockResolvedValue({
      stop_reason: 'end_turn',
      content: [
        { type: 'thinking', thinking: '', signature: 's' },
        { type: 'text', text: 'I build AI systems.' },
      ],
    });
    stream.mockReset().mockImplementation(() => fakeStream('I build AI systems.'));
  });
  afterEach(() => {
    process.env = { ...saved };
  });

  for (const model of ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5', 'claude-sonnet-5']) {
    it(`${model}: the plain call`, async () => {
      process.env.ANTHROPIC_MODEL = model;
      const result = await pinnedProviders('anthropic').anthropic('system', [{ role: 'user', content: 'hi' }]);
      expect(create.mock.calls[0][0]).toMatchObject({ model, ...body(model) });
      expect(create.mock.calls[0][0].thinking).toEqual(body(model).thinking);
      // None of these four takes a temperature.
      expect(create.mock.calls[0][0]).not.toHaveProperty('temperature');
      // Read by block type: a leading thinking block is not the answer.
      expect(result).toEqual({ text: 'I build AI systems.', provider: 'anthropic', model });
    });

    it(`${model}: the streaming call`, async () => {
      process.env.ANTHROPIC_MODEL = model;
      const deltas = [];
      const result = await pinnedStreamProviders('anthropic').anthropic('system', [{ role: 'user', content: 'hi' }], (d) => {
        deltas.push(d);
      });
      expect(stream.mock.calls[0][0]).toMatchObject({ model, ...body(model) });
      expect(stream.mock.calls[0][0].thinking).toEqual(body(model).thinking);
      expect(deltas).toEqual(['I build AI systems.']);
      expect(result.text).toBe('I build AI systems.');
    });
  }

  it('defaults to claude-sonnet-5 when ANTHROPIC_MODEL is unset', async () => {
    delete process.env.ANTHROPIC_MODEL;
    await pinnedProviders('anthropic').anthropic('system', [{ role: 'user', content: 'hi' }]);
    expect(create.mock.calls[0][0]).toMatchObject({ model: 'claude-sonnet-5', thinking: { type: 'disabled' } });
  });
});
