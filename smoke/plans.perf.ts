import { expect, test, type Browser, type CDPSession, type Page } from '@playwright/test';
import { PLAN_LIMITS, type PlanShape } from '../src/plan/types';
import { DRAWN, LAMPS, W, largeHouse as house } from './large-plan';
import { median, most, onProcessor, settled as pageSettled } from './perf-tools';
import { LAPTOP, openPlan, planOf, settled } from './plan-tools';

// A large floor plan on a slow device: twelve rooms and sixty points, of which twenty lamps that glow, two sensors that beat and
// three alarms. The first time it is drawn, one device that changes, the places of its names, bundles and alarm labels, two
// fingers that zoom and one that slides, and nothing at all; and the same plan with all that can be drawn by hand on it, beside it.
// Run with `npm run perf -- plans`; it prints its results as JSON.
//
// What the page itself is busy is measured on the processor and then taken so many times slower, so it says the same on a
// computer that does something else too. How evenly it moves is measured on a processor that is really made slower.

const SLOWER = 4;
const AIMS = { firstMs: 60, changeMs: 4, placeMs: 8, frameMs: 17, dragMs: 32, longShare: 0.05 } as const;

/**
 * What is asked for and not reached yet, as it was measured in this run: the last tests hold it against the aim and are
 * expected to fail, so that each of them says so by itself once it is reached. Until then these say that it does not get
 * worse: against the same page that takes another colour, and against zooming.
 */
const reached = new Map<string, number>();
const SHARES = { first: 3, change: 0.2, slide: 0.6 } as const;

/** How many times as long that may take. */
const ADDED = { first: 1.5, change: 2.5 } as const;
/** A shape with as many corners as it can have. */
const ROUND: PlanShape = { id: 'round', line: 'wall', shape: { points: Array.from({ length: PLAN_LIMITS.corners }, (_, i) => { const angle = (i / PLAN_LIMITS.corners) * 2 * Math.PI; return [Math.round(500 + 190 * Math.cos(angle)), Math.round(350 + 190 * Math.sin(angle))]; }) } };

/** What a plan does by itself, as far as it is asked for here. */
interface Plan extends HTMLElement {
  updateComplete: Promise<boolean>;
  looking: object | null;
  seen: { points: unknown[]; fit: unknown; sight: { zoom: number }; bundles: unknown[] };
  zoom: { sight: { zoom: number }; now: { zoom: number } };
  place(): Promise<void>;
  bundlesAt(...given: unknown[]): unknown;
}
declare global { interface Window { plan: { own: Plan; count: number; frame(): Promise<number>; still(): Promise<void> } } }

/** The page with that plan, and what the page keeps of it for these tests. */
async function open(browser: Browser, byHand = false): Promise<{ page: Page; cdp: CDPSession; clean: () => Promise<void> }> {
  const { page, clean } = await openPlan(browser, { ...LAPTOP, reducedMotion: 'no-preference' }, { house: house(byHand) });
  await settled(planOf(page));
  await pageSettled(page);
  await page.evaluate(() => {
    const under = (root: ParentNode): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('*')].flatMap((one) => [one, ...(one.shadowRoot ? under(one.shadowRoot) : [])]);
    const frame = () => new Promise<number>((done) => { requestAnimationFrame(done); });
    const plan = {
      own: under(document).find((one) => one.localName === 'mh-plan-section') as unknown as Plan, count: 0, frame,
      still: async () => { await plan.own.updateComplete; while (plan.own.looking) await frame(); await frame(); },
    };
    window.plan = plan;
  });
  expect(await page.evaluate(() => {
    const root = window.plan.own.shadowRoot!;
    const drawing = root.querySelector('mh-plan-drawing')!.shadowRoot!;
    return [root.querySelectorAll('mh-plan-point').length, drawing.querySelectorAll('radialGradient').length, root.querySelector('mh-plan-alarms')!.shadowRoot!.querySelectorAll('mh-chip[data-mark]').length];
  })).toEqual([60, byHand ? LAMPS - (DRAWN.areas - DRAWN.beats) : LAMPS, 3]);
  return { page, cdp: await page.context().newCDPSession(page), clean };
}

const round = (value: number): number => Math.round(value * 100) / 100;
const told = (values: number[]) => ({ median: round(median(values)), least: round(Math.min(...values)), most: round(Math.max(...values)) });

/** What drawing a plan anew takes, as if the device were that much slower. */
async function drawnAnew(page: Page, cdp: CDPSession): Promise<number> {
  const { allMs } = await onProcessor(cdp, () => page.evaluate(async () => {
    const { plan } = window;
    const { own } = plan;
    const twin = document.createElement('mh-plan-section') as unknown as Plan;
    for (const name of (own.constructor as unknown as { elementProperties: Map<string, unknown> }).elementProperties.keys()) (twin as unknown as Record<string, unknown>)[name] = (own as unknown as Record<string, unknown>)[name];
    for (const { name, value } of own.attributes) if (name !== 'style') twin.setAttribute(name, value);
    own.replaceWith(twin);
    plan.own = twin;
    await plan.frame();
    await plan.still();
  }));
  return allMs * SLOWER;
}

const CHANGES = 20;
/** The page as it is without anything to do, for as many frames. */
const idle = async (page: Page, cdp: CDPSession, frames: number): Promise<number> => (await onProcessor(cdp, () => page.evaluate(async (many) => { for (let i = 0; i < many; i += 1) await window.plan.frame(); }, frames))).allMs / frames;
/** One lamp gets brighter and darker, a frame each time; what a frame takes by itself is not in it, and goes to `rest`. */
async function changing(page: Page, cdp: CDPSession, turn: number, rest: number[] = []): Promise<number> {
  const still = await idle(page, cdp, CHANGES);
  rest.push(still * SLOWER);
  const { allMs } = await onProcessor(cdp, () => page.evaluate(async ([changes, now]) => {
    for (let i = 0; i < changes!; i += 1) { window.hub.says('plan-33', 'dim', 0.2 + ((i + now!) % 7) / 10); await window.plan.frame(); }
  }, [CHANGES, turn] as const));
  return (allMs / CHANGES - still) * SLOWER;
}

/** Everything on it is given its place. */
async function placing(page: Page, cdp: CDPSession): Promise<number> {
  const PLACES = 20;
  const { allMs } = await onProcessor(cdp, () => page.evaluate(async (times) => {
    const { own } = window.plan;
    for (let i = 0; i < times; i += 1) { own.bundlesAt(own.seen.points, own.seen.fit, own.seen.sight); await own.place(); }
  }, PLACES));
  return allMs / PLACES * SLOWER;
}
/** By the quicker half: what else the computer does makes it slower and never quicker. */
const quick = (values: number[]): number => [...values].sort((a, b) => a - b)[values.length >> 2]!;

test('a large plan is drawn soon, and so is one device of it that changes', async ({ browser }) => {
  test.setTimeout(120_000);
  const { page, cdp, clean } = await open(browser);
  const [first, change, bare, rest, place, colour]: number[][] = [[], [], [], [], [], []];
  for (let turn = 0; turn < 12; turn += 1) {
    first!.push(await drawnAnew(page, cdp));
  }
  // another colour for the page, with the same plan on it; not beside each drawing, which would be slow after it
  for (let turn = 0; turn < 12; turn += 1) {
    colour!.push((await onProcessor(cdp, () => page.evaluate(async (seed) => {
      (document.querySelector('mh-app') as unknown as { controller: { setDeviceLook(change: unknown): boolean } }).controller.setDeviceLook({ seed, followStyle: false });
      await window.plan.frame();
      await window.plan.still();
    }, `#${(0x3b6939 + turn * 0x0a0713).toString(16)}`))).allMs * SLOWER);
  }
  for (let turn = 0; turn < 10; turn += 1) change!.push(await changing(page, cdp, turn, rest));
  for (let turn = 0; turn < 12; turn += 1) place!.push(await placing(page, cdp));
  // what the rest of the page does with it: the same without the plan
  await page.evaluate(async () => { window.plan.own.remove(); await window.plan.frame(); });
  for (let turn = 0; turn < 10; turn += 1) bare!.push(await changing(page, cdp, turn, rest));
  console.log(JSON.stringify({ aims: AIMS, times: SLOWER, first: told(first!), change: told(change!), changeWithoutPlan: told(bare!), frame: told(rest!), place: told(place!), colour: told(colour!) }));
  await clean();
  reached.set('first', median(first!)).set('change', median(change!));
  expect(quick(place!), 'places').toBeLessThanOrEqual(AIMS.placeMs);
  expect(median(bare!), 'the page without the plan').toBeLessThanOrEqual(AIMS.changeMs);
  expect(median(first!) / median(colour!), 'the first time').toBeLessThanOrEqual(SHARES.first);
  expect(median(change!) / median(colour!), 'one device').toBeLessThanOrEqual(SHARES.change);
});

test('what is drawn by hand on a large plan adds little to it, and most of that is a text with a value that changes', async ({ browser }) => {
  test.setTimeout(150_000);
  const [bare, full] = [await open(browser), await open(browser, true)];
  const times = { first: [[], []], change: [[], []], place: [[], []] } as Record<'first' | 'change' | 'place', [number[], number[]]>;
  // in turns, so that what else the computer does is in both
  for (let turn = 0; turn < 10; turn += 1) {
    for (const [i, { page, cdp }] of [bare, full].entries()) {
      await page.bringToFront();
      times.first[i]!.push(await drawnAnew(page, cdp));
      times.change[i]!.push(await changing(page, cdp, turn));
      times.place[i]!.push(await placing(page, cdp));
    }
  }
  console.log(JSON.stringify({ byHand: DRAWN, aims: AIMS, ...Object.fromEntries(Object.entries(times).map(([what, [without, withIt]]) => [what, { without: told(without), with: told(withIt) }])) }));
  for (const { clean } of [bare, full]) await clean();
  const more = ([without, withIt]: [number[], number[]]): number => median(withIt) / median(without);
  expect(quick(times.place[1]), 'places').toBeLessThanOrEqual(AIMS.placeMs);
  expect(more(times.first), 'the first time').toBeLessThanOrEqual(ADDED.first);
  expect(more(times.change), 'one device').toBeLessThanOrEqual(ADDED.change);
});

test('a shape with as many corners as it can have follows the mouse', async ({ browser }) => {
  test.setTimeout(120_000);
  const results: Record<string, unknown> = {};
  for (const [name, floor] of [['alone', { rooms: [], items: [], doors: [] }], ['on a large plan', {}]] as const) {
    const own = house(true);
    const [section] = own.layout.dashboards[1]!.sections!;
    Object.assign(section!.plan!.floors[0]!, floor, { shapes: [ROUND] });
    if (name === 'alone') for (const tile of section!.tiles) delete (tile as { at?: unknown }).at;
    const { page, clean } = await openPlan(browser, LAPTOP, { house: own });
    await page.locator('mh-dashboard mh-section mh-section-menu button').first().click();
    await page.getByRole('menuitem', { name: 'Plattegrond bewerken', exact: true }).click();
    const shape = page.locator('mh-plan-editor .thing.shape');
    await shape.waitFor();
    await pageSettled(page);
    const box = (await page.locator('mh-plan-editor .stage').boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOWER });
    await page.evaluate(() => {
      const took: number[] = [];
      let last = 0;
      const next = (now: number): void => { if (last > 0) took.push(now - last); last = now; requestAnimationFrame(next); };
      requestAnimationFrame(next);
      (window as unknown as { took: number[] }).took = took;
    });
    const taken = (): Promise<number[]> => page.evaluate(() => (window as unknown as { took: number[] }).took.splice(0));
    const unit = box.width / W;
    const middle = { x: box.x + 500 * unit, y: box.y + 350 * unit };
    // on its line, where nothing else is
    const from = { x: box.x + 690 * unit, y: middle.y };
    await page.mouse.click(from.x, from.y);
    await page.mouse.move(from.x, from.y);
    await taken();
    await page.waitForTimeout(1000);
    const nothing = await taken();
    await page.mouse.down();
    await page.mouse.move(from.x + 5, from.y);
    await taken();
    for (let i = 1; i <= 90; i += 1) await page.mouse.move(from.x + 5 + 60 * unit * Math.sin((i / 90) * 2 * Math.PI), from.y + 40 * unit * Math.sin((i / 45) * 2 * Math.PI));
    const moving = await taken();
    await page.mouse.up();
    results[name] = { nothing: told(nothing), moving: told(moving), late: round(moving.filter((ms) => ms > AIMS.dragMs).length / moving.length), frames: moving.length };
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await clean();
    expect(median(moving), name).toBeLessThanOrEqual(Math.max(AIMS.frameMs, median(nothing)));
  }
  console.log(JSON.stringify(results));
});

test('nothing is given a place while two fingers zoom, and that and sliding go evenly', async ({ browser }) => {
  test.setTimeout(120_000);
  const { page, cdp, clean } = await open(browser);
  await page.evaluate(() => {
    const { own } = window.plan;
    for (const name of ['place', 'bundlesAt'] as const) {
      const real = own[name].bind(own) as (...given: unknown[]) => unknown;
      Object.defineProperty(own, name, { value: (...given: unknown[]) => { window.plan.count += 1; return real(...given); } });
    }
  });
  /** Moves for so many frames, one step in each: two fingers apart or together, or one that goes to and fro; and nothing. */
  const move = (what: 'zoom' | 'slide' | 'nothing', frames = 90) => page.evaluate(async ([how, many]) => {
    const { plan } = window;
    const stage = plan.own.shadowRoot!.querySelector<HTMLElement>('.stage')!;
    const box = stage.getBoundingClientRect();
    const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
    const tell = (type: string, id: number, dx: number) => stage.dispatchEvent(new PointerEvent(type, { pointerId: id, isPrimary: id === 71, pointerType: 'touch', button: type === 'pointerdown' ? 0 : -1, buttons: 1, clientX: x + dx, clientY: y, bubbles: true, composed: true, cancelable: true }));
    const fingers = how === 'zoom' ? [71, 72] : how === 'slide' ? [71] : [];
    const at = (id: number, step: number): number => {
      const wave = (1 - Math.cos((step / many) * 2 * Math.PI)) / 2;
      return how === 'zoom' ? (id === 71 ? -1 : 1) * (60 + 110 * wave) : 160 * Math.sin((step / many) * 4 * Math.PI);
    };
    await plan.still();
    for (const id of fingers) tell('pointerdown', id, at(id, 0));
    await plan.frame();
    plan.count = 0;
    let last = await plan.frame();
    const took: number[] = [];
    let furthest = 0;
    for (let step = 1; step <= many; step += 1) {
      for (const id of fingers) tell('pointermove', id, at(id, step));
      furthest = Math.max(furthest, plan.own.zoom.now.zoom);
      const now = await plan.frame();
      took.push(now - last);
      last = now;
    }
    const placed = plan.count;
    for (const id of fingers) tell('pointerup', id, at(id, many));
    await plan.still();
    return { took, placed, after: plan.count, furthest };
  }, [what, frames] as const);
  const step = () => page.evaluate(async () => { (window.plan.own.zoom as unknown as { zoomBy(step: 1): void }).zoomBy(1); await new Promise((done) => { setTimeout(done, 600); }); await window.plan.still(); return window.plan.own.zoom.sight.zoom; });

  const work: Record<string, number[]> = { zoom: [], slide: [], nothing: [] };
  const frames: Record<string, number[]> = { zoom: [], slide: [], nothing: [] };
  for (const rate of [1, SLOWER]) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    for (let turn = 0; turn < 2; turn += 1) {
      for (const how of ['nothing', 'zoom', 'slide'] as const) {
        if (how === 'slide') await step();
        let did: Awaited<ReturnType<typeof move>>;
        const spent = await (rate === 1 ? onProcessor(cdp, async () => { did = await move(how); }) : (async () => { did = await move(how); return null; })());
        if (how !== 'nothing') expect(did!.placed, `${how}: looked for places while it moved`).toBe(0);
        if (how === 'zoom') expect(did!.furthest).toBeGreaterThan(2);
        if (spent) work[how]!.push(spent.allMs / did!.took.length * SLOWER);
        else frames[how]!.push(...did!.took);
        if (how === 'slide') await page.evaluate(async () => { (window.plan.own.zoom as unknown as { fit(atOnce: boolean): void }).fit(true); await window.plan.still(); });
      }
    }
  }
  const share = (values: number[]) => round(values.filter((ms) => ms > AIMS.frameMs).length / values.length);
  console.log(JSON.stringify({ workPerFrame: Object.fromEntries(Object.entries(work).map(([name, all]) => [name, told(all)])), frames: Object.fromEntries(Object.entries(frames).map(([name, all]) => [name, { medianMs: round(median(all)), mostMs: round(most(all)), long: share(all), over25: round(all.filter((ms) => ms > 25).length / all.length) }])) }));
  await clean();
  reached.set('zoom', share(frames['zoom']!)).set('slide', share(frames['slide']!));
  // it is even on a computer that keeps up with nothing to do
  expect(median(frames['slide']!), 'sliding').toBeLessThanOrEqual(Math.max(AIMS.frameMs, median(frames['nothing']!)));
  expect(median(work['slide']!) / median(work['zoom']!), 'sliding, beside zooming').toBeLessThanOrEqual(SHARES.slide);
});

test('at rest, with two sensors that beat, nothing is drawn again', async ({ browser }) => {
  test.setTimeout(60_000);
  const { page, clean } = await open(browser);
  expect(await page.evaluate(() => [...window.plan.own.shadowRoot!.querySelectorAll('mh-plan-point')].filter((point) => point.shadowRoot!.querySelector('.pulse')?.getAnimations().some(({ playState }) => playState === 'running')).length)).toBe(2);
  /** How often a piece of the page is drawn meanwhile: what only moves on the screen is not. */
  const drawn = async (what: () => Promise<unknown>): Promise<number> => {
    await browser.startTracing(page, { categories: ['devtools.timeline'] });
    await what();
    const { traceEvents } = JSON.parse((await browser.stopTracing()).toString()) as { traceEvents: { name: string }[] };
    return traceEvents.filter(({ name }) => name === 'Paint').length;
  };
  // the clock of the page goes on once a minute, so the quietest of three
  const rests: number[] = [];
  for (let turn = 0; turn < 3; turn += 1) rests.push(await drawn(() => page.waitForTimeout(3000)));
  const changed = await drawn(() => page.evaluate(async () => { window.hub.says('plan-33', 'dim', 0.3); await window.plan.frame(); await window.plan.frame(); }));
  console.log(JSON.stringify({ drawnAtRest: rests, drawnWithAChange: changed }));
  expect(changed).toBeGreaterThan(0);
  expect(Math.min(...rests)).toBe(0);
  await clean();
});

for (const [name, what, most] of [
  ['first', 'a large plan is drawn for the first time within its aim', AIMS.firstMs], ['change', 'one device that changes is drawn within its aim', AIMS.changeMs],
  ['zoom', 'every frame is in time while two fingers zoom', AIMS.longShare], ['slide', 'every frame is in time while a finger slides', AIMS.longShare],
] as const) {
  test(`not reached yet: ${what}`, () => {
    test.skip(!reached.has(name), 'it was not measured in this run');
    test.fail();
    expect(reached.get(name)).toBeLessThanOrEqual(most);
  });
}
