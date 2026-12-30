import { readFileSync } from 'node:fs';
import type { CDPSession, Page } from '@playwright/test';
import { build } from 'vite';

// What the speed measurements share.

export const median = (values: number[]): number => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
/** Nine in ten are no more than this. */
export const most = (values: number[]): number => [...values].sort((a, b) => a - b)[Math.floor(values.length * 0.9)] ?? 0;

/**
 * Until the page itself is done. Two seconds after the last device came in, the app works out its dashboards once more
 * and draws the page again. That belongs to opening the page, and must not fall in what is measured on it.
 */
export const settled = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>((done) => {
  type Told = (listener: () => void) => () => void;
  const { controller, store } = document.querySelector('mh-app') as unknown as { controller: { subscribe: Told }; store: { subscribeStructure: Told } };
  const quiet = (): number => window.setTimeout(() => { for (const stop of stops) stop(); done(); }, 2500);
  const again = (): void => { window.clearTimeout(timer); timer = quiet(); };
  let timer = quiet();
  const stops = [controller.subscribe(again), store.subscribeStructure(again)];
}));

/** Notes the time between two frames from now on; what it returns ends that and tells them. */
export async function timeFrames(page: Page): Promise<() => Promise<number[]>> {
  await page.evaluate(() => {
    const w = window as unknown as { frames: number[]; counting: boolean };
    w.frames = [];
    w.counting = true;
    let last = performance.now();
    const tick = (now: number): void => {
      w.frames.push(now - last);
      last = now;
      if (w.counting) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  return () => page.evaluate(() => {
    const w = window as unknown as { frames: number[]; counting: boolean };
    w.counting = false;
    return w.frames.slice(2);
  });
}

/** What the page itself took of the processor, in milliseconds: its script alone, and everything on its own thread with it, laying out and what to draw too. */
export interface Spent { scriptMs: number; allMs: number }
/**
 * How much of the processor something takes of the page itself. Whatever else the computer does is not in it, nor the time that
 * the page waits for its turn, so it says the same on a busy one. Not with a processor that is made slower: the browser does that
 * by keeping it busy, which counts here. What something takes on one is this so many times. The drawing itself is not in it, and
 * so nothing of a blur or a shadow: that is what `drawing` tells.
 */
export async function onProcessor(cdp: CDPSession, what: () => Promise<unknown>): Promise<Spent> {
  await cdp.send('Performance.enable', { timeDomain: 'threadTicks' });
  const read = async (): Promise<[number, number]> => {
    const { metrics } = await cdp.send('Performance.getMetrics');
    return ['ScriptDuration', 'TaskDuration'].map((name) => metrics.find((own) => own.name === name)!.value * 1000) as [number, number];
  };
  const before = await read();
  await what();
  const after = await read();
  return { scriptMs: after[0] - before[0], allMs: after[1] - before[1] };
}

/**
 * How much of the processor the browser takes to draw the picture while something is done, in milliseconds. It does that in a
 * process of its own, for all pages together. Without a graphics chip, as here, all of it is on the processor; a device that has
 * one does it there, so this tells what is much and what is little, not how long it takes on that.
 */
export async function drawing(browser: CDPSession, what: () => Promise<unknown>): Promise<number> {
  const read = async (): Promise<number> => {
    const { processInfo } = await browser.send('SystemInfo.getProcessInfo');
    const own = processInfo.filter(({ type }) => type === 'GPU');
    if (own.length !== 1) throw new Error(`${own.length} processes draw`);
    return own[0]!.cpuTime * 1000;
  };
  const before = await read();
  await what();
  return await read() - before;
}

/** What the processes of the browser that draw this page have in memory together, in megabytes; null where the computer does not tell. */
export async function inMemory(whole: CDPSession): Promise<number | null> {
  const { processInfo } = await whole.send('SystemInfo.getProcessInfo');
  try {
    const kb = processInfo.filter(({ type }) => type === 'renderer' || type === 'GPU').map(({ id }) => Number(/^Pss:\s+(\d+)/m.exec(readFileSync(`/proc/${id}/smaps_rollup`, 'utf8'))![1]));
    return kb.reduce((sum, own) => sum + own, 0) / 1024;
  } catch {
    return null;
  }
}

/** Makes the page so many times slower, and every frame it gets from now on before anything runs in that. Gives how many frames that were. */
export async function slowly(page: Page, rate: number): Promise<() => number> {
  const cdp = await page.context().newCDPSession(page);
  let frames = 0;
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  cdp.on('Target.attachedToTarget', ({ sessionId, targetInfo }) => {
    if (targetInfo.type === 'iframe') frames += 1;
    const tell = (id: number, method: string, params = {}) => cdp.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id, method, params }) });
    void tell(1, 'Emulation.setCPUThrottlingRate', { rate }).then(() => tell(2, 'Runtime.runIfWaitingForDebugger'));
  });
  await cdp.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: false });
  return () => frames;
}

/** What a few lines of code give away, such as `export { lightFrom } from '/src/theme/photo-light.ts';`, as one script that gives a page with nothing else on it all of that by a name. */
export async function bundled(name: string, code: string): Promise<string> {
  const made = await build({
    configFile: false, logLevel: 'error', define: { __APP_VERSION__: '"0"', __SERVED_BY_HOMEY__: 'false' },
    plugins: [{ name: 'bundled', resolveId: (id) => (id.endsWith('bundled') ? '/bundled.ts' : null), load: (id) => (id === '/bundled.ts' ? code : null) }],
    build: { write: false, lib: { entry: 'bundled', formats: ['iife'], name } },
  }) as unknown as [{ output: [{ code: string }] }];
  return made[0].output[0].code;
}
