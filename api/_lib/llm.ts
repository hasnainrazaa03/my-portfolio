import Anthropic from '@anthropic-ai/sdk';

/**
 * llm.ts — multi-provider chat backend with an ordered fallback chain.
 *
 * CONFIGURATION (all server-only; never exposed to the client)
 * ────────────────────────────────────────────────────────────
 *   LLM_CHAIN            Ordered, comma-separated provider list.
 *                        Default: "anthropic,gemini,huggingface"
 *   ANTHROPIC_API_KEY    Anthropic key.       ANTHROPIC_MODEL (default claude-sonnet-5)
 *   GEMINI_API_KEY       Google AI Studio.    GEMINI_MODEL    (default gemini-2.5-flash)
 *   HUGGINGFACE_API_KEY  HF Inference token.  HF_MODEL        (default Llama-3-8B-Instruct)
 *   LLM_TIMEOUT_MS       Per-provider budget (default 8000).
 *
 * Providers with no key configured are skipped silently, so a deploy that only
 * sets GEMINI_API_KEY simply runs Gemini-first with no code change. If every
 * configured provider fails, `runChain` throws and the caller falls back to the
 * canned local responder in src/services/chatService.ts.
 *
 * The chain is server-side ONLY. The client cannot request a provider or model
 * — that would be a cost-steering vector. See api/chat.ts.
 */

export type ProviderName = 'anthropic' | 'gemini' | 'huggingface';

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface LlmResult {
  text: string;
  provider: ProviderName;
  model: string;
  /** Upstream stopped early (token budget), so `text` is a fragment. */
  truncated?: boolean;
}

export interface ProviderAttempt {
  provider: ProviderName;
  error: string;
}

const VALID_PROVIDERS: readonly ProviderName[] = ['anthropic', 'gemini', 'huggingface'];
const DEFAULT_CHAIN: ProviderName[] = ['anthropic', 'gemini', 'huggingface'];

/**
 * Answers are 1-3 sentences, so this is headroom rather than a target.
 *
 * It is deliberately generous because current Gemini models spend *thinking*
 * tokens from this same budget: at 320 the observed reply was cut mid-word
 * ("...for the N") because reasoning had eaten the allowance. We also ask
 * Gemini to skip thinking outright (thinkingBudget: 0) — belt and braces.
 */
const MAX_OUTPUT_TOKENS = 1024;

/**
 * Per-provider budget, in milliseconds.
 *
 * The 8-second default is sized for a chat turn: one short answer from a small
 * prompt. A caller that sends a much larger prompt and asks for structured
 * output legitimately needs longer, and getting this wrong is expensive in a
 * way that hides — the provider times out, the chain silently falls through to
 * the next one, and the caller still gets an answer, just three times slower
 * and having paid for the abandoned calls. /api/fit was doing exactly that.
 */
function timeoutMs(override?: number): number {
  if (typeof override === 'number' && Number.isFinite(override) && override > 0) return override;
  const parsed = Number.parseInt(process.env.LLM_TIMEOUT_MS || '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 8000;
}

/** Per-call overrides. Everything optional; omitted means the chat defaults. */
export interface LlmOptions {
  /** Per-provider timeout. Raise it for large prompts or structured output. */
  timeoutMs?: number;
}

/**
 * Parse LLM_CHAIN into an ordered, de-duplicated provider list.
 * Unknown names are dropped rather than throwing — a typo in an env var
 * should degrade the chain, not take the endpoint down.
 */
export function resolveChain(raw: string | undefined = process.env.LLM_CHAIN): ProviderName[] {
  const parsed = (raw || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s): s is ProviderName => (VALID_PROVIDERS as readonly string[]).includes(s));

  const deduped = [...new Set(parsed)];
  return deduped.length ? deduped : DEFAULT_CHAIN;
}

// ── Anthropic ──────────────────────────────────────────────────────────────

type ThinkingMode = 'omit' | 'disable' | 'between_tools';

interface AnthropicTuning {
  /**
   * How to keep thinking out of a two-sentence persona reply, where it is pure
   * latency and cost. Each model accepts a different spelling, and the wrong
   * one is a 400 that silently pushes every chat onto the fallback provider:
   * - `disable`: send {type:'disabled'}. Sonnet 5 / Opus 5 / 4.8 / 4.7 /
   *   Haiku 5.5, at effort high or below.
   * - `between_tools`: Sonnet 5.5's thinking-off setting; it 400s `disabled`,
   *   and every other model 400s `between_tools`.
   * - `omit`: leave the field off. Opus 5.5 and Fable/Mythos think always and
   *   400 on `disabled`; the 4.6 family and older don't think unless asked.
   */
  thinking: ThinkingMode;
  /** `output_config.effort` is GA on 4.6+; it ERRORS on Haiku 4.5 / Sonnet 4.5. */
  effort: 'low' | null;
  /** temperature is REJECTED (400) on Sonnet 5+, Opus 4.7+, Haiku 5.5 and Fable. */
  temperature: number | null;
  /**
   * Thinking counts toward max_tokens. Where it cannot be turned off, a reply-
   * sized cap lets it use the whole budget and return no text at all.
   */
  maxTokens: number;
}

/** Room for short adaptive thinking plus the reply, on models that always think. */
const THINKING_MAX_TOKENS = 4096;

/** An optional `-YYYYMMDD` snapshot suffix after a model alias. */
const DATED = '(-\\d{8})?$';
const family = (pattern: string) => new RegExp(`^claude-(${pattern})${DATED}`);

export function tuningFor(model: string): AnthropicTuning {
  if (family('sonnet-5-5').test(model)) {
    return { thinking: 'between_tools', effort: 'low', temperature: null, maxTokens: MAX_OUTPUT_TOKENS };
  }
  if (family('opus-5-5|(fable|mythos)-5(-\\d)?').test(model)) {
    return { thinking: 'omit', effort: 'low', temperature: null, maxTokens: THINKING_MAX_TOKENS };
  }
  if (family('haiku-5-5|sonnet-5|opus-5|opus-4-8|opus-4-7').test(model)) {
    return { thinking: 'disable', effort: 'low', temperature: null, maxTokens: MAX_OUTPUT_TOKENS };
  }
  // 4.6 family: thinking off unless requested, effort GA, sampling allowed.
  if (family('sonnet-4-6|opus-4-6').test(model)) {
    return { thinking: 'omit', effort: 'low', temperature: 0.4, maxTokens: MAX_OUTPUT_TOKENS };
  }
  // Haiku 4.5, Sonnet 4.5 and older: no effort (it errors), sampling allowed.
  if (/^claude-(3-|(haiku|sonnet|opus)-4(-[015])?(-\d{8})?$)/.test(model)) {
    return { thinking: 'omit', effort: null, temperature: 0.4, maxTokens: MAX_OUTPUT_TOKENS };
  }
  // Anything unrecognised, such as a model newer than this code: send only what
  // every model accepts. It may think by default, so leave room for that.
  return { thinking: 'omit', effort: null, temperature: null, maxTokens: THINKING_MAX_TOKENS };
}

/**
 * The tuning as request fields, shared by the plain and streaming calls.
 * `between_tools` is newer than this SDK's types, so it goes in as a plain value.
 */
export function anthropicParams(tuning: AnthropicTuning) {
  const thinking =
    tuning.thinking === 'disable'
      ? { thinking: { type: 'disabled' } as Anthropic.ThinkingConfigParam }
      : tuning.thinking === 'between_tools'
        ? { thinking: { type: 'between_tools' } as unknown as Anthropic.ThinkingConfigParam }
        : {};
  return {
    max_tokens: tuning.maxTokens,
    ...thinking,
    ...(tuning.effort ? { output_config: { effort: tuning.effort } } : {}),
    ...(tuning.temperature !== null ? { temperature: tuning.temperature } : {}),
  };
}

async function callAnthropic(system: string, turns: ChatTurn[], opts: LlmOptions = {}): Promise<LlmResult> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY not configured');

  const model = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5';
  const tuning = tuningFor(model);
  const client = new Anthropic({ apiKey, timeout: timeoutMs(opts.timeoutMs), maxRetries: 1 });

  const response = await client.messages.create({
    model,
    ...anthropicParams(tuning),
    // The system prompt is byte-identical across every request, so a cache
    // breakpoint here is free upside. NOTE: at ~1K tokens this prompt sits
    // below the minimum cacheable prefix on most models, so caching will not
    // actually engage until the generated knowledge block grows — it costs
    // nothing to leave in place and starts paying off automatically.
    system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
    messages: turns.map((t) => ({ role: t.role, content: t.content })),
  });

  // Safety classifiers can decline with HTTP 200 + an empty content array.
  // Reading content[0] unconditionally would throw here.
  if (response.stop_reason === 'refusal') {
    throw new Error(`refused (${response.stop_details?.category ?? 'unspecified'})`);
  }

  const text = response.content
    .filter((block): block is Anthropic.TextBlock => block.type === 'text')
    .map((block) => block.text)
    .join('')
    .trim();

  if (!text) throw new Error('empty completion');
  return { text, provider: 'anthropic', model };
}

// ── Google Gemini ──────────────────────────────────────────────────────────

async function callGemini(system: string, turns: ChatTurn[], opts: LlmOptions = {}): Promise<LlmResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY not configured');

  const model = process.env.GEMINI_MODEL || 'gemini-flash-latest';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  const response = await fetch(url, {
    method: 'POST',
    // Key in a header, not the query string — query strings land in proxy and
    // access logs far more readily than headers do.
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    signal: AbortSignal.timeout(timeoutMs(opts.timeoutMs)),
    body: JSON.stringify({
      system_instruction: { parts: [{ text: system }] },
      contents: turns.map((t) => ({
        // Gemini names the assistant role "model".
        role: t.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: t.content }],
      })),
      generationConfig: {
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        temperature: 0.4,
        topP: 0.8,
        // No reasoning needed to recite a résumé fact, and thinking tokens
        // come out of maxOutputTokens on Gemini 2.5+.
        thinkingConfig: { thinkingBudget: 0 },
      },
    }),
  });

  const body = await response.text();
  if (!response.ok) throw new Error(`Gemini ${response.status}: ${body.substring(0, 120)}`);

  const data = JSON.parse(body);
  const candidate = data.candidates?.[0];
  const text = (candidate?.content?.parts ?? [])
    .map((p: { text?: string }) => p.text ?? '')
    .join('')
    .trim();

  if (!text) throw new Error('empty completion');

  // A MAX_TOKENS finish means the reply was cut mid-thought. Surface it rather
  // than silently returning a fragment — thinking tokens come out of the same
  // budget on current Gemini models, so this is the signal that the budget or
  // the thinking config needs revisiting.
  if (candidate?.finishReason && candidate.finishReason !== 'STOP') {
    console.warn(`[llm] gemini finishReason=${candidate.finishReason} usage=${JSON.stringify(data.usageMetadata ?? {})}`);
  }

  return { text, provider: 'gemini', model, truncated: candidate?.finishReason === 'MAX_TOKENS' };
}

// ── HuggingFace ────────────────────────────────────────────────────────────

async function callHuggingFace(system: string, turns: ChatTurn[], opts: LlmOptions = {}): Promise<LlmResult> {
  const token = process.env.HUGGINGFACE_API_KEY;
  if (!token) throw new Error('HUGGINGFACE_API_KEY not configured');

  const model = process.env.HF_MODEL || 'meta-llama/Llama-3.1-8B-Instruct';

  const response = await fetch('https://router.huggingface.co/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(timeoutMs(opts.timeoutMs)),
    body: JSON.stringify({
      model,
      messages: [{ role: 'system', content: system }, ...turns],
      // Was 90 with stop: ['\n\n'] — that truncated replies mid-sentence
      // before any formatting ran. Brevity is enforced by the system prompt.
      max_tokens: MAX_OUTPUT_TOKENS,
      temperature: 0.4,
      top_p: 0.7,
      stream: false,
    }),
  });

  const body = await response.text();
  if (!response.ok) throw new Error(`HuggingFace ${response.status}: ${body.substring(0, 120)}`);

  const data = JSON.parse(body);
  const text = String(data.choices?.[0]?.message?.content ?? '').trim();
  if (!text) throw new Error('empty completion');
  return { text, provider: 'huggingface', model };
}

const PROVIDERS: Record<ProviderName, (system: string, turns: ChatTurn[], opts?: LlmOptions) => Promise<LlmResult>> = {
  anthropic: callAnthropic,
  gemini: callGemini,
  huggingface: callHuggingFace,
};

/**
 * Registries holding ONE provider, for an authenticated eval run that pins the
 * chain (see _lib/evalAccess.ts). The provider still has to be in LLM_CHAIN
 * and configured; if it is not, the run fails like a real outage would.
 */
export function pinnedProviders(name: ProviderName): Partial<typeof PROVIDERS> {
  return { [name]: PROVIDERS[name] };
}

export function pinnedStreamProviders(name: ProviderName): Partial<typeof STREAM_PROVIDERS> {
  return { [name]: STREAM_PROVIDERS[name] };
}

export class AllProvidersFailedError extends Error {
  attempts: ProviderAttempt[];
  constructor(attempts: ProviderAttempt[]) {
    super(`all providers failed: ${attempts.map((a) => `${a.provider} (${a.error})`).join('; ')}`);
    this.name = 'AllProvidersFailedError';
    this.attempts = attempts;
  }
}

// ── Streaming ──────────────────────────────────────────────────────────────

/**
 * Called for each text delta. Return `true` to stop reading upstream — the
 * caller uses this once the visible answer has hit its sentence cap, which
 * saves the tokens the model would have spent finishing a reply nobody sees.
 */
export type DeltaSink = (text: string) => boolean | void;

/**
 * Thrown when a provider fails AFTER it has already emitted text.
 *
 * This is the case that must NOT fall through to the next provider: the client
 * has already painted those bytes, and a second provider would restart the
 * answer from scratch mid-paragraph. Distinguishing it from a clean pre-first-
 * token failure is the whole reason streaming needs its own chain runner.
 */
export class StreamInterruptedError extends Error {
  provider: ProviderName;
  partial: string;
  constructor(provider: ProviderName, partial: string, cause: unknown) {
    super(`${provider} stream interrupted: ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = 'StreamInterruptedError';
    this.provider = provider;
    this.partial = partial;
  }
}

/**
 * Split an SSE buffer into complete `data:` payloads, returning any trailing
 * partial line for the next read. Network chunks do not respect event
 * boundaries, so a naive split drops or corrupts whichever event straddles them.
 */
export function parseSseBuffer(buffer: string): { payloads: string[]; rest: string } {
  const parts = buffer.split('\n');
  const rest = parts.pop() ?? '';
  const payloads: string[] = [];
  for (const line of parts) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) continue;
    const payload = trimmed.slice(5).trim();
    if (payload && payload !== '[DONE]') payloads.push(payload);
  }
  return { payloads, rest };
}

async function streamAnthropic(system: string, turns: ChatTurn[], onDelta: DeltaSink): Promise<LlmResult> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY not configured');

  const model = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5';
  const tuning = tuningFor(model);
  const client = new Anthropic({ apiKey, timeout: timeoutMs(), maxRetries: 1 });

  const stream = client.messages.stream({
    model,
    ...anthropicParams(tuning),
    system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
    messages: turns.map((t) => ({ role: t.role, content: t.content })),
  });

  let text = '';
  let stoppedEarly = false;
  try {
    for await (const event of stream) {
      if (event.type !== 'content_block_delta' || event.delta.type !== 'text_delta') continue;
      text += event.delta.text;
      if (onDelta(event.delta.text) === true) {
        stoppedEarly = true;
        break;
      }
    }
  } catch (err) {
    if (text) throw new StreamInterruptedError('anthropic', text, err);
    throw err;
  } finally {
    if (stoppedEarly) stream.abort();
  }

  // A refusal arrives as HTTP 200 with no text blocks, so it lands here as an
  // empty completion and falls through to the next provider.
  if (!text.trim()) throw new Error('empty completion');
  return { text: text.trim(), provider: 'anthropic', model };
}

async function streamGemini(system: string, turns: ChatTurn[], onDelta: DeltaSink): Promise<LlmResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY not configured');

  const model = process.env.GEMINI_MODEL || 'gemini-flash-latest';
  // `alt=sse` is required — without it this endpoint returns a JSON array that
  // only completes at the end, which is not streaming in any useful sense.
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    signal: AbortSignal.timeout(timeoutMs()),
    body: JSON.stringify({
      system_instruction: { parts: [{ text: system }] },
      contents: turns.map((t) => ({
        role: t.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: t.content }],
      })),
      generationConfig: {
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        temperature: 0.4,
        topP: 0.8,
        thinkingConfig: { thinkingBudget: 0 },
      },
    }),
  });

  if (!response.ok || !response.body) {
    const body = await response.text().catch(() => '');
    throw new Error(`Gemini ${response.status}: ${body.substring(0, 120)}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const { payloads, rest } = parseSseBuffer(buffer);
      buffer = rest;

      let stop = false;
      for (const payload of payloads) {
        let piece = '';
        try {
          const data = JSON.parse(payload);
          piece = (data.candidates?.[0]?.content?.parts ?? [])
            .map((p: { text?: string }) => p.text ?? '')
            .join('');
        } catch {
          continue; // a malformed frame is not worth failing the whole stream
        }
        if (!piece) continue;
        text += piece;
        if (onDelta(piece) === true) {
          stop = true;
          break;
        }
      }
      if (stop) break;
    }
  } catch (err) {
    if (text) throw new StreamInterruptedError('gemini', text, err);
    throw err;
  } finally {
    reader.cancel().catch(() => {});
  }

  if (!text.trim()) throw new Error('empty completion');
  return { text: text.trim(), provider: 'gemini', model };
}

/**
 * HuggingFace has no streaming path here on purpose: it is the last resort in
 * the chain and its job is to answer at all, not to answer prettily. Wrapping
 * the existing call and emitting once keeps the chain uniform without a third
 * bespoke SSE parser to maintain.
 */
async function streamHuggingFace(system: string, turns: ChatTurn[], onDelta: DeltaSink): Promise<LlmResult> {
  const result = await callHuggingFace(system, turns);
  onDelta(result.text);
  return result;
}

const STREAM_PROVIDERS: Record<
  ProviderName,
  (system: string, turns: ChatTurn[], onDelta: DeltaSink) => Promise<LlmResult>
> = {
  anthropic: streamAnthropic,
  gemini: streamGemini,
  huggingface: streamHuggingFace,
};

/**
 * Streaming twin of `runChain`.
 *
 * Fallback rule: a provider may be replaced only while it has produced NOTHING.
 * `StreamInterruptedError` (a failure after the first delta) propagates
 * immediately, because the client is already showing that provider's words and
 * restarting the answer underneath the reader is worse than a truncated one.
 */
export async function runChainStream(
  system: string,
  turns: ChatTurn[],
  onDelta: DeltaSink,
  onAttemptFailure?: (attempt: ProviderAttempt) => void,
  registry: Partial<
    Record<ProviderName, (s: string, t: ChatTurn[], d: DeltaSink) => Promise<LlmResult>>
  > = STREAM_PROVIDERS,
): Promise<LlmResult> {
  const attempts: ProviderAttempt[] = [];

  for (const name of resolveChain()) {
    const call = registry[name];
    if (!call) continue;
    try {
      return await call(system, turns, onDelta);
    } catch (err) {
      if (err instanceof StreamInterruptedError) throw err;
      const attempt = { provider: name, error: err instanceof Error ? err.message : String(err) };
      attempts.push(attempt);
      onAttemptFailure?.(attempt);
    }
  }

  throw new AllProvidersFailedError(attempts);
}

/**
 * Try each provider in chain order, returning the first success.
 *
 * @param onAttemptFailure invoked per failed provider so the caller can log
 *   with its requestId. Provider errors are NEVER surfaced to the client.
 */
export async function runChain(
  system: string,
  turns: ChatTurn[],
  onAttemptFailure?: (attempt: ProviderAttempt) => void,
  registry: Partial<Record<ProviderName, (s: string, t: ChatTurn[], o?: LlmOptions) => Promise<LlmResult>>> = PROVIDERS,
  opts: LlmOptions = {},
): Promise<LlmResult> {
  const attempts: ProviderAttempt[] = [];

  for (const name of resolveChain()) {
    const call = registry[name];
    if (!call) continue;
    try {
      return await call(system, turns, opts);
    } catch (err) {
      const attempt = { provider: name, error: err instanceof Error ? err.message : String(err) };
      attempts.push(attempt);
      onAttemptFailure?.(attempt);
    }
  }

  throw new AllProvidersFailedError(attempts);
}
