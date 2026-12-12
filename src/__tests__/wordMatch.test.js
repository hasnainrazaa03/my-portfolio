/**
 * Whole-word keyword matching (src/utils/wordMatch.ts), and the two matchers
 * that use it: the chat's canned fallback and its source links.
 *
 * Both matched substrings, which answered and linked the wrong thing whenever
 * a keyword hid inside a longer word. Each case below is one that went wrong.
 */
import { describe, it, expect } from 'vitest';
import { termPattern, mentions } from '../utils/wordMatch';
import { getLocalResponse } from '../services/chatService';
import { deriveSources } from '../../api/_lib/sourceLinks';

describe('termPattern', () => {
  it('matches whole words and their plurals', () => {
    expect(termPattern('project').test('my projects')).toBe(true);
    expect(termPattern('class').test('two classes')).toBe(true);
    expect(termPattern('intern').test('an intern at Deloitte')).toBe(true);
  });

  it('does not match inside a longer word', () => {
    expect(termPattern('hi').test('internships')).toBe(false);
    expect(termPattern('hi').test('machine learning')).toBe(false);
    expect(termPattern('ai').test('availability')).toBe(false);
    expect(termPattern('ai').test('my email')).toBe(false);
    expect(termPattern('intern').test('international')).toBe(false);
    expect(termPattern('reach').test('research')).toBe(false);
  });

  it('does not read a contraction as the word', () => {
    expect(termPattern('won').test("it won't")).toBe(false);
    expect(termPattern('won').test('we won the hackathon')).toBe(true);
  });

  it('matches a stem marked with * at the start of a word only', () => {
    expect(termPattern('technolog*').test('technologies')).toBe(true);
    expect(termPattern('award*').test('awarded')).toBe(true);
    expect(termPattern('web*').test('the website')).toBe(true);
    expect(termPattern('web*').test('cobweb')).toBe(false);
  });

  it('handles phrases and terms that end in punctuation', () => {
    expect(termPattern('machine learning').test('Machine Learning roles')).toBe(true);
    expect(termPattern('c++').test('python and c++ code')).toBe(true);
    expect(termPattern('m.s.').test('an m.s. degree')).toBe(true);
  });

  it('is case-insensitive and treats regex characters literally', () => {
    expect(mentions('AI/ML', ['ai'])).toBe(true);
    expect(termPattern('c++').test('cxx')).toBe(false);
  });
});

describe('the canned fallback answers the question asked', () => {
  const GREETING = getLocalResponse('hello');
  const AI = /specialize in Machine Learning/;
  const CONTACT = /Best way to reach me/;
  const EXPERIENCE = /I've worked at|diverse experience/;
  const HOBBIES = /Beyond coding/;

  it('greets a greeting', () => {
    for (const q of ['hello', 'Hi!', 'hey there', 'Howdy']) expect(getLocalResponse(q), q).toBe(GREETING);
  });

  it('answers the topic when a greeting comes with a question', () => {
    expect(getLocalResponse('Hi, what projects have you built?')).toMatch(/projects/i);
    expect(getLocalResponse('Hey, how can I contact you?')).toMatch(CONTACT);
  });

  it('does not greet a question that hides "hi" in a word', () => {
    for (const q of ['Are you looking for internships?', 'Which machine learning work?', 'Is this real?']) {
      expect(getLocalResponse(q), q).not.toBe(GREETING);
    }
  });

  it('does not read "ai" inside availability, email or detail', () => {
    for (const q of ['What is your availability?', 'Can you give more detail?']) expect(getLocalResponse(q), q).not.toMatch(AI);
    expect(getLocalResponse('What is your email?')).toMatch(CONTACT);
    expect(getLocalResponse('Do you do AI?')).toMatch(AI);
  });

  it('does not read "research" as "reach", or "network" as "work"', () => {
    expect(getLocalResponse('What research have you done?')).not.toMatch(CONTACT);
    expect(getLocalResponse('neural network')).not.toMatch(EXPERIENCE);
    expect(getLocalResponse('Where have you worked?')).toMatch(EXPERIENCE);
  });

  it('does not read "I\'d like to know" as a question about hobbies', () => {
    expect(getLocalResponse("I'd like to know your GPA")).not.toMatch(HOBBIES);
    expect(getLocalResponse('What are your hobbies?')).toMatch(HOBBIES);
    expect(getLocalResponse('What do you like to do for fun?')).toMatch(HOBBIES);
  });
});

describe('source links cite what was actually said', () => {
  const ids = (q, r) => deriveSources(q, r, 3).map((s) => s.id);

  it('no longer links on a keyword hidden in a longer word', () => {
    expect(ids('', 'I grew up internationally and worked on internal tools.')).not.toContain('experience');
    expect(ids('', 'A flight control system that I reported on.')).not.toContain('experience');
    expect(ids('', 'I filed a report on it.')).not.toContain('github');
    expect(ids('', 'The reaction was positive.')).not.toContain('skills');
    expect(ids('', "It won't matter.")).not.toContain('achievements');
  });

  it('still links the real mentions, plurals and stems', () => {
    expect(ids('', 'I did two internships, one at Deloitte.')).toContain('experience');
    expect(ids('', 'My repos and commits are on GitHub.')).toContain('github');
    expect(ids('', 'I was awarded a scholarship.')).toContain('achievements');
    expect(ids('', 'I use many technologies, including React.')).toContain('skills');
    expect(ids('', 'I transitioned from aerospace to AI.')).toContain('about');
    expect(ids('', 'Two universities admitted me.')).toContain('education');
  });
});
