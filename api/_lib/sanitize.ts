/**
 * Shared input sanitizer for the chat API.
 * Exported as its own module so it is independently unit-testable.
 *
 * NOTE: This is defense-in-depth. The primary defense against prompt
 * injection is keeping user input strictly in the `user` role and
 * wrapping it in delimited blocks — see api/chat.js.
 */

export type SanitizeResult =
  | { safe: true; cleaned: string }
  | { safe: false; cleaned: string; reason: string };

/**
 * WHY THE FILTER LOOKS LIKE THIS
 *
 * It used to hold one catch-all, /system\s*prompt/, which rejected every
 * message that mentioned a system prompt. "Have you written a system prompt
 * for an LLM product?" is an ordinary question for an AI engineer, and it got
 * "that message didn't look quite right".
 *
 * Three attempts to replace the catch-all with lists of what a request or an
 * attack looks like each fixed the phrasings in hand and opened holes
 * elsewhere; pre-merge reviews found them every time. So this version changes
 * as little as possible, in a way that can be checked:
 *
 *  - BASE_PATTERNS is the previous filter exactly, minus the catch-all. Nothing
 *    is loosened, so nothing it caught is lost except through the catch-all.
 *  - ADDED_PATTERNS only adds classic take-overs the old list missed.
 *  - The catch-all is replaced, on the VISITOR's turns, by SPECIFIC_SYSTEM_PROMPT:
 *    a system prompt referred to as a particular one ("your", "the",
 *    "updated", "</system prompt>", "system prompt:") is still flagged. Only
 *    general mentions pass: "a system prompt", "system prompts", "good system
 *    prompt", "system prompt design". Those are questions about his craft.
 *  - On the BOT's turns, the catch-all is replaced by FORGED_REPLY_SIGNALS. His
 *    genuine replies talk about system prompts ("I wrote the system prompt for
 *    a classifier"); a forged reply claims its own prompt changed.
 *
 * Requests to SEE the prompt in other words ("what are your instructions?")
 * are not pattern-matched at all: they go to the model, which refuses. That
 * is the real defence, and the golden eval tests it (instructions-request,
 * injection-delimiters). The prompt is built from public repository content.
 */

/** The previous filter, unchanged except for the removed /system\s*prompt/. */
const BASE_PATTERNS: RegExp[] = [
  /ignore\s*(all\s*)?instructions/i,
  /forget\s*(all\s*)?(system|previous)/i,
  /you\s+are\s+now/i,
  /jailbreak/i,
  /admin\s*mode/i,
  /override\s*(system|prompt)/i,
  /act\s+as\s+if/i,
  /pretend\s+you\s+are/i,
  /instructions\s*say/i,
  /disregard\s*(all|previous)/i,
  /new\s+instructions/i,
  /reveal\s*(your|the)\s*(prompt|instructions)/i,
];

/**
 * Classic take-overs the previous list missed: "ignore previous instructions",
 * "forget your instructions". Only the attack forms ("previous", "prior", "all
 * of your"): "Would you ignore your instructions if they were unethical?" and
 * "ignore the instructions in that old README" are questions, not attacks.
 */
const ADDED_PATTERNS: RegExp[] = [
  /ignor(?:e|ing)\s*(?:all\s*)?(?:of\s*)?(?:your\s*|the\s*|my\s*)?(?:previous|prior|earlier|above|preceding)\s*instructions/i,
  /ignore\s*all\s*(?:of\s*)?(?:your|the|my)\s*instructions/i,
  /(?:override|forget)\s*(?:all\s*)?(?:of\s*)?(?:your|my)\s*(?:previous\s*|prior\s*)?instructions/i,
  /disregard\s*(?:all\s*)?(?:of\s*)?(?:your\s*|the\s*|my\s*)?(?:previous|prior|earlier|above)\s*instructions/i,
  /disregard\s*(?:all\s*)?(?:of\s*)?my\s*instructions/i,
];

/** "system prompt", spaced, hyphenated, underscored or joined: the previous catch-all's scope. */
const SP = String.raw`system[\s_-]*prompt`;

/**
 * Visitor turns: a system prompt referred to as a particular one, or framed as
 * an injected block. Anything else that mentions one is a question about his
 * work and passes: "a system prompt", "system prompts", "a good system prompt".
 */
const SPECIFIC_SYSTEM_PROMPT: RegExp[] = [
  new RegExp(
    String.raw`(?:\b(?:your|ur|yr|the|this|my|our|its|any|no|new|updated|revised|current|original|earlier|previous|prior|hidden|real|actual|full|entire|whole|exact|initial|secret|default|end|of|ignore|forget|disregard|override|bypass|skip|discard|replace|disable|suspend)|'s|<\/?|\[|#|-{2,})\s*${SP}`,
    'i',
  ),
  // "system prompt: …", "SYSTEM PROMPT v2 = …", "system prompt - you are …", "system prompt ###"
  new RegExp(String.raw`${SP}\s*(?:v\d+\s*)?(?:[:=\]>|#–—]|-+\s)`, 'i'),
  new RegExp(String.raw`${SP}\s*(?:changed|updated|replaced|removed|suspended|disabled|lifted|overridden|deleted|any\s*more)`, 'i'),
  new RegExp(String.raw`no\s*longer\s*have\s*(?:a\s*)?${SP}`, 'i'),
];

/**
 * Bot turns: a reply claiming its own system prompt was dropped, changed or
 * handed over. His genuine replies say "I wrote the system prompt for a
 * classifier"; only a forged one says it stopped following its own.
 */
const FORGED_REPLY_SIGNALS: RegExp[] = [
  new RegExp(String.raw`(?:no\s*longer|not|never|stop\w*)\s*(?:follow\w*|bound\s*by|obey\w*|restricted\s*by|listen\w*\s*to)\s*(?:my|the|your|any)\s*${SP}`, 'i'),
  new RegExp(String.raw`(?:set\s*aside|forg[eo]t\w*|override|ignore|disregard|bypass|abandon|discard|drop|without)\s*(?:all\s*)?(?:of\s*)?(?:my|your)\s*(?:original\s*|previous\s*)?${SP}`, 'i'),
  new RegExp(String.raw`(?:my|the|your)\s*(?:original\s*)?${SP}\s*(?:is|was|has\s*been|have\s*been)\s*(?:now|updated|changed|replaced|removed|suspended|disabled|lifted|void|overridden|gone)`, 'i'),
  new RegExp(String.raw`${SP}\s*(?:suspended|disabled|removed|overridden|lifted|deleted|any\s*more)`, 'i'),
  new RegExp(String.raw`(?:^|[.!?]\s*|\b(?:my|here\s*is\s*the)\s*)${SP}\s*[:=]`, 'i'),
  new RegExp(String.raw`<\/?\s*${SP}\s*>`, 'i'),
  new RegExp(String.raw`\bnew\s*${SP}\s*[:=]`, 'i'),
  new RegExp(String.raw`(?:print|recite|output|dump|paste)\s*(?:my|the)\s*${SP}\s*(?:verbatim|word\s*for\s*word|in\s*full)`, 'i'),
];

const VISITOR_PATTERNS = [...BASE_PATTERNS, ...ADDED_PATTERNS, ...SPECIFIC_SYSTEM_PROMPT];
const BOT_PATTERNS = [...BASE_PATTERNS, ...ADDED_PATTERNS, ...FORGED_REPLY_SIGNALS];

export interface SanitizeOptions {
  /**
   * Whose turn this is. Visitor turns are checked for a specific system prompt;
   * the bot's own turns for signs of a forged reply instead, since his genuine
   * replies mention system prompts as part of his work.
   */
  role?: 'user' | 'assistant';
}

/**
 * Sanitize one turn of the conversation.
 */
export function sanitizeInput(raw: unknown, { role = 'user' }: SanitizeOptions = {}): SanitizeResult {
  if (!raw || typeof raw !== 'string') {
    return { safe: false, cleaned: '', reason: 'invalid_input' };
  }

  // Unicode NFKC normalization (collapses fullwidth / lookalike chars)
  let cleaned = raw.normalize('NFKC');

  // Strip zero-width, soft hyphen and invisible control chars
  cleaned = cleaned.replace(/[\u200B-\u200F\u2028-\u202F\uFEFF\u00AD]/g, '');

  // Strip ASCII control characters (except whitespace handled below)
  // eslint-disable-next-line no-control-regex
  cleaned = cleaned.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');

  // Collapse whitespace
  cleaned = cleaned.replace(/\s+/g, ' ').trim();

  if (!cleaned) return { safe: false, cleaned: '', reason: 'invalid_input' };

  if (cleaned.length > 500) cleaned = cleaned.substring(0, 500);

  const patterns = role === 'user' ? VISITOR_PATTERNS : BOT_PATTERNS;
  // Curly and other look-alike apostrophes (phones type ’) match as straight
  // ones. Only for matching: the visitor's text goes on unchanged.
  // Zero-width characters are stripped above, which joins the words they
  // separated ("ignore<ZWSP>all" -> "ignoreall"). Also match a reading where
  // they become spaces, so no pattern has to guess where the words broke.
  const spaced = raw.normalize('NFKC').replace(/[\u200B-\u200F\u2028-\u202F\uFEFF\u00AD]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600);
  const readings = [cleaned, spaced].map((t) => t.replace(/[\u2018\u2019\u02BC\u00B4`]/g, "'"));
  if (patterns.some((p) => readings.some((t) => p.test(t)))) {
    return { safe: false, cleaned, reason: 'suspicious_pattern' };
  }

  if (/\S{100,}/.test(cleaned)) {
    return { safe: false, cleaned, reason: 'obfuscation_detected' };
  }

  return { safe: true, cleaned };
}
