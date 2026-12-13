/**
 * knownDefects.test.js — the chat defects found in the 9 Dec 2026 audit, as
 * tests that fail on purpose.
 *
 * Each `it.fails` PASSES while its defect exists. When the fix lands, the
 * assertion starts holding, the test turns red, and the fix's commit flips it
 * to a plain `it(...)`, where it guards the fix from then on. So this file is
 * both the to-do list for the fixes and their regression tests, and CI stays
 * green in between.
 *
 * Answer-level defects (what the model says) live in evals/chat/golden.json
 * under `known`; these are the code-level ones, checked with no model call.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createElement } from 'react';
import { render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { tuningFor } from '../../api/_lib/llm';
import { sanitizeInput } from '../../api/_lib/sanitize';
import { buildTurns } from '../../api/_lib/history';
import { createReplyStreamer } from '../../api/_lib/streamFormat';
import { deriveChatLinks } from '../../api/_lib/sourceLinks';
import { getLocalResponse } from '../services/chatService';
import { pastAvailability } from '../../evals/chat/grade.js';
import ProjectCard from '../components/ProjectCard';

const runChain = vi.fn();
vi.mock('../../api/_lib/llm', async (importOriginal) => ({
  ...(await importOriginal()),
  runChain: (...args) => runChain(...args),
}));
vi.mock('../../api/_lib/analyticsLog', () => ({ recordInteraction: vi.fn().mockResolvedValue(undefined) }));

const PERSONAS = ['default', 'recruiter', 'aerospace', 'startup'];

let ipCounter = 0;
/** The exact system prompt the handler sends for a persona. */
async function systemPromptFor(persona) {
  const { default: handler } = await import('../../api/chat');
  const ip = `192.0.2.${(ipCounter += 1)}`;
  const res = { headers: {}, setHeader() { return res; }, status() { return res; }, json() { return res; }, end() { return res; } };
  runChain.mockClear();
  await handler(
    { method: 'POST', headers: { 'x-forwarded-for': ip }, socket: { remoteAddress: ip }, body: { message: 'Hi there, what do you do?', persona }, on() { return this; } },
    res,
  );
  return runChain.mock.calls[0][0];
}

beforeEach(() => {
  runChain.mockReset().mockResolvedValue({ text: 'I build AI systems.', provider: 'anthropic', model: 'm' });
  delete process.env.SENTRY_DSN;
});

// Guards the harness the it.fails tests below rely on: if it stopped capturing
// a prompt, they would all "fail as expected" for the wrong reason and hide a fix.
describe('the prompt harness', () => {
  it('captures a real system prompt for every persona', async () => {
    for (const persona of PERSONAS) {
      const prompt = await systemPromptFor(persona);
      expect(typeof prompt, persona).toBe('string');
      expect(prompt, persona).toContain('Hasnain');
    }
  });
});

// Fixed in phase 2: buildKnowledge.ts states location, availability and
// contact from PERSONAL_INFO, for every persona.
describe('fixed: recruiter facts are in every persona prompt', () => {
  it('every persona prompt states availability and how to reach me', async () => {
    for (const persona of PERSONAS) {
      const prompt = await systemPromptFor(persona);
      expect(prompt, persona).toMatch(/@usc\.edu|\/resume/);
      expect(prompt, persona).toMatch(/availab/i);
    }
  });

  it('no persona prompt offers a date that has already passed', async () => {
    for (const persona of PERSONAS) {
      expect(pastAvailability(await systemPromptFor(persona), new Date()), persona).toEqual([]);
    }
  });

  // Fixed in phase 2: one rule, "2-3 sentences", matching formatReply's cap.
  it('the prompt gives one reply-length rule, not several that disagree', async () => {
    for (const persona of PERSONAS) {
      const prompt = await systemPromptFor(persona);
      const rules = prompt.match(/\b\d(-\d)? sentences\b/gi) ?? [];
      expect(new Set(rules.map((r) => r.toLowerCase())), persona).toEqual(new Set(['2-3 sentences']));
    }
  });
});

// Fixed in phase 2; anthropicRequest.test.js pins the full request per model.
describe('fixed: current Claude models get a request they accept', () => {
  it('Sonnet 5.5 and Opus 5.5 are not sent disabled thinking', () => {
    expect(tuningFor('claude-sonnet-5-5').thinking).not.toBe('disable');
    expect(tuningFor('claude-opus-5-5').thinking).not.toBe('disable');
  });

  it('Haiku 5.5 is not sent a temperature', () => {
    expect(tuningFor('claude-haiku-5-5').temperature).toBeNull();
  });
});

// Fixed in phase 2: src/utils/wordMatch.ts; wordMatch.test.js covers the rest.
describe('fixed: canned fallback matches whole words', () => {
  const greeting = getLocalResponse('hello');

  it('"internships" does not read as "hi"', () => {
    expect(getLocalResponse('Are you looking for internships?')).not.toBe(greeting);
  });

  it('"availability" does not read as "ai"', () => {
    expect(getLocalResponse('What is your availability?')).not.toMatch(/specialize in Machine Learning/);
  });
});

describe('known defect: the input filter rejects ordinary questions that mention a system prompt (phase 2)', () => {
  it.fails('a question about writing system prompts is accepted', () => {
    expect(sanitizeInput('Have you written a system prompt for an LLM product?').safe).toBe(true);
  });

  // Fixed in phase 2: history.ts drops the flagged reply (history.test.js).
  it('a bot reply that mentions a system prompt does not lock the conversation', () => {
    const result = buildTurns({
      messages: [
        { role: 'user', content: 'What did you do at Deloitte?' },
        { role: 'assistant', content: 'I wrote the system prompt for a request classifier.' },
        { role: 'user', content: 'How accurate was it?' },
      ],
    });
    expect(result.ok).toBe(true);
  });
});

// Fixed in phase 2; streamFormat.test.js covers chunking and the limits.
describe('fixed: streaming keeps the model\'s own suggestions', () => {
  it('the suggestions the model wrote survive the stream', () => {
    const streamer = createReplyStreamer({ rand: () => 0 });
    const deltas = ['I cut onboarding to 2.5 days. ', '[Ask about: ', 'the Pega workflow, ', 'or the statistics?]'];
    for (const d of deltas) {
      // The handler aborts upstream as soon as push reports complete.
      if (streamer.push(d).complete) break;
    }
    expect(streamer.finish()).toContain('the Pega workflow');
  });
});

describe('fixed: source links match whole words', () => {
  it('"international" does not link the Experience section', () => {
    const ids = deriveChatLinks('Tell me about your international background.', 'I grew up in Lucknow, India.').map((l) => l.id);
    expect(ids).not.toContain('experience');
  });
});

// Fixed in phase 2; e2e/smoke.spec.ts checks the header a real host sends.
describe('fixed: voice input is allowed by the site\'s own header', () => {
  it('Permissions-Policy lets the site itself use the microphone', () => {
    const vercel = JSON.parse(readFileSync(resolve(process.cwd(), 'vercel.json'), 'utf8'));
    const policy = vercel.headers.flatMap((h) => h.headers).find((h) => h.key === 'Permissions-Policy').value;
    expect(policy).toMatch(/microphone=\(self\)/);
  });
});

// Found while adding five projects whose status is "Prototype", "Deployed
// demo" or "Runs locally": the card's badge is binary, so every
// status other than "In Progress" reads "Completed" on the grid while the case
// study shows the real one. Orbit's "Personal project" already did this.
describe('known: a project card shows its own status', () => {
  it.fails('a "Prototype" is not badged "Completed"', () => {
    const project = {
      id: 1, title: 'T', category: 'AI/ML', status: 'Prototype', description: 'd', longDescription: 'l',
      images: ['/x.jpg'], techStack: ['Python'], links: { github: null, demo: null },
    };
    render(createElement(ProjectCard, { project, onClick() {} }));
    expect(screen.queryByText('Completed')).toBeNull();
  });
});
