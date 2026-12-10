import { timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import { usableSecret } from './secrets.js';
import type { ProviderName } from './llm.js';

/**
 * evalAccess — lets the automated chat evaluation (scripts/evalChat.js) call
 * the real /api/chat without polluting what the endpoint exists to measure.
 *
 * A request carrying `x-eval-token` equal to the EVAL_TOKEN env var:
 *   - is NOT written to the analytics table, so /insights shows only what
 *     visitors asked, never the daily check's golden questions;
 *   - is rate limited on its own, higher budget instead of the public 10/min,
 *     so a 20-question run neither trips the limiter nor needs to crawl;
 *   - may pin the chain to ONE provider with `x-eval-provider`, which is how the
 *     weekly check proves the Gemini and Hugging Face fallbacks still answer.
 *     The public can never choose a provider (cost-steering); only a caller
 *     holding the token can, and only from the fixed list.
 *
 * Without EVAL_TOKEN configured, every request is an ordinary visitor request.
 * A token shorter than MIN_TOKEN_LENGTH is treated as not configured: this one
 * lifts the public rate limit, so a guessable value would be a cost hole.
 */

export interface EvalAccess {
  /** The request carried the configured EVAL_TOKEN. */
  granted: boolean;
  /** A single provider to pin the chain to; only ever set when granted. */
  provider: ProviderName | null;
}

const MIN_TOKEN_LENGTH = 24;
const PINNABLE: readonly ProviderName[] = ['anthropic', 'gemini', 'huggingface'];
const DENIED: EvalAccess = { granted: false, provider: null };

let warnedShort = false;

function headerValue(headers: IncomingHttpHeaders | undefined, name: string): string | undefined {
  const raw = headers?.[name];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function evalAccess(headers: IncomingHttpHeaders | undefined): EvalAccess {
  const expected = usableSecret(process.env.EVAL_TOKEN, 'EVAL_TOKEN');
  if (!expected) return DENIED;
  if (expected.length < MIN_TOKEN_LENGTH) {
    if (!warnedShort) {
      warnedShort = true;
      console.warn(`[evalAccess] EVAL_TOKEN is shorter than ${MIN_TOKEN_LENGTH} characters; ignoring it.`);
    }
    return DENIED;
  }

  const given = headerValue(headers, 'x-eval-token');
  if (!given || !sameSecret(given, expected)) return DENIED;

  const asked = headerValue(headers, 'x-eval-provider')?.trim().toLowerCase();
  const provider = PINNABLE.find((p) => p === asked) ?? null;
  return { granted: true, provider };
}
