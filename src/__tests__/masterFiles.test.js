/**
 * masterFiles.test.js — reference-only masters never feed the chat.
 *
 * A regeneration once copied eight "REFERENCE ONLY" masters into the committed
 * corpus and the public Q&A search, with open security findings in live apps
 * and an unfilled "[AUTHORSHIP LINE]". These pin the filter on synthetic files
 * (the real masters are private and outside the repo).
 */
import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isReferenceOnly, publishableMasters } from '../../scripts/masterFiles.js';

describe('reference-only masters', () => {
  it('are recognised by the header at the top', () => {
    expect(isReferenceOnly('# Project X\n\n> **REFERENCE ONLY — NOT FOR RESUME EXPERIENCE OR PROJECTS SECTIONS**\n')).toBe(true);
    expect(isReferenceOnly('# Deloitte — Technology Analyst\n\n## 1. Executive Overview\n')).toBe(false);
  });

  it('only near the top: a later mention of the phrase does not exclude an experience master', () => {
    const body = '# DRDO\n' + 'line\n'.repeat(60) + 'The side projects are marked REFERENCE ONLY.\n';
    expect(isReferenceOnly(body)).toBe(false);
  });

  it('are left out of what the builders read', () => {
    const dir = mkdtempSync(join(tmpdir(), 'masters-'));
    writeFileSync(join(dir, 'DELOITTE_MASTER.md'), '# Deloitte\n');
    writeFileSync(join(dir, 'SIDE_MASTER.md'), '# Side\n> REFERENCE ONLY — NOT FOR RESUME\n');
    writeFileSync(join(dir, 'notes.md'), '# not a master\n');
    expect(publishableMasters(dir).map((m) => m.file)).toEqual(['DELOITTE_MASTER.md']);
  });
});
