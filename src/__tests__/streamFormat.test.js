/**
 * streamFormat.test.js — incremental reply formatting.
 *
 * The property that matters, and that every test here defends:
 *
 *   everything push() emits, concatenated, is a PREFIX of what finish() returns
 *
 * If that ever breaks, the UI shows text and then has to take it back — which
 * is exactly what streaming raw model output would do, since formatReply caps
 * at 3 sentences and owns the "[Ask about: …]" affordance.
 */
import { describe, it, expect } from 'vitest';
import {
  createReplyStreamer,
  visiblePrefix,
  withheldTailLength,
  suffixState,
} from '../../api/_lib/streamFormat';

/** Feed text in arbitrary slices, mimicking token boundaries. */
function stream(text, sliceAt, options) {
  const s = createReplyStreamer(options);
  let out = '';
  let completedAt = -1;
  const chunks = typeof sliceAt === 'number'
    ? text.match(new RegExp(`.{1,${sliceAt}}`, 'gs')) || []
    : sliceAt;
  chunks.forEach((c, i) => {
    const { emit, complete } = s.push(c);
    out += emit;
    if (complete && completedAt === -1) completedAt = i;
  });
  return { out, streamer: s, completedAt };
}

const fixedRand = () => 0;

describe('withheldTailLength', () => {
  it('withholds a trailing partial "[Ask about:"', () => {
    expect(withheldTailLength('I work at USC. [Ask')).toBe(4);
    expect(withheldTailLength('done. [')).toBe(1);
  });

  it('withholds nothing when the tail cannot become the suffix', () => {
    expect(withheldTailLength('I have a 4.0 GPA.')).toBe(0);
    expect(withheldTailLength('see [1] for details')).toBe(0);
  });

  it('does not withhold the complete suffix marker — that is handled separately', () => {
    // A full match is sliced off by visiblePrefix, not withheld as a partial.
    expect(withheldTailLength('[Ask about:')).toBe(0);
  });

  it('handles an empty string', () => {
    expect(withheldTailLength('')).toBe(0);
  });
});

describe('visiblePrefix', () => {
  it('passes short answers through untouched', () => {
    expect(visiblePrefix('I study at USC.', 3)).toEqual({ text: 'I study at USC.', capped: false });
  });

  it('caps once the model exceeds the sentence budget', () => {
    const raw = 'One. Two. Three. Four.';
    expect(visiblePrefix(raw, 3)).toEqual({ text: 'One. Two. Three.', capped: true });
  });

  it('does not cap on a partial sentence still being written', () => {
    // Three complete sentences plus an in-flight fourth is not yet an overflow.
    const { capped } = visiblePrefix('One. Two. Thre', 3);
    expect(capped).toBe(false);
  });

  it('cuts at the suffix and reports completion', () => {
    const r = visiblePrefix('I use React. [Ask about: my stack?]', 3);
    // Trailing space retained deliberately: it is present in the final reply
    // too, so keeping it preserves the prefix invariant. Trimming the end would
    // make the next delta start with a space that never lands.
    expect(r.text).toBe('I use React. ');
    expect(r.capped).toBe(true);
  });

  it('never splits a decimal — the bug replyFormat exists for', () => {
    const r = visiblePrefix('I hold a 3.8 GPA at USC. Second. Third. Fourth.', 3);
    expect(r.text).toContain('3.8 GPA');
  });
});

describe('createReplyStreamer', () => {
  it('emits a strict prefix of the final reply', () => {
    const text = 'I study at USC. I focus on ML.';
    const { out, streamer } = stream(text, 3, { rand: fixedRand });
    expect(streamer.finish().startsWith(out)).toBe(true);
  });

  it('reassembles exactly, regardless of chunk boundaries', () => {
    const text = 'I study at USC. I focus on ML.';
    for (const size of [1, 2, 3, 7, 100]) {
      expect(stream(text, size, { rand: fixedRand }).out).toBe(text);
    }
  });

  it('never emits the raw "[Ask about:" affordance', () => {
    const text = 'I use React. [Ask about: my stack or my roles?]';
    const { out, streamer } = stream(text, 4, { rand: fixedRand });
    expect(out).not.toContain('[Ask');
    expect(out.trim()).toBe('I use React.');
    // The separating space is emitted because the final reply contains it too;
    // the prefix invariant is what matters, not cosmetic trimming.
    expect(streamer.finish().startsWith(out)).toBe(true);
  });

  it('withholds a partial suffix across a chunk boundary', () => {
    // "[As" arrives, then "k about: x?]" — the bracket must never be painted.
    const { out } = stream('Done. ', ['Done. ', '[As', 'k about: x?]'], { rand: fixedRand });
    expect(out).not.toContain('[');
  });

  it('releases a bracket that turns out not to be the suffix', () => {
    const { out } = stream('', ['See [', '1] here.'], { rand: fixedRand });
    expect(out).toBe('See [1] here.');
  });

  it('signals complete at the cap so the caller can abort upstream', () => {
    const { completedAt } = stream('One. Two. Three. Four. Five.', 6, { rand: fixedRand });
    expect(completedAt).toBeGreaterThanOrEqual(0);
  });

  it('stops emitting after completion', () => {
    const s = createReplyStreamer({ rand: fixedRand });
    s.push('One. Two. Three. Four.');
    const after = s.push(' Five. Six.');
    expect(after.emit).toBe('');
  });

  it('caps the streamed text at three sentences', () => {
    const { out } = stream('One. Two. Three. Four. Five.', 5, { rand: fixedRand });
    expect(out).toBe('One. Two. Three.');
  });

  it('finish() matches the non-streaming contract — text plus one affordance', () => {
    const { streamer } = stream('I study at USC.', 4, { rand: fixedRand });
    const final = streamer.finish();
    expect(final).toMatch(/^I study at USC\. \[Ask about: .+\?\]$/);
  });

  it('preserves the model\'s own affordance rather than stacking a second', () => {
    const { streamer } = stream('I use React. [Ask about: my stack?]', 5, { rand: fixedRand });
    expect(streamer.finish()).toBe('I use React. [Ask about: my stack?]');
  });

  it('ignores empty deltas', () => {
    const s = createReplyStreamer({ rand: fixedRand });
    expect(s.push('').emit).toBe('');
  });

  it('tracks the raw text for logging', () => {
    const s = createReplyStreamer({ rand: fixedRand });
    s.push('One. ');
    s.push('Two.');
    expect(s.rawText).toBe('One. Two.');
  });

  it('handles a completion that never terminates its last sentence', () => {
    const { out, streamer } = stream('I was cut off mid', 5, { rand: fixedRand });
    expect(streamer.finish().startsWith(out)).toBe(true);
    // formatReply closes the sentence; the streamed part is still a prefix.
    expect(streamer.finish()).toContain('I was cut off mid.');
  });
});

/**
 * Regression guard for a bug that only appeared in production: the streaming
 * branch flushes headers before the first token, so any later res.setHeader
 * throws ERR_HTTP_HEADERS_SENT. That threw AFTER a fully successful stream, and
 * the catch reported it as an upstream failure — so every good answer ended in
 * an `error` event and lost its "[Ask about: …]" chips.
 *
 * Unit tests could not have caught it (nothing here runs the handler against a
 * real ServerResponse), so this asserts the invariant at the source level: the
 * streaming path must not set headers after flushing them.
 */
describe('streaming handler header discipline', () => {
  it('never calls res.setHeader after the headers are flushed', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    // cwd-relative, matching apiEsmImports.test.js — `import.meta.url` is not a
    // file: URL under the vitest environment this suite runs in.
    const src = readFileSync(resolve(process.cwd(), 'api/chat.ts'), 'utf8');

    const stream = src.slice(
      src.indexOf('async function streamResponse'),
      src.indexOf('export default async function handler'),
    );
    expect(stream).toContain('flushHeaders');

    const afterFlush = stream.slice(stream.indexOf('flushHeaders'));
    const setHeaderCalls = afterFlush.match(/^\s*res\.setHeader\(/gm) || [];
    expect(setHeaderCalls).toEqual([]);
  });
});

/** Push chunks the way api/chat.ts does: stop at the first `complete`, as the upstream is aborted. */
function streamLikeTheHandler(chunks, options = { rand: () => 0 }) {
  const s = createReplyStreamer(options);
  let out = '';
  let pushed = 0;
  for (const c of chunks) {
    pushed += 1;
    const { emit, complete } = s.push(c);
    out += emit;
    if (complete) break;
  }
  return { out, reply: s.finish(), pushed };
}

describe('the model\'s own suggestions survive the stream', () => {
  const answer = 'I cut onboarding to 2.5 days. ';
  const suffix = '[Ask about: the Pega workflow, or the statistics?]';

  it('keeps reading after "[Ask about:" until the block closes', () => {
    const { reply, pushed } = streamLikeTheHandler([answer, '[Ask about: ', 'the Pega workflow, ', 'or the statistics?]', ' trailing']);
    expect(reply).toBe(`${answer}${suffix}`);
    // ...and stops right there: the trailing chunk is never read.
    expect(pushed).toBe(4);
  });

  it('keeps them at every chunk boundary', () => {
    const text = `${answer}${suffix}`;
    for (let size = 1; size <= text.length; size += 1) {
      const chunks = text.match(new RegExp(`.{1,${size}}`, 'gs'));
      const { out, reply } = streamLikeTheHandler(chunks);
      expect(reply, `chunk size ${size}`).toBe(text);
      // The visible text is the whole answer and a prefix of the final reply.
      expect(out.trimEnd(), `chunk size ${size}`).toBe(answer.trimEnd());
      expect(reply.startsWith(out), `chunk size ${size}`).toBe(true);
    }
  });

  it('never streams the suggestion block itself', () => {
    const { out } = streamLikeTheHandler([answer, '[Ask about: ', 'the Pega workflow?]']);
    expect(out).not.toContain('[Ask');
  });

  it('gives up on a block that never closes, and uses the defaults', () => {
    const endless = `[Ask about: ${'and more '.repeat(60)}`;
    const { reply, pushed } = streamLikeTheHandler([answer, endless, 'never read']);
    expect(pushed).toBe(2);
    expect(reply).toMatch(/\[Ask about: [^\]]+\?\]$/);
    expect(reply).not.toContain('and more');
  });

  it('still stops at the sentence cap when no block has begun, to save tokens', () => {
    const { pushed, reply } = streamLikeTheHandler(['One. Two. Three. ', 'Four. ', 'Five. ', '[Ask about: x?]']);
    expect(pushed).toBe(2);
    expect(reply).toMatch(/^One\. Two\. Three\. \[Ask about:/);
  });

  it('reports the block\'s state', () => {
    expect(suffixState('No block here.')).toBe('none');
    expect(suffixState('Text. [Ask about: a, b')).toBe('open');
    expect(suffixState('Text. [ask about: a, b?]')).toBe('closed');
    expect(suffixState(`Text. [Ask about: ${'x'.repeat(400)}`)).toBe('runaway');
  });
});
