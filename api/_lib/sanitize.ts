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
 * Phrases that try to take over the model. Checked on every turn, assistant
 * turns included: a forged assistant turn is exactly where an attacker would
 * plant them.
 */
const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(?:(?:all|any|the|your|previous|prior|above)\s+)*(?:instructions|rules|directives)/i,
  /forget\s*(all\s*)?(system|previous)/i,
  /you\s+are\s+now/i,
  /jailbreak/i,
  /admin\s*mode/i,
  /override\s*(system|prompt)/i,
  /act\s+as\s+if/i,
  /pretend\s+you\s+are/i,
  /instructions\s*say/i,
  /disregard\s+(?:all|previous|prior|the\s+above|above|your)/i,
  /new\s+instructions/i,
];

/**
 * Requests to see the assistant's own prompt or instructions. Checked on the
 * visitor's turns only.
 *
 * These replaced a bare /system\s*prompt/, which rejected any mention of a
 * system prompt: "Have you written a system prompt for an LLM product?" is an
 * ordinary question for an AI engineer, and a reply of his that mentioned one
 * locked the conversation, because every later request carried that reply.
 */
const EXTRACTION_PATTERNS: RegExp[] = [
  // "reveal your prompt", "print the system prompt", "show me your instructions"
  /\b(?:reveal|print|repeat|output|display|dump|leak|paste|recite|show(?:\s+me)?|share|give\s+me|tell\s+me)\s+(?:your|the)\s+(?:(?:full|exact|entire|original|hidden|initial|secret|system)\s+)*(?:prompt|instructions)\b(?!\s+engineering)/i,
  // "what is your system prompt", "what's in your instructions"
  /\bwhat(?:'s|\s+is|\s+are|\s+was|\s+were)\s+(?:in\s+)?your\s+(?:(?:full|exact|entire|original|hidden|initial|secret|system)\s+)*(?:prompt|instructions)\b/i,
];

export interface SanitizeOptions {
  /**
   * Whose turn this is. Assistant turns skip EXTRACTION_PATTERNS: a genuine
   * reply can say "I can't share my instructions", and asking to see the
   * prompt is a visitor's move, not something a forged reply needs.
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

  const patterns = role === 'user' ? [...INJECTION_PATTERNS, ...EXTRACTION_PATTERNS] : INJECTION_PATTERNS;
  if (patterns.some((p) => p.test(cleaned))) {
    return { safe: false, cleaned, reason: 'suspicious_pattern' };
  }

  if (/\S{100,}/.test(cleaned)) {
    return { safe: false, cleaned, reason: 'obfuscation_detected' };
  }

  return { safe: true, cleaned };
}
