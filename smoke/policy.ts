import { expect, type BrowserContext } from '@playwright/test';

type Told = { policyBroken: (what: string) => void };

/**
 * What the pages of a browser try that their policy does not allow, in their frames as well. It is kept here and not in
 * the page: one that loads again would begin with nothing.
 */
export async function brokenPolicy(context: BrowserContext): Promise<string[]> {
  const broken: string[] = [];
  await context.exposeFunction('policyBroken' satisfies keyof Told, (what: string) => { broken.push(what); });
  await context.addInitScript(() => document.addEventListener('securitypolicyviolation', (event) => (window as unknown as Told).policyBroken(`${event.violatedDirective} ${event.blockedURI}`)));
  return broken;
}

/** What must never happen, on any page of a browser: something thrown, something its policy does not allow, a question to anybody but these hosts. */
export async function watched(context: BrowserContext, hosts: readonly string[] = ['localhost']): Promise<() => Promise<void>> {
  const broken = await brokenPolicy(context);
  const problems: string[] = [];
  context.on('request', (request) => { if (!/^(?:blob|data):/.test(request.url()) && !hosts.includes(new URL(request.url()).hostname)) problems.push(`request to ${request.url()}`); });
  context.on('weberror', (error) => problems.push(error.error().message));
  return async () => {
    // what a page just told is here once it answers
    for (const page of context.pages()) await page.evaluate(() => true);
    expect([problems, broken]).toEqual([[], []]);
  };
}
