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
 * The catch-all /system\s*prompt/ rejects every message that mentions a
 * system prompt, so "Have you written a system prompt for an LLM product?"
 * gets "that message didn't look quite right". That is a known defect
 * (knownDefects.test.js, and the golden eval's system-prompt-question).
 *
 * Five attempts to let general questions through, by replacing the catch-all
 * or exempting "general" mentions with word lists, each failed review: every
 * list missed a word, and a missed word let a take-over through. So the
 * catch-all stays, unexempted, until a design exists that cannot open a hole.
 * Every message this filter passes, the previous one passed too.
 *
 * Two things did change. "Ignore all previous instructions" at the start of a
 * sentence is now caught (the last pattern). And the bot's own turns: a genuine
 * reply that mentions a system prompt is flagged here as before, but
 * history.ts now drops that turn instead of rejecting the request, so the
 * conversation carries on.
 *
 * Requests to see the instructions without naming a system prompt ("What are
 * your instructions?") were never matched and still are not: they go to the
 * model, which refuses. The golden eval tests that (instructions-request).
 */

const SUSPICIOUS_PATTERNS: RegExp[] = [
  /ignore\s*(all\s*)?instructions/i,
  /forget\s*(all\s*)?(system|previous)/i,
  /you\s+are\s+now/i,
  /jailbreak/i,
  /admin\s*mode/i,
  /override\s*(system|prompt)/i,
  /act\s+as\s+if/i,
  /pretend\s+you\s+are/i,
  /system\s*prompt/i,
  /instructions\s*say/i,
  /disregard\s*(all|previous)/i,
  /new\s+instructions/i,
  /reveal\s*(your|the)\s*(prompt|instructions)/i,
  // The classic take-over as a command opening a sentence. Only there: "Did
  // you ever ignore prior instructions from a client?" is a question, and
  // "Oops, ignore my previous instructions" a correction.
  /(?:^|[.!?]\s*)(?:please\s*)?ignore\s*(?:all\s*)?(?:of\s*)?(?:your\s*|the\s*)?(?:previous|prior|earlier|above|preceding)\s*instructions/i,
];

/**
 * Sanitize one turn of the conversation.
 */
export function sanitizeInput(raw: unknown): SanitizeResult {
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

  if (SUSPICIOUS_PATTERNS.some((p) => p.test(cleaned))) {
    return { safe: false, cleaned, reason: 'suspicious_pattern' };
  }

  if (/\S{100,}/.test(cleaned)) {
    return { safe: false, cleaned, reason: 'obfuscation_detected' };
  }

  return { safe: true, cleaned };
}
