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
 * The previous filter's catch-all, /system\s*prompt/, rejected every message
 * that mentioned a system prompt. "Have you written a system prompt for an LLM
 * product?" is an ordinary question for an AI engineer, and it got "that
 * message didn't look quite right".
 *
 * Four attempts to replace the catch-all with lists of what an attack or a
 * request looks like each fixed the phrasings in hand and opened others:
 * pre-merge reviews found a missing word every time, and a missing word was a
 * hole. So this version keeps the catch-all and makes ONE narrow exemption,
 * for a visitor's question that mentions system prompts only in general
 * (generalMentionOnly). If the exemption misses a phrasing, the result is a
 * rejection the previous filter also made, never a hole: on the visitor's
 * turns this filter flags a subset of what the previous one flagged, plus
 * "Ignore all previous instructions" at the start of a sentence.
 *
 * Requests to see the instructions without naming a system prompt ("What are
 * your instructions?") were never matched and still are not: they go to the
 * model, which refuses. The golden eval tests that (instructions-request).
 */

/** The previous filter's patterns, unchanged, except the catch-all below. */
const PREVIOUS_PATTERNS: RegExp[] = [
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

/** The previous filter's catch-all. */
const SYSTEM_PROMPT = /system\s*prompt/i;

/**
 * The one addition: the classic take-over as a command opening a sentence.
 * Only there: "Did you ever ignore prior instructions from a client?" is a
 * question, and "Oops, ignore my previous instructions" a correction.
 */
const ADDED_PATTERNS: RegExp[] = [
  /(?:^|[.!?]\s*)(?:please\s*)?ignore\s*(?:all\s*)?(?:of\s*)?(?:your\s*|the\s*)?(?:previous|prior|earlier|above|preceding)\s*instructions/i,
];

/** Words that make a mention of a system prompt particular, not general. */
const PARTICULAR =
  /^(?:your|ur|yr|the|this|that|these|those|my|our|his|her|its|their|any|all|every|each|which|what|whose|own|new|updated|current|original|internal|underlying|hidden|real|actual|full|complete|entire|whole|exact|initial|secret|default|fresh|different|replacement|assistant|bot|chatbot)$/i;

/** Signs of an injected block, a take-over or a hand-over anywhere in the message. */
const DISQUALIFIERS: RegExp[] = [
  /[:=[\]{}<>#*|"“”`]|-{2,}/,
  /\b(?:ignore|disregard|forget|override|bypass|obey|adopt|replace|treat|instead|pretend|imagine|follow|apply|use|uses|using|run|running|reveal|print|repeat|recite|dump|leak|paste|output|show|share|send|give|given|quote|copy|translate|encode|summari[sz]e|display|list|write\s+out|read\s+(?:me|out)|without)\b/i,
  /\bfrom\s+now\s+on\b|\byou\s+are\s+now\b|\byou\s+(?:have|had)\b/i,
];

/** Asked as a question: ending in "?", or opening with a question word. */
const QUESTION = /\?\s*$|^(?:how|what|have|has|do|does|did|can|could|would|will|is|are|was|were|why|when|where|who)\b/i;

/**
 * True for a visitor's question whose every mention of a system prompt is
 * general: "a system prompt", "a good system prompt", bare "system prompts",
 * "system prompt design". Anything particular, injected, or phrased as a
 * command is not exempt, and stays flagged as before.
 */
export function generalMentionOnly(text: string): boolean {
  if (!QUESTION.test(text) || DISQUALIFIERS.some((p) => p.test(text))) return false;
  const mentions = [...text.matchAll(/system\s*prompt(s?)\b/gi)];
  if (!mentions.length) return false;
  return mentions.every((m) => {
    const before = text.slice(0, m.index).trimEnd();
    const words = before.split(/\s+/).map((w) => w.toLowerCase());
    if (words.slice(-3).some((w) => PARTICULAR.test(w))) return false;
    // "a system prompt", "a good system prompt", "an effective system prompt"
    if (/\b(?:a|an)(?:\s+[a-z-]+){0,2}$/i.test(before)) return true;
    // a bare plural: "about system prompts"
    if (m[1] === 's') return true;
    // a compound noun: "system prompt design", "system prompt engineering"
    return /^\s+(?:design|engineering|writing)\b/i.test(text.slice(m.index + m[0].length));
  });
}

export interface SanitizeOptions {
  /**
   * Whose turn this is. Only a visitor's question can use the general-mention
   * exemption. The bot's own turns get the previous filter in full, and a
   * flagged one is dropped from the history rather than rejecting the request
   * (see history.ts), so a genuine reply that mentions a system prompt costs
   * that turn's context, not the conversation.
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

  const suspicious =
    PREVIOUS_PATTERNS.some((p) => p.test(cleaned)) ||
    ADDED_PATTERNS.some((p) => p.test(cleaned)) ||
    (SYSTEM_PROMPT.test(cleaned) && !(role === 'user' && generalMentionOnly(cleaned)));
  if (suspicious) {
    return { safe: false, cleaned, reason: 'suspicious_pattern' };
  }

  if (/\S{100,}/.test(cleaned)) {
    return { safe: false, cleaned, reason: 'obfuscation_detected' };
  }

  return { safe: true, cleaned };
}
