import { request } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Opens a protected Vercel preview for the whole run.
 *
 * Previews sit behind Vercel Authentication, so a plain request gets a 302 to
 * vercel.com/login. With VERCEL_AUTOMATION_BYPASS_SECRET set, this asks Vercel
 * for its bypass COOKIE once and saves it as the storage state every page and
 * API request starts from.
 *
 * A cookie rather than `extraHTTPHeaders`: an extra header would ride along on
 * every request the page makes, including to api.github.com and the other
 * third parties, handing them the secret and tripping their CORS preflights.
 * The cookie is scoped to the preview's own host.
 */
export const BYPASS_STATE = 'e2e/.auth/vercel-bypass.json';

export function bypassEnabled(): boolean {
  return Boolean(process.env.E2E_BASE_URL && process.env.VERCEL_AUTOMATION_BYPASS_SECRET);
}

export default async function globalSetup(): Promise<void> {
  if (!bypassEnabled()) return;
  const ctx = await request.newContext({ baseURL: process.env.E2E_BASE_URL });
  const res = await ctx.get('/', {
    headers: {
      'x-vercel-protection-bypass': process.env.VERCEL_AUTOMATION_BYPASS_SECRET as string,
      'x-vercel-set-bypass-cookie': 'true',
    },
  });
  if (!res.ok()) {
    await ctx.dispose();
    throw new Error(`Vercel protection bypass failed with HTTP ${res.status()}: check VERCEL_AUTOMATION_BYPASS_SECRET.`);
  }
  mkdirSync(dirname(BYPASS_STATE), { recursive: true });
  await ctx.storageState({ path: BYPASS_STATE });
  await ctx.dispose();
}
