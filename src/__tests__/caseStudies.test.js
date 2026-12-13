/**
 * caseStudies.test.js — every project has its case-study prose, and nothing else does.
 *
 * The prose lives apart from constants.ts so it stays out of the entry bundle
 * (see the header of src/data/caseStudies.ts). Keyed by title, a renamed
 * project would silently fall back to its one-line description; this catches it.
 */
import { describe, it, expect } from 'vitest';
import { PROJECTS } from '../constants';
import { CASE_STUDIES, caseStudyText } from '../data/caseStudies';

describe('case-study prose', () => {
  it('exists for every project, and is longer than its one-line description', () => {
    for (const p of PROJECTS) {
      expect(CASE_STUDIES[p.title], p.title).toBeTruthy();
      expect(CASE_STUDIES[p.title].length, p.title).toBeGreaterThan(p.description.length);
    }
  });

  it('belongs to a real project', () => {
    const titles = new Set(PROJECTS.map((p) => p.title));
    for (const title of Object.keys(CASE_STUDIES)) expect(titles.has(title), `${title} is not a project`).toBe(true);
  });

  it('falls back to the one-line description for a project without prose', () => {
    expect(caseStudyText({ title: 'No such project', description: 'One line.' })).toBe('One line.');
  });

  it('stays out of constants.ts, which ships in the entry bundle', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(`${process.cwd()}/src/constants.ts`, 'utf8');
    expect(src).not.toMatch(/\blongDescription\b/);
  });
});
