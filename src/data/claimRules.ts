/**
 * Claim-integrity rules.
 *
 * Every figure on this site traces back to a claim-and-evidence registry kept
 * outside this repo (the per-experience master documents). Those registries
 * record, for each number, the evidence behind it, the wording that is
 * defensible, and the wording that overstates it.
 *
 * This file encodes only the LAST part — phrasings the site must not use, and
 * what to say instead. It exists because the site had drifted: it claimed a
 * "10x throughput increase" for the Deloitte platform, which the registry
 * classifies as a capacity ratio (2,000 -> 20,000 cumulative transactions), not
 * a measured throughput rate. The canonical resumes had already dropped it; the
 * website and the downloadable PDF had not.
 *
 * A number that cannot survive "how did you measure that?" is worth less than
 * the weaker number that can. `claimIntegrity.test.js` enforces these.
 */

export interface ClaimRule {
  /** Case-insensitive pattern that must not appear in published content. */
  pattern: RegExp;
  /** Why the phrasing overstates the evidence. */
  reason: string;
  /** The defensible alternative. */
  instead: string;
}

export const PROHIBITED_CLAIMS: readonly ClaimRule[] = [
  {
    pattern: /10\s*[x×]\s*(throughput|increase|faster)/i,
    reason: 'a ratio of cumulative totals (2,000 -> 20,000), not a measured throughput rate',
    instead: 'state the scale — "20,000+ customer transactions over the engagement"',
  },
  {
    pattern: /\b(sole engineer|single-handedly)\b/i,
    reason: 'the platform had four core engineers',
    instead: '"led a 4-engineer team and was hands-on across the pipeline"',
  },
  {
    pattern: /\blift[-\s]to[-\s]drag\b/i,
    reason: 'the cavity L/D of 5 is length-to-depth, a geometry ratio — not an aerodynamic efficiency',
    instead: '"cavity length-to-depth ratio of 5 — open-cavity regime"',
  },
  {
    pattern: /99\.7%\s*confidence/i,
    reason: 'p = 0.003 is not a confidence level, and the inversion is a statistics error',
    instead: '"p = 0.003" stated with the test that produced it',
  },
  {
    pattern: /\bexperimental sensor data\b/i,
    reason: 'implies experimental validation that was not performed',
    instead: 'describe the simulation setup without implying wind-tunnel or flight data',
  },
  {
    pattern: /\bdeployed to production\b/i,
    reason: 'the detector service ran in staging',
    instead: '"served from a containerized FastAPI microservice" (staging)',
  },
  // ── Project Vimaan (VIMAAN_MASTER.md 2026-12-11, 24.7 "Claims that must never appear") ──
  {
    pattern: /thread-safe (worker )?queue|\b(runs|running) in-process\b/i,
    reason:
      'since October 2026 the voice pipeline runs in a separate worker process; the in-process worker thread was starved by X-Plane holding the GIL',
    instead: '"a separate voice-worker process that talks to the plugin over JSON lines"',
  },
  {
    pattern: /\bUDP\b/i,
    reason: 'the master rules UDP out: the worker uses JSON lines over stdin/stdout',
    instead: 'describe the JSON-lines link between the plugin and the voice-worker process',
  },
  {
    pattern: /ONNX[^.]{0,60}\b(in production|for inference|as the runtime|by default)\b|exported (it )?to ONNX Runtime for inference/i,
    reason: 'the shipped default is dynamic int8 PyTorch; ONNX Runtime is an available backend (2.9 ms), not the one in use',
    instead: '"served as dynamic int8, with an ONNX Runtime backend available"',
  },
  {
    pattern: /INT8[^.]{0,80}\b(faster|speed-?ups?|lower latency|efficient (offline )?inference)\b/i,
    reason: 'INT8 was 1.23x slower in August and is faster only on the current measurement; a speed claim needs that measurement beside it',
    instead: '"served as dynamic int8 at about 5 ms per command"',
  },
  {
    pattern: /\b(89,?000|69,?918|70,000)\b|\b17 intents?\b|\b98\.8\d?\s?%/i,
    reason: 'August (v11) figures, superseded by v28: 159,720 generated rows, 40 intents, 99.97% on held-out phrasings',
    instead: '"about 160,000 generated commands across 40 intents"',
  },
  {
    pattern: /99\.97\s?%[^.]{0,40}\b(voice|speech)\b/i,
    reason: 'the 99.97% is generated text on held-out phrasings, not voice; voice figures are separate (0 wrong of 118, 1.1% on controllers)',
    instead: '"99.97% intent accuracy on held-out phrasings" and the voice figures separately',
  },
  {
    pattern: /\b(sub-?\s?500\s?ms|under 500\s?ms)\b/i,
    reason: 'the measured figure is a 330 ms median from end of speech to action; a round bound hides the tail',
    instead: '"330 ms median from end of speech to action"',
  },
  // ── Deloitte (DELOITTE_MASTER.md, Appendix A) ───────────────────────────
  {
    pattern: /\bRLHF\b|LLM training datasets?/i,
    reason: 'the work used a vendor LLM through its API; nothing was trained or fine-tuned',
    instead: '"few-shot prompting refined through a human-labelled evaluation loop (92% agreement)"',
  },
  // ── Prana.ai (PRANA_MASTER.md, Appendices A-C) ───────────────────────────
  {
    pattern: /pre-?seed|\$\s?50,?000|\bclinical viability\b/i,
    reason: 'company funding is unverified, and the work was research-grade, never clinically deployed',
    instead: 'describe the models and the data pipeline',
  },
  {
    pattern: /\b5M\+?\s*(MRI\/CT\s*)?volumes\b|image clarity/i,
    reason: '5M+ counts images, not volumes; the super-resolution gain is SSIM over trilinear interpolation',
    instead: '"5M+ MRI/CT images"; "SSIM ~35% over trilinear interpolation"',
  },
  // ── Team Antariksh (ANTARIKSH_MASTER.md 18.6 "Never say") ────────────────
  {
    pattern: /(flight|dynamic) telemetry|telemetry (data )?during|launched (the )?(satellite|CubeSat)/i,
    reason: 'his roles were Structures, Aerodynamics, Sponsorship and Project Manager; no sensor or telemetry work, and every launch came after his tenure ended in July 2022',
    instead: '"Project Manager through the design and foundation phase; RVSAT-1 later flew on PSLV-C60"',
  },
  // ── DRDO (DRDO_MASTER.md 1.3-1.4; nothing supports a hand-written solver) ──
  {
    pattern: /\bUDF\b|user-defined function|gravity-driven|subsonic conditions/i,
    reason: 'the study automated Fluent through PyFluent with coupled 6-DOF motion at transonic conditions; no hand-written solver or UDF is recorded',
    instead: '"transient 6-DOF simulations automated with PyFluent"',
  },
  // ── Orbit Expense Tracker, formerly USC Ledger (ORBIT_EXPENSE_TRACKER_MASTER.md; code wins over README)
  {
    pattern: /\bP2034\b/i,
    reason: 'the Prisma write-conflict code appears only in the README narrative; nothing in the code handles or retries it',
    instead: 'describe the idempotent full-state reconcile that replaced the transaction',
  },
  {
    pattern: /\batomic transactions?\b/i,
    reason: 'the budget and semester reconciles deliberately run without a transaction (it was removed after Atlas commit acks failed)',
    instead: '"idempotent full-state saves, so retries converge"',
  },
  {
    pattern: /\b(surgical sync|reconciliation engine)\b/i,
    reason: 'sequential upserts that rely on idempotency; nothing locks or orders overlapping requests, so it is not an engine that prevents races',
    instead: '"the client sends the complete desired state and the server reconciles it"',
  },
  // ── Manzil Recipe Vault (MANZIL_RECIPE_VAULT_MASTER.md) ─────────────────
  {
    pattern: /\bcollaborative recipe\b/i,
    reason: 'recipes, collections and history are owner-only; the social features are follows, comments and ratings, not co-editing',
    instead: '"a recipe-sharing web app"',
  },
  // ── HireCraft and AegisRAG (HIRECRAFT_MASTER.md, AEGISRAG_MASTER.md, claim-integrity checklists)
  {
    pattern: /\b(zero hallucinations?|hallucination-free|(ensures|guarantees) no hallucinations?)\b/i,
    reason:
      "HireCraft's guardrails are lexical checks and AegisRAG's critic is a prompt; neither has been evaluated, so neither has a measured hallucination rate",
    instead: 'say what the checks drop or flag, and that precision and recall have not been measured',
  },
  {
    pattern: /\binjection-proof\b/i,
    reason:
      "HireCraft's README uses it for the LaTeX escaping, which is single-pass and tested, and its prompt-injection handling is partial; 'proof' overstates both",
    instead: '"injection-safe LaTeX escaping", and describe the untrusted-data framing as partial',
  },
  {
    pattern: /\bself-?rag\b/i,
    reason: "AegisRAG's grader is a yes/no prompt per chunk, closer to corrective RAG; Self-RAG uses a model trained to emit reflection tokens",
    instead: '"per-chunk LLM relevance grading"',
  },
  {
    pattern: /\bcritic-guided\b/i,
    reason: "AegisRAG's critic decides only whether a draft goes back for another attempt; it does not steer the rewrite",
    instead: '"a critic step that can send a draft back for another attempt"',
  },
  // ── AeroSynthX (AEROSYNTHX_MASTER.md) ───────────────────────────────────
  {
    pattern: /\bsimulation-ready\b/i,
    reason: 'the generated 2D case meshes only the far-field domain, not the airfoil, and no case has been run through OpenFOAM',
    instead: '"generated OpenFOAM case files", with the meshing gap stated',
  },
  // ── OptiiFreight (OPTIIFREIGHT_MASTER.md, "Marketing copy that is not data")
  {
    pattern: /(save up to 40\s?%|\$2\.1\s?M\b|\bheld in escrow\b)/i,
    reason: "the landing page's savings figures are static marketing copy, and Checkout charges immediately; nothing holds funds until delivery",
    instead: 'describe what the code does; no savings, volume or escrow claim is supported',
  },
  {
    pattern: /\b(OptiiMatch|Clarke[- ]Wright)\b/i,
    reason:
      "OptiiFreight's ranking is a hand-tuned weighted heuristic, and its route plan is a simplified greedy heuristic, not a Clarke-Wright solver",
    instead: '"a weighted carrier score with an explanation per component"',
  },
  // ── USC Banquet Operations Platform (USC_BANQUET_MASTER.md) ─────────────
  {
    pattern: /\bAI[- ](powered|driven|based) schedul/i,
    reason: "the scheduler is a deterministic rules engine; the only model call is optional extraction of event-order fields",
    instead: '"a deterministic, seniority-first scheduler"',
  },
  {
    pattern: /\breplaced (a|the) paper-based\b/i,
    reason: 'there is no evidence the banquet app was adopted; the repository describes a paper workflow it models, nothing more',
    instead: 'describe what the app does, without an adoption claim',
  },
];

/**
 * Find a prohibited phrasing that is actually being ASSERTED.
 *
 * A denial is not an overclaim. The strongest answer in the bank reads "One of
 * four founding engineers … Not the sole engineer and not the company founder"
 * — the phrase appears precisely so it can be ruled out, and flagging that
 * would push the writing toward vagueness instead of precision.
 *
 * So a match is ignored when a negation immediately precedes it.
 *
 * @returns the offending text, or null when the content is clean.
 */
export function findAssertedClaim(text: string, rule: ClaimRule): string | null {
  const haystack = String(text ?? '');
  // `g` so every occurrence is considered, not just the first.
  const re = new RegExp(rule.pattern.source, `${rule.pattern.flags.replace(/g/g, '')}g`);
  for (const m of haystack.matchAll(re)) {
    const before = haystack.slice(Math.max(0, m.index - 24), m.index).toLowerCase();
    if (/\b(not|never|no|n[o']t|without|rather than|instead of)\s*(the|a|an)?\s*$/.test(before)) {
      continue;
    }
    return m[0];
  }
  return null;
}
