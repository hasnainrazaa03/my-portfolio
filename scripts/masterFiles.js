/**
 * masterFiles.js — which private master documents may feed the chat.
 *
 * Some masters open with "REFERENCE ONLY — NOT FOR RESUME …". They are the
 * owner's working notes on side projects: open security findings in live apps,
 * unfilled placeholders such as "[AUTHORSHIP LINE]", and facts about this repo
 * that go stale. Copied into the committed corpus they would be published in
 * the public repo, in every chat prompt and in the Q&A search. So both
 * builders read only the masters without that header (the experience masters);
 * a project from a reference-only master reaches the chat through its site
 * entry in constants.ts instead.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The header marks a master as reference only; it sits at the top. */
export function isReferenceOnly(text) {
  return /REFERENCE ONLY/i.test(String(text ?? '').split('\n').slice(0, 40).join('\n'));
}

/** The master files in `dir` that may feed the chat, sorted, with their text. */
export function publishableMasters(dir) {
  return readdirSync(dir)
    .filter((f) => /_MASTER\.md$/.test(f))
    .sort()
    .map((file) => ({ file, text: readFileSync(join(dir, file), 'utf8') }))
    .filter(({ text }) => !isReferenceOnly(text));
}
