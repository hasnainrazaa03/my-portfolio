/**
 * vimaanClaims.test.js — the Vimaan rules catch what they were written for.
 *
 * A claim rule that never fires looks identical to one that works. These feed
 * each rule the exact wording the site used to publish, and the wording that
 * replaced it, so a regex that stops matching fails here rather than letting
 * the old claim back in silently.
 */
import { describe, it, expect } from 'vitest';
import { PROHIBITED_CLAIMS, findAssertedClaim } from '../data/claimRules';
import { PROJECTS } from '../constants';
import { CASE_STUDIES } from '../data/caseStudies';

const hits = (text) => PROHIBITED_CLAIMS.map((r) => findAssertedClaim(text, r)).filter(Boolean);

describe('Vimaan claim rules', () => {
  it('catch the retired in-process wording', () => {
    // True in August 2026, false since October: the voice pipeline moved to a
    // separate worker process (VIMAAN_MASTER.md 24.7).
    const retired =
      'run on a worker thread that hands each command to the simulator\'s main thread through a thread-safe queue';
    expect(hits(retired)).toEqual(['thread-safe queue']);
    expect(hits('the voice pipeline runs in-process')).toHaveLength(1);
  });

  it('catch ONNX presented as the shipped runtime', () => {
    expect(hits('used dynamic INT8 quantization to cut its memory footprint, and exported it to ONNX Runtime for inference')).toHaveLength(1);
    expect(hits('ONNX Runtime in production')).toHaveLength(1);
    expect(hits('served as dynamic int8, with an ONNX Runtime backend available')).toEqual([]);
  });

  it('catch INT8 presented as a speed win', () => {
    expect(hits('optimized it using dynamic INT8 quantization for efficient offline inference')).toHaveLength(1);
    expect(hits('INT8 quantization made inference 2x faster')).toHaveLength(1);
  });

  it('catch the August figures and a voice-accuracy reading of the held-out score', () => {
    expect(hits('98.86% accuracy across 17 intents on 69,918 rows')).toHaveLength(1);
    expect(hits('trained on 89,000 examples')).toHaveLength(1);
    expect(hits('99.97% voice accuracy')).toHaveLength(1);
    expect(hits('99.97% intent accuracy on 28,000 held-out phrasings')).toEqual([]);
  });

  it('catch UDP and a round latency bound', () => {
    expect(hits('commands travel over UDP to the plugin')).toHaveLength(1);
    expect(hits('sub-500 ms voice-to-command latency')).toHaveLength(1);
    expect(hits('the median from end of speech to action is 330 ms')).toEqual([]);
  });

  it('allow a denial placed directly before the phrase', () => {
    // findAssertedClaim only excuses a negation IMMEDIATELY before the match,
    // on purpose: "does not use UDP" would need a looser window, and a looser
    // window starts excusing sentences that do make the claim.
    expect(hits('It talks to the plugin over JSON lines, not UDP')).toEqual([]);
  });

  it('are satisfied by the published Vimaan entry', () => {
    const vimaan = PROJECTS.find((p) => p.title === 'Project Vimaan');
    const published = [vimaan.description, CASE_STUDIES[vimaan.title], ...vimaan.techStack].join(' \n ');
    expect(hits(published)).toEqual([]);
    expect(published).toMatch(/separate worker process/);
  });
});
