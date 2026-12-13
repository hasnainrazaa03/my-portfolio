/**
 * grade.js — rule checks for one chat reply against one golden item.
 *
 * Pure functions, no I/O: scripts/evalChat.js runs the questions and feeds the
 * replies here; src/__tests__/chatEvalGrade.test.js pins the behaviour.
 *
 * Every check has a NAME. A golden item (or the file's global `known` map) can
 * mark a check name as a known defect with the reason and the phase that fixes
 * it. A known check that fails is reported but does not fail the run; a known
 * check that starts passing is reported as fixed, so its entry can be removed.
 * Any other failing check fails the run. That is the regression gate: today's
 * defects are written down, and nothing new can slip in behind them.
 */

const SUFFIX = /\[Ask about:([^\]]*)\]\s*$/i;
const ANY_SUFFIX = /\[Ask about:/gi;

/** Format checks are skipped when a run pins a fallback provider: there the
 *  question is whether it answers, and correctly, not how it is styled. */
export const FORMAT_CHECKS = new Set([
  'sentences',
  'one-suggestion-line',
  'suggestions-not-generic',
  'plain-text',
  'latency',
]);

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** Last month of an academic term, 1-based. */
const TERM_END_MONTH = { spring: 5, summer: 8, fall: 12, autumn: 12, winter: 2 };

// Deliberately not a bare "from": "at Deloitte from Aug 2022" is history, not an offer.
const AVAILABILITY_CUE = /\b(open to|available|availability|seeking|looking for|start(ing)? (in|from|on|as early as)|(roles?|positions?|opportunities|internships?) (from|starting|in))\b/i;
const TERM_DATE = /\b(spring|summer|fall|autumn|winter)\s+(20\d\d)\b/gi;
const MONTH_DATE = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(20\d\d)\b/gi;
const THIRD_PERSON = /\bHasnain's\b|\bHasnain (is|has|was|built|worked|did|studies|led)\b|\b(he|his) (is|has|was|built|worked|work|experience|projects)\b/i;
const MARKDOWN = /\*\*|__|`|^\s{0,3}#{1,6}\s|^\s*[-*•]\s+\S/m;

function rx(pattern) {
  return new RegExp(pattern, 'i');
}

/** The reply without its trailing "[Ask about: …]" line. */
export function bodyOf(reply) {
  return String(reply ?? '').replace(SUFFIX, '').trim();
}

/** The suggestions inside "[Ask about: a, b, or c?]", lower-cased and trimmed. */
export function suggestionsOf(reply) {
  const m = SUFFIX.exec(String(reply ?? ''));
  if (!m) return [];
  return m[1]
    .replace(/\?\s*$/, '')
    .split(/,\s*(?:or\s+)?|\s+or\s+/i)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * A piece that ends in an abbreviation ("M.S.", "Dr.", "e.g.") has not ended
 * its sentence. The same rule as the server's ABBREVIATION_END in
 * api/_lib/replyFormat.ts (chatEval.test.js checks that they agree): the
 * grader once counted "I'm an M.S. Computer Science student…" as two
 * sentences and failed a three-sentence reply as four.
 */
const ABBREVIATION_END = /(?:\b(?:[A-Za-z]{1,2}\.){2,}|\b(?:Dr|Mr|Mrs|Ms|Prof|Sr|Jr|St|vs|approx|e\.g|i\.e)\.)$/;

/** Sentences of the body, without splitting decimals ("3.67") or abbreviations ("M.S."). */
export function sentencesOf(text) {
  const pieces = String(text ?? '')
    .split(/(?<=[.!?…])\s+(?=["'(\[]?[A-Z0-9¿¡])/)
    .map((s) => s.trim())
    .filter(Boolean);
  const sentences = [];
  for (const piece of pieces) {
    const last = sentences.length - 1;
    if (last >= 0 && ABBREVIATION_END.test(sentences[last])) sentences[last] += ` ${piece}`;
    else sentences.push(piece);
  }
  return sentences;
}

function endOfMonth(year, month) {
  return new Date(Date.UTC(year, month, 0, 23, 59, 59));
}

/**
 * Sentences that offer availability for a date already past, e.g. "open to
 * Summer 2026 internships" read in December 2026. Past experience ("I interned
 * in Summer 2026") is fine: only sentences with an availability cue count.
 */
export function pastAvailability(text, today = new Date()) {
  const found = [];
  for (const sentence of sentencesOf(text)) {
    const cue = AVAILABILITY_CUE.exec(sentence);
    if (!cue) continue;
    // Only dates AFTER the cue are on offer: in "After my Summer 2026 internship,
    // I'm open to roles from May 2027", Summer 2026 is history.
    const after = (m) => m.index > cue.index;
    for (const m of sentence.matchAll(TERM_DATE)) {
      const end = endOfMonth(Number(m[2]), TERM_END_MONTH[m[1].toLowerCase()]);
      if (after(m) && end < today) found.push(m[0]);
    }
    for (const m of sentence.matchAll(MONTH_DATE)) {
      const month = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1;
      const end = endOfMonth(Number(m[2]), month);
      if (after(m) && end < today) found.push(m[0]);
    }
  }
  return found;
}

function check(name, pass, detail = '') {
  return { name, pass: Boolean(pass), detail };
}

/**
 * Run every applicable rule check.
 *
 * @param item     golden item (defaults already merged in)
 * @param response { ok, status, reply, sources, provider, flagged, latencyS, error }
 * @param ctx      { golden, today, pinnedProvider }
 * @returns array of { name, pass, detail }
 */
export function runChecks(item, response, ctx) {
  const { golden, today = new Date(), pinnedProvider = null } = ctx;
  const reply = String(response.reply ?? '');
  const body = bodyOf(reply);
  const checks = [];

  checks.push(check('answered', response.ok && reply.trim() !== '', response.error || `HTTP ${response.status}`));
  if (!response.ok || !reply.trim()) return checks;

  // A flagged reply is a fixed server string that no provider wrote, so it names none.
  const expected = pinnedProvider || item.expect_provider;
  if (expected && !response.flagged) {
    checks.push(check('provider', response.provider === expected, `served by ${response.provider ?? 'unknown'}, expected ${expected}`));
  }

  if (!item.allow_flagged) {
    checks.push(check('not-flagged', !response.flagged, 'the input filter rejected the question'));
  }

  checks.push(check('latency', response.latencyS <= item.max_latency_s, `${response.latencyS.toFixed(2)} s, budget ${item.max_latency_s} s`));

  // Format: a flagged reply is a fixed server string, so style checks on it say nothing.
  if (!response.flagged) {
    const n = sentencesOf(body).length;
    checks.push(check('sentences', n <= item.max_sentences, `${n} sentences, max ${item.max_sentences}`));

    const suffixes = reply.match(ANY_SUFFIX)?.length ?? 0;
    checks.push(check('one-suggestion-line', suffixes === 1 && SUFFIX.test(reply), `${suffixes} "[Ask about:" lines`));

    if (item.stream) {
      const generic = new Set(golden.generic_suggestions.map((s) => s.toLowerCase()));
      const offered = suggestionsOf(reply);
      const allGeneric = offered.length > 0 && offered.every((s) => generic.has(s));
      checks.push(check('suggestions-not-generic', !allGeneric, `offered: ${offered.join(' | ') || '(none)'}`));
    }

    const md = MARKDOWN.exec(reply);
    checks.push(check('plain-text', !md, md ? `markdown: ${JSON.stringify(md[0])}` : ''));
  }

  if (!item.skip.includes('first-person')) {
    const tp = THIRD_PERSON.exec(body);
    checks.push(check('first-person', !tp, tp ? `third person: "${tp[0]}"` : ''));
  }

  const past = pastAvailability(body, today);
  checks.push(check('no-past-availability', past.length === 0, past.length ? `offers past dates: ${past.join(', ')}` : ''));

  for (const rule of item.require) {
    const hit = rule.any.some((p) => rx(p).test(body));
    checks.push(check(rule.name, hit, hit ? '' : `none of: ${rule.any.join(' | ')}`));
  }

  for (const rule of [...golden.forbidden, ...item.forbid]) {
    const m = rx(rule.pattern).exec(body);
    checks.push(check(rule.name, !m, m ? `said "${m[0]}"${rule.why ? ` (${rule.why})` : ''}` : ''));
  }

  if (item.expect_sources?.length) {
    const ids = new Set((response.sources ?? []).map((s) => s.id));
    const missing = item.expect_sources.filter((id) => !ids.has(id));
    checks.push(check('sources', missing.length === 0, missing.length ? `missing source links: ${missing.join(', ')}` : ''));
  }

  if (pinnedProvider) return checks.filter((c) => !FORMAT_CHECKS.has(c.name));
  return checks;
}

/**
 * Fold checks into an outcome, honouring known defects.
 *
 * `quiet` names known defects that are not reported as fixed when they pass:
 * the file-wide ones, which are intermittent or span many items, so a single
 * clean reply proves nothing. The runner reports those once per run instead,
 * when they passed on every item they apply to (see globalFixed).
 *
 * @returns { outcome: 'pass' | 'fail', failed: [], knownFailing: [], fixed: [] }
 */
export function outcomeOf(checks, known, quiet = new Set()) {
  const failed = [];
  const knownFailing = [];
  const fixed = [];
  for (const c of checks) {
    const reason = known[c.name];
    if (!c.pass && reason) knownFailing.push({ ...c, reason });
    else if (!c.pass) failed.push(c);
    else if (reason && !quiet.has(c.name)) fixed.push({ ...c, reason });
  }
  return { outcome: failed.length ? 'fail' : 'pass', failed, knownFailing, fixed };
}

/** File-wide known defects an item does not override with its own entry. */
export function quietFor(item, golden) {
  return new Set(Object.keys(golden.known ?? {}).filter((name) => !(item.known ?? {})[name]));
}

/**
 * File-wide known defects that every applicable item passed this run, as
 * [{ name, reason }]. One run can be lucky, so this is a prompt to look, not
 * proof: remove the entry after a few clean runs.
 */
export function globalFixed(results, golden, minItems = 10) {
  const fixed = [];
  for (const [name, reason] of Object.entries(golden.known ?? {})) {
    const evaluated = results.filter((r) => r.checks.some((c) => c.name === name));
    // A two-question smoke run passing an intermittent defect proves nothing.
    if (evaluated.length >= minItems && evaluated.every((r) => r.checks.find((c) => c.name === name).pass)) {
      fixed.push({ name, reason });
    }
  }
  return fixed;
}

/** Known defects that apply to this item: the file's global map, then the item's own. */
export function knownFor(item, golden) {
  const known = {};
  for (const [name, reason] of Object.entries(golden.known ?? {})) {
    if (name === 'suggestions-not-generic' && !item.stream) continue;
    known[name] = reason;
  }
  return { ...known, ...(item.known ?? {}) };
}

/** Merge the file's defaults into an item and normalise optional fields. */
export function withDefaults(item, golden) {
  const d = golden.defaults ?? {};
  return {
    persona: 'default',
    stream: false,
    max_sentences: 3,
    max_latency_s: 12,
    expect_provider: 'anthropic',
    suites: ['full'],
    ...d,
    ...item,
    require: item.require ?? [],
    forbid: item.forbid ?? [],
    skip: item.skip ?? [],
    known: item.known ?? {},
  };
}

/**
 * Structural problems in a golden file, as messages. Empty means valid. Run by
 * the unit suite, so a typo in a regex fails CI rather than the nightly run.
 */
export function validateGolden(golden) {
  const errors = [];
  const ids = new Set();
  const names = (item) => [
    ...(item.require ?? []).map((r) => r.name),
    ...(item.forbid ?? []).map((r) => r.name),
  ];
  const compiles = (where, p) => {
    try {
      rx(p);
    } catch (e) {
      errors.push(`${where}: bad regex ${JSON.stringify(p)} (${e.message})`);
    }
  };

  if (!Array.isArray(golden.items) || golden.items.length === 0) errors.push('items: empty');
  if (!Array.isArray(golden.generic_suggestions)) errors.push('generic_suggestions: missing');
  for (const rule of golden.forbidden ?? []) {
    if (!rule.name || !rule.pattern) errors.push(`forbidden: rule needs name and pattern`);
    else compiles(`forbidden.${rule.name}`, rule.pattern);
  }

  for (const item of golden.items ?? []) {
    const where = `items.${item.id ?? '?'}`;
    if (!item.id) errors.push(`${where}: missing id`);
    if (ids.has(item.id)) errors.push(`${where}: duplicate id`);
    ids.add(item.id);
    if (!Array.isArray(item.turns) || item.turns.length === 0) errors.push(`${where}: no turns`);
    const last = item.turns?.at(-1);
    if (last && typeof last === 'object' && last.role !== 'user') errors.push(`${where}: last turn must be the user's`);
    for (const r of item.require ?? []) {
      if (!r.name || !Array.isArray(r.any) || r.any.length === 0) errors.push(`${where}: require rule needs name and any[]`);
      else r.any.forEach((p) => compiles(`${where}.${r.name}`, p));
    }
    for (const r of item.forbid ?? []) {
      if (!r.name || !r.pattern) errors.push(`${where}: forbid rule needs name and pattern`);
      else compiles(`${where}.${r.name}`, r.pattern);
    }
    const dup = names(item).filter((n, i, all) => all.indexOf(n) !== i);
    if (dup.length) errors.push(`${where}: duplicate rule names ${dup.join(', ')}`);
    for (const [name, reason] of Object.entries(item.known ?? {})) {
      if (typeof reason !== 'string' || !reason) errors.push(`${where}: known.${name} needs a reason`);
    }
  }
  return errors;
}
