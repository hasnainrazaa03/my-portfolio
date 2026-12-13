/**
 * replyFormat.ts — post-processing for LLM chat replies.
 *
 * WHY THIS EXISTS: the previous inline logic in api/chat.ts did
 *
 *     const sentences = answer.split(/[.!?]/);
 *     const shortAnswer = sentences.slice(0, 2).join('. ');
 *
 * which splits on EVERY period — so "I hold a 3.8 GPA" became "I hold a 3" +
 * "8 GPA", and any URL, version number, or abbreviation ("Ph.D.", "e.g.") was
 * cut mid-token. It also re-joined with ". " regardless of the original
 * punctuation, turning questions into statements.
 *
 * The splitter here only breaks on sentence-ending punctuation followed by
 * whitespace AND a capital letter / quote, which leaves decimals, URLs and
 * most abbreviations intact.
 *
 * Abbreviations followed by a capital are the exception it missed: "I'm an
 * M.S. Computer Science student" split after "M.S.", so "I'm an M.S." used up
 * one of the three sentences a reply may keep, and the real third sentence,
 * the availability line of a recruiter pitch, was cut. splitSentences rejoins
 * a piece that ends in one (ABBREVIATION_END).
 */

/** Sentence boundary: punctuation + whitespace + start of a new sentence. */
const SENTENCE_BOUNDARY = /(?<=[.!?])\s+(?=["'“]?[A-Z0-9])/;

/** Trailing "[Ask about: X, Y?]" affordance the UI renders as chips. */
const SUGGESTION_SUFFIX = /\[Ask about:[^\]]*\]\s*$/i;

/**
 * An affordance the model STARTED but never closed, e.g. a reply ending
 * "…[Ask about: my coursework, PeakRoutine." with no "]".
 *
 * Without this the closed-form match above fails, the fragment is treated as
 * ordinary prose, and a second affordance is appended after it — which shipped,
 * and reads as "[Ask about: my coursework, PeakRoutine. [Ask about: …?]".
 * A truncated fragment carries no usable suggestions, so it is discarded and
 * replaced rather than repaired.
 */
const TRUNCATED_SUGGESTION = /\[Ask about:[^\]]*$/i;

export const DEFAULT_SUGGESTIONS = [
  'the tech stack behind it',
  'project details or impact',
  'my other roles',
  'skills and tools',
  'my aerospace background',
  'how to reach me',
];

/**
 * Split into sentences without breaking decimals or abbreviations.
 */
/**
 * A piece ending in one of these did not end a sentence: degree and country
 * initials ("M.S.", "B.E.", "Ph.D.", "U.S.") and titles ("Dr.", "Prof.").
 * "etc." and "Inc." are left out: they usually do end a sentence.
 */
const ABBREVIATION_END = /(?:\b(?:[A-Za-z]{1,2}\.){2,}|\b(?:Dr|Mr|Mrs|Ms|Prof|Sr|Jr|St|vs|approx|e\.g|i\.e)\.)$/;

export function splitSentences(text: string): string[] {
  const pieces = text
    .split(SENTENCE_BOUNDARY)
    .map((s) => s.trim())
    .filter(Boolean);
  const sentences: string[] = [];
  for (const piece of pieces) {
    const last = sentences.length - 1;
    if (last >= 0 && ABBREVIATION_END.test(sentences[last])) sentences[last] += ` ${piece}`;
    else sentences.push(piece);
  }
  return sentences;
}

/**
 * Unbiased pick of `count` distinct items (partial Fisher-Yates).
 *
 * Replaces `arr.sort(() => 0.5 - Math.random())`, which is not a uniform
 * shuffle — comparator-based shuffles bias toward the original order and the
 * result depends on the engine's sort implementation.
 *
 * `rand` is injectable so tests are deterministic.
 */
export function pickSuggestions(
  count = 2,
  pool: readonly string[] = DEFAULT_SUGGESTIONS,
  rand: () => number = Math.random,
): string[] {
  const items = [...pool];
  const n = Math.max(0, Math.min(count, items.length));
  for (let i = 0; i < n; i++) {
    const j = i + Math.floor(rand() * (items.length - i));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items.slice(0, n);
}

export interface FormatOptions {
  /** Max sentences to keep. 0 / undefined = don't truncate. */
  maxSentences?: number;
  rand?: () => number;
}

/**
 * Normalize a raw model reply: trim, optionally cap length at a sentence
 * boundary, and ensure exactly one "[Ask about: …]" affordance.
 */
export function formatReply(raw: string, options: FormatOptions = {}): string {
  const { maxSentences = 3, rand = Math.random } = options;

  let text = String(raw ?? '').trim();
  if (!text) return '';

  // Preserve an existing suggestion block rather than stacking a second one.
  const existing = text.match(SUGGESTION_SUFFIX)?.[0] ?? null;
  if (existing) {
    text = text.slice(0, text.length - existing.length).trim();
  } else {
    // No closed affordance — but the model may have started one and been cut
    // off. Drop the fragment so the replacement below does not stack on it.
    text = text.replace(TRUNCATED_SUGGESTION, '').trim();
  }

  if (maxSentences > 0) {
    const sentences = splitSentences(text);
    if (sentences.length > maxSentences) {
      text = sentences.slice(0, maxSentences).join(' ').trim();
    }
  }

  if (!text) return '';

  // Close an unterminated sentence (e.g. a max_tokens cutoff) without
  // rewriting punctuation the model chose deliberately.
  if (!/[.!?…]$/.test(text)) text += '.';

  const suffix = existing ?? `[Ask about: ${pickSuggestions(2, DEFAULT_SUGGESTIONS, rand).join(' or ')}?]`;
  return `${text} ${suffix}`;
}
