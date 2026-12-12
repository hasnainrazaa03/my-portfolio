/**
 * wordMatch.ts — keyword matching on whole words, for the chat's canned
 * fallback (src/services/chatService.ts) and its source links
 * (api/_lib/sourceLinks.ts).
 *
 * Both used to match keywords as substrings, so "internships" read as the
 * greeting "hi", "availability" and "email" as "ai", "research" as "reach",
 * and "international" linked the Experience section through "intern".
 *
 * A term matches as a whole word, with a plural `s` or `es` allowed, and not as
 * the start of a contraction: "won" does not match "won't". A trailing `*`
 * makes it a stem, so `technolog*` matches technology and technologies.
 * Phrases work the same way: "machine learning".
 */
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function termPattern(term: string): RegExp {
  const t = term.toLowerCase();
  const stem = t.endsWith('*');
  const body = stem ? t.slice(0, -1) : t;
  const lead = /^\w/.test(body) ? '\\b' : '';
  const tail = stem || !/\w$/.test(body) ? '' : "(?:s|es)?\\b(?!['’]t)";
  return new RegExp(`${lead}${escapeRe(body)}${tail}`, 'i');
}

/** True if `text` contains any of `terms`, matched as above. */
export function mentions(text: string, terms: readonly string[]): boolean {
  return terms.some((t) => termPattern(t).test(text));
}
