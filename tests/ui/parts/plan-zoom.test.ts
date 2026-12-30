// @vitest-environment happy-dom
import { html, LitElement, svg, type TemplateResult } from 'lit';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { t } from '../../../src/i18n';
import { fitOf, toScreen, type Fit, type Sight, type Spot2 } from '../../../src/plan/geometry';
import type { PlanPoint } from '../../../src/plan/types';
import { LONG_PRESS_MOVE_PX } from '../../../src/ui/parts/long-press';
import { PlanZoom, zoomButtons } from '../../../src/ui/parts/plan-zoom';
import { mount } from '../../helpers/mount';

const FLOOR = { w: 1000, h: 400 };
const fitIn = (w: number, turned = false): Fit => fitOf(FLOOR, { w, h: 4000 }, turned);
/** Where the plan is on the page. */
const [LEFT, TOP] = [20, 100];

/** A page with a plan: its drawing, two things on it in pixels of the screen, and lines between them. */
class TestPlan extends LitElement {
  fitNow: Fit | null = fitIn(500);
  slid = vi.fn();
  settled = vi.fn();
  readonly zoom = new PlanZoom(this, {
    fit: () => this.fitNow, slid: () => this.slid(), settled: () => this.settled(), held: () => this.holding,
    moves: () => ({
      ...(this.held ? { slides: { whole: this.all('.held')[0]!, beside: this.beside ? [...this.all('.label'), ...this.all<SVGElement>('line')].map((element) => ({ element, of: this.placeOf(1) })) : [] } } : {}),
      grows: this.all('.drawing'),
      goes: [...this.all('.point'), ...(this.beside ? [] : this.all<SVGElement>('svg')), ...[...this.all('.label'), ...this.all<SVGElement>('line')].map((element) => ({ element, of: this.placeOf(1) }))],
    }),
  });
  /** Where the label of the second point is; there is a line to it then. */
  beside: Spot2 | null = null;
  /** The drawing and the points are in one element, and the labels and lines are not. */
  held = false;
  points: PlanPoint[] = [[200, 100], [600, 300]];
  drawn = 0;
  stage = true;
  /** The finger has something of the plan. */
  holding = false;

  /** On the screen, as the plan was when it lay still last. */
  private placeOf(i: number): Spot2 { return this.fitNow ? toScreen(this.points[i]!, this.fitNow, this.zoom.sight) : { x: 0, y: 0 }; }

  all<E extends Element = HTMLElement>(selector: string): E[] { return [...this.renderRoot.querySelectorAll<E>(selector)]; }

  private things() { return html`<div class="drawing"></div>${this.points.map((_, i) => html`<button class="point">${i}</button>`)}`; }

  override render(): TemplateResult {
    this.drawn += 1;
    return html`${this.stage ? html`<div class="stage">${this.held ? html`<div class="held">${this.things()}</div>` : this.things()}<svg>${this.beside ? svg`<line></line>` : ''}</svg>${this.beside ? html`<span class="label">label</span>` : ''}</div>` : ''}<p>hint</p>${zoomButtons(this.zoom, t)}`;
  }

  override updated(): void {
    const stage = this.renderRoot.querySelector<HTMLElement>('.stage');
    if (stage) stage.getBoundingClientRect = () => new DOMRect(LEFT, TOP, this.fitNow?.box.w ?? 0, this.fitNow?.box.h ?? 0);
    this.zoom.watch(stage);
    // a point is where it was when the plan was still last
    const put = (element: HTMLElement, at: Spot2): void => {
      for (const [name, value] of [['offsetLeft', at.x], ['offsetTop', at.y]] as const) Object.defineProperty(element, name, { value, configurable: true });
    };
    this.all('.point').forEach((point, i) => put(point, this.placeOf(i)));
    for (const label of this.all('.label')) put(label, this.beside!);
  }
}
customElements.define('test-plan', TestPlan);

let still = false;
beforeEach(() => {
  still = false;
  vi.useFakeTimers({ now: 1_000_000 });
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: still && query.includes('reduced-motion'), addEventListener: () => undefined, removeEventListener: () => undefined }));
});
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function plan(props: Partial<TestPlan> = {}, tag = 'test-plan') {
  const page = await mount<TestPlan>(tag, props);
  // happy-dom does not hand a value down
  page.style.setProperty('--motion-effects', '200ms cubic-bezier(.34,.8,.34,1)');
  const stage = page.renderRoot.querySelector<HTMLElement>('.stage')!;
  const captured = stage ? vi.spyOn(stage, 'setPointerCapture').mockImplementation(() => undefined) : null;
  const first = new Set<number>();
  /** `x` and `y` within the plan. */
  const finger = (type: string, x = 0, y = 0, id = 1, init: PointerEventInit = {}, target: EventTarget = page.all('.point')[0] ?? stage): boolean => {
    if (type === 'pointerdown' && first.size === 0) first.add(id);
    const event = new PointerEvent(type, { clientX: LEFT + x, clientY: TOP + y, pointerId: id, pointerType: 'touch', isPrimary: first.has(id), button: 0, buttons: 1, bubbles: true, composed: true, cancelable: true, ...init });
    Object.defineProperty(event, 'timeStamp', { value: Date.now() });
    if (type === 'pointerup' || type === 'pointercancel') first.delete(id);
    return target.dispatchEvent(event);
  };
  const other = (type: string, target: EventTarget = page.all('.point')[0]!): boolean => {
    const event = new Event(type, { bubbles: true, composed: true, cancelable: true });
    Object.defineProperty(event, 'timeStamp', { value: Date.now() });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  /** Zoomed in this far, on the middle. */
  const zoomed = async (to: number): Promise<void> => {
    still = true;
    while (page.zoom.sight.zoom < to) page.zoom.zoomBy(1);
    still = false;
    await page.updateComplete;
    page.settled.mockClear();
    page.slid.mockClear();
  };
  return { page, stage, captured, finger, other, zoomed, drawing: page.all('.drawing')[0]!, sight: (): Sight => page.zoom.sight };
}

const near = (found: Sight, zoom: number, dx: number, dy: number): void => {
  expect(found.zoom).toBeCloseTo(zoom, 4);
  expect(found.dx).toBeCloseTo(dx, 4);
  expect(found.dy).toBeCloseTo(dy, 4);
};
/** The numbers in a transform: how far across, how far down, how much larger. */
const seen = (element: Element): number[] => [...(element as HTMLElement).style.getPropertyValue('transform').matchAll(/-?\d+(?:\.\d+)?/g)].map(Number);

describe('a finger that has something of the plan', () => {
  test('moves that and not the plan, also when it is zoomed in, and lifting it is a tap like any other', async () => {
    const { page, finger, other, zoomed, sight } = await plan();
    await zoomed(2);
    const before = sight();
    page.holding = true;
    finger('pointerdown', 200, 100);
    finger('pointermove', 120, 60);
    finger('pointerup', 120, 60);
    expect([sight(), page.slid.mock.calls.length, page.settled.mock.calls.length, other('click')]).toEqual([before, 0, 0, false]);
  });

  test('with a second one it is of the plan: whoever had it hears that, and they zoom', async () => {
    const { page, finger, sight } = await plan();
    page.holding = true;
    page.slid.mockImplementation(() => { page.holding = false; });
    finger('pointerdown', 100, 50, 1);
    finger('pointermove', 130, 50, 1);
    expect(page.slid).not.toHaveBeenCalled();
    finger('pointerdown', 230, 50, 2);
    expect(page.slid).toHaveBeenCalledTimes(1);
    finger('pointermove', 330, 50, 2);
    finger('pointerup', 330, 50, 2);
    finger('pointerup', 130, 50, 1);
    expect(sight().zoom).toBeCloseTo(2, 4);
  });
});

describe('two fingers', () => {
  test('zoom around their middle: what was between them stays between them', async () => {
    const { page, finger, sight } = await plan();
    finger('pointerdown', 100, 50, 1);
    finger('pointerdown', 200, 50, 2);
    finger('pointermove', 50, 50, 1);
    finger('pointermove', 250, 50, 2);
    finger('pointerup', 250, 50, 2);
    finger('pointerup', 50, 50, 1);
    // twice as far apart, around 150
    near(sight(), 2, -150, -50);
    expect(page.settled).toHaveBeenCalledTimes(1);
  });

  test('take the plan along when they move together, and never further than its edge or four times', async () => {
    const { finger, sight } = await plan();
    finger('pointerdown', 200, 100, 1);
    finger('pointerdown', 300, 100, 2);
    finger('pointermove', 170, 120, 1);
    finger('pointermove', 370, 120, 2);
    finger('pointerup', 0, 0, 1);
    finger('pointerup', 0, 0, 2);
    // the middle went from 250, 100 to 270, 120
    near(sight(), 2, -230, -80);
    finger('pointerdown', 240, 100, 1);
    finger('pointerdown', 260, 100, 2);
    finger('pointermove', 0, 100, 1);
    finger('pointermove', 500, 100, 2);
    finger('pointerup', 0, 0, 1);
    finger('pointerup', 0, 0, 2);
    expect(sight().zoom).toBe(4);
    finger('pointerdown', 0, 100, 1);
    finger('pointerdown', 500, 100, 2);
    finger('pointermove', 240, 100, 1);
    finger('pointermove', 260, 100, 2);
    finger('pointerup', 0, 0, 1);
    finger('pointerup', 0, 0, 2);
    expect(sight()).toEqual({ zoom: 1, dx: 0, dy: 0 });
  });

  test('in one place do no harm, and a third one changes nothing', async () => {
    const { finger, sight } = await plan();
    finger('pointerdown', 100, 100, 1);
    finger('pointerdown', 100, 100, 2);
    finger('pointermove', 300, 100, 2);
    finger('pointerup', 0, 0, 2);
    finger('pointerup', 0, 0, 1);
    expect(sight().zoom).toBe(1);
    finger('pointerdown', 100, 50, 1);
    finger('pointerdown', 200, 50, 2);
    finger('pointerdown', 400, 190, 3);
    finger('pointermove', 10, 10, 3);
    finger('pointermove', 50, 50, 1);
    finger('pointermove', 250, 50, 2);
    for (const id of [3, 2, 1]) finger('pointerup', 0, 0, id);
    near(sight(), 2, -150, -50);
  });

  test('one that is lifted leaves the other to slide on from there', async () => {
    const { page, finger, sight } = await plan();
    finger('pointerdown', 100, 50, 1);
    finger('pointerdown', 200, 50, 2);
    finger('pointermove', 50, 50, 1);
    finger('pointermove', 250, 50, 2);
    finger('pointerup', 250, 50, 1);
    expect(page.settled).not.toHaveBeenCalled();
    finger('pointermove', 260, 45, 2);
    finger('pointerup', 260, 45, 2);
    near(sight(), 2, -140, -55);
    expect(page.settled).toHaveBeenCalledTimes(1);
  });
});

describe('one finger', () => {
  test('slides the plan when it is zoomed in, no further than its edge', async () => {
    const { page, finger, sight, zoomed } = await plan();
    await zoomed(2);
    near(sight(), 2, -250, -100);
    finger('pointerdown', 200, 100);
    finger('pointermove', 160, 130);
    finger('pointerup', 160, 130);
    near(sight(), 2, -290, -70);
    finger('pointerdown', 200, 100);
    finger('pointermove', 900, 900);
    finger('pointerup', 900, 900);
    expect(sight()).toEqual({ zoom: 2, dx: 0, dy: 0 });
    expect(page.settled).toHaveBeenCalledTimes(2);
  });

  test('leaves a plan that fits where it is: the page scrolls, or another dashboard comes', async () => {
    const { page, finger, other, captured, drawing, sight } = await plan();
    finger('pointerdown', 200, 100);
    finger('pointermove', 100, 100);
    expect(other('touchmove')).toBe(false);
    finger('pointerup', 100, 100);
    expect([sight().zoom, page.settled.mock.calls.length, captured!.mock.calls.length, seen(drawing)]).toEqual([1, 0, 0, []]);
  });

  test('is told of once it went ten pixels, or as soon as there is a second one', async () => {
    expect(LONG_PRESS_MOVE_PX).toBe(10);
    const { page, finger, zoomed } = await plan();
    const times = (): number => page.slid.mock.calls.length;
    for (const zoom of [1, 2]) {
      await zoomed(zoom);
      finger('pointerdown', 200, 100);
      finger('pointermove', 206, 108);
      expect([zoom, times()]).toEqual([zoom, 0]);
      finger('pointermove', 207, 108);
      finger('pointermove', 260, 108);
      expect([zoom, times()]).toEqual([zoom, 1]);
      // the next finger begins anew: whatever it comes down on has to know as well
      finger('pointerdown', 300, 100, 2);
      expect([zoom, times()]).toEqual([zoom, 2]);
      finger('pointerup', 0, 0, 1);
      finger('pointerup', 0, 0, 2);
      page.slid.mockClear();
    }
    finger('pointerdown', 200, 100);
    finger('pointerup', 200, 100);
    expect(times()).toBe(0);
  });

  test('that only taps, taps; what ends after sliding or pinching is no tap', async () => {
    const { finger, other, zoomed } = await plan();
    await zoomed(2);
    finger('pointerdown', 200, 100);
    finger('pointermove', 205, 100);
    // a browser that is told to leave a wobble alone gives no click after it
    expect(other('touchmove')).toBe(false);
    finger('pointerup', 205, 100);
    expect(other('click')).toBe(false);
    finger('pointerdown', 200, 100);
    finger('pointermove', 240, 100);
    expect(other('contextmenu')).toBe(true);
    finger('pointerup', 240, 100);
    expect(other('click')).toBe(true);
    expect([other('click'), other('contextmenu')]).toEqual([false, false]);
    // much later another click is another one
    finger('pointerdown', 200, 100);
    finger('pointermove', 240, 100);
    finger('pointerup', 240, 100);
    vi.advanceTimersByTime(500);
    expect(other('click')).toBe(false);
  });

  test('may be a mouse with its left button down; what was lifted elsewhere is noticed', async () => {
    const { page, finger, sight, zoomed } = await plan();
    await zoomed(2);
    const mouse = { pointerType: 'mouse' };
    finger('pointerdown', 200, 100, 1, { ...mouse, button: 2 });
    finger('pointermove', 300, 100, 1, mouse);
    near(sight(), 2, -250, -100);
    finger('pointerup', 300, 100, 1, mouse);
    finger('pointerdown', 200, 100, 1, mouse);
    finger('pointermove', 230, 100, 1, mouse);
    finger('pointermove', 400, 100, 1, { ...mouse, buttons: 0 });
    near(sight(), 2, -220, -100);
    expect(page.settled).toHaveBeenCalledTimes(1);
  });

  test('holds on to the plan once it slides, wherever it goes, and the page stays where it is', async () => {
    const { page, finger, other, captured, sight, zoomed } = await plan();
    await zoomed(2);
    finger('pointerdown', 200, 100);
    expect(captured).not.toHaveBeenCalled();
    finger('pointermove', 240, 100);
    expect(captured!.mock.calls).toEqual([[1]]);
    expect(other('touchmove')).toBe(true);
    // what it came down on is gone, or it is over something else
    finger('pointermove', 260, 100, 1, {}, document.body);
    finger('pointerup', 260, 100, 1, {}, document.body);
    near(sight(), 2, -190, -100);
    expect(page.settled).toHaveBeenCalledTimes(1);
  });
});

describe('while it moves', () => {
  test('only the transform changes: nothing is drawn anew, and what is on the plan goes along in its own size', async () => {
    const { page, finger, drawing } = await plan();
    const [one, two] = page.all('.point');
    const lines = page.all<SVGElement>('svg')[0]!;
    const drawn = page.drawn;
    const written = new Set<string>();
    for (const element of [drawing, one!, two!, lines]) {
      const style = element.style;
      const set = style.setProperty.bind(style);
      vi.spyOn(style, 'setProperty').mockImplementation((name, value) => { written.add(name); set(name, value); });
    }
    finger('pointerdown', 100, 50, 1);
    finger('pointerdown', 200, 50, 2);
    finger('pointermove', 50, 50, 1);
    finger('pointermove', 250, 50, 2);
    expect(seen(drawing)).toEqual([-150, -50, 2]);
    // from 100, 50 to 50, 50, and from 300, 150 to 450, 250
    expect([seen(one!), seen(two!), seen(lines)]).toEqual([[-50, 0], [150, 100], [-150, -50, 2]]);
    await page.updateComplete;
    expect([page.drawn, [...written], page.zoom.sight.zoom]).toEqual([drawn, ['transform'], 1]);
    expect([page.hasAttribute('data-own-swipe'), page.settled.mock.calls.length]).toEqual([false, 0]);
  });

  test('what stands beside a place on the plan keeps its distance to it, and so does the line between them', async () => {
    const { page, finger } = await plan({ beside: { x: 50, y: 60 } });
    const [point, label, line] = [page.all('.point')[1]!, page.all('.label')[0]!, page.all<SVGElement>('line')[0]!];
    // the second point is at 300, 150, and its label far to the left of it
    for (const [apart, zoom] of [[100, 2], [200, 4], [75, 1.5]] as const) {
      finger('pointerdown', 100, 50, 1);
      finger('pointerdown', 200, 50, 2);
      finger('pointermove', 150 - apart, 50, 1);
      finger('pointermove', 150 + apart, 50, 2);
      expect(seen(point)).toEqual([150 * (zoom - 1), 100 * (zoom - 1)]);
      expect([seen(label), seen(line)]).toEqual([seen(point), seen(point)]);
      finger('pointercancel', 0, 0, 1);
      finger('pointercancel', 0, 0, 2);
      page.zoom.fit(true);
      await page.updateComplete;
      expect([seen(label), seen(line)]).toEqual([[], []]);
    }
  });

  test('and once it is done everything has its own place again', async () => {
    const { page, finger, drawing, zoomed } = await plan();
    await zoomed(2);
    const drawn = page.drawn;
    finger('pointerdown', 200, 100);
    finger('pointermove', 240, 100);
    finger('pointerup', 240, 100);
    expect(page.settled).toHaveBeenCalledTimes(1);
    await page.updateComplete;
    expect([page.drawn, seen(drawing), page.all('.point').map(seen), seen(page.all('svg')[0]!)]).toEqual([drawn + 1, [-210, -100, 2], [[], []], []]);
    vi.advanceTimersByTime(5000);
    expect(page.settled).toHaveBeenCalledTimes(1);
  });

  test('a plan that only slides moves as one, with what stands beside it; once it is zoomed too everything goes by itself', async () => {
    const { page, finger, drawing, zoomed } = await plan({ held: true, beside: { x: 50, y: 60 } });
    await zoomed(2);
    const all = () => [page.all('.held')[0]!, drawing, ...page.all('.point'), page.all('.label')[0]!, page.all('line')[0]!].map(seen);
    const still = [-250, -100, 2];
    expect(all()).toEqual([[], still, [], [], [], []]);
    finger('pointerdown', 200, 100);
    finger('pointermove', 240, 90);
    expect(all()).toEqual([[40, -10], still, [], [], [40, -10], [40, -10]]);
    // drawn anew meanwhile
    page.requestUpdate();
    await page.updateComplete;
    finger('pointermove', 250, 90);
    expect(all()).toEqual([[50, -10], still, [], [], [50, -10], [50, -10]]);
    // the second finger zooms, and nothing jumps
    finger('pointerdown', 350, 90, 2);
    finger('pointermove', 450, 90, 2);
    const apart = all();
    expect([apart[0], apart[1]![2]]).toEqual([[], 4]);
    expect(apart.slice(2).every((one) => one.length === 2)).toBe(true);
    // and it stays that way until it lies still, also when it is as large as it was
    finger('pointermove', 350, 90, 2);
    expect(all()).toEqual([[], [-200, -110, 2], [50, -10], [50, -10], [50, -10], [50, -10]]);
    finger('pointerup', 350, 90, 2);
    finger('pointerup', 250, 90);
    await page.updateComplete;
    expect(all()).toEqual([[], [-200, -110, 2], [], [], [], []]);
    // the next movement can be as one again; a glide of it is one too
    page.zoom.showOn([[200, 100]]);
    expect([seen(page.all('.held')[0]!).length, page.all('.held')[0]!.style.getPropertyValue('transition') !== '', seen(page.all('.point')[0]!)]).toEqual([2, true, []]);
    vi.advanceTimersByTime(1000);
    await page.updateComplete;
    expect([page.all('.held')[0]!.style.getPropertyValue('transition'), all()[0]]).toEqual(['', []]);
  });

  test('something that is drawn anew meanwhile goes along too', async () => {
    const { page, finger, zoomed } = await plan();
    await zoomed(2);
    finger('pointerdown', 200, 100);
    finger('pointermove', 240, 100);
    page.points = [...page.points, [500, 200]];
    page.requestUpdate();
    await page.updateComplete;
    finger('pointermove', 250, 100);
    expect(page.all('.point').map(seen)).toEqual([[50, 0], [50, 0], [50, 0]]);
  });

  test('without a list of what goes along the first thing in the plan is the drawing', async () => {
    class Plain extends TestPlan {
      override readonly zoom = new PlanZoom(this, { fit: () => this.fitNow, slid: () => undefined, settled: () => undefined });
    }
    customElements.define('test-plain-plan', Plain);
    const { page, finger, drawing } = await plan({}, 'test-plain-plan');
    finger('pointerdown', 100, 50, 1);
    finger('pointerdown', 200, 50, 2);
    finger('pointermove', 0, 50, 1);
    expect([seen(drawing), page.all('.point').map(seen)]).toEqual([[-200, -50, 2], [[], []]]);
  });
});

describe('whose finger it is', () => {
  test('zoomed in it is that of the plan, and otherwise the page scrolls and swipes over it', async () => {
    const { page, stage, finger } = await plan();
    const now = (): [boolean, string] => [page.hasAttribute('data-own-swipe'), stage.style.getPropertyValue('touch-action')];
    expect(now()).toEqual([false, 'pan-y']);
    finger('pointerdown', 100, 50, 1);
    finger('pointerdown', 200, 50, 2);
    finger('pointermove', 300, 50, 2);
    finger('pointerup', 300, 50, 2);
    finger('pointerup', 100, 50, 1);
    expect(now()).toEqual([true, 'none']);
    page.zoom.fit();
    vi.advanceTimersByTime(200);
    expect(now()).toEqual([false, 'pan-y']);
  });

  test.each([
    ['is taken away', (s: Awaited<ReturnType<typeof plan>>) => s.finger('pointercancel', 0, 0, 1)],
    ['is taken from the plan', (s: Awaited<ReturnType<typeof plan>>) => s.stage.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 1, bubbles: true }))],
    ['is lifted in another window', () => window.dispatchEvent(new Event('blur'))],
    ['is lifted while the page is not to be seen', () => document.dispatchEvent(new Event('visibilitychange'))],
  ])('one that %s leaves nothing behind', async (_name, end) => {
    const s = await plan();
    await s.zoomed(2);
    s.finger('pointerdown', 200, 100);
    s.finger('pointermove', 240, 100);
    end(s);
    near(s.sight(), 2, -210, -100);
    expect(s.page.settled).toHaveBeenCalledTimes(1);
    s.finger('pointermove', 300, 100);
    s.finger('pointerup', 300, 100);
    near(s.sight(), 2, -210, -100);
    // and the next one is not taken for a second
    s.finger('pointerdown', 100, 100);
    s.finger('pointermove', 120, 100);
    s.finger('pointerup', 120, 100);
    near(s.sight(), 2, -190, -100);
  });

  test('one of which nobody told that it was lifted is forgotten when the next comes down', async () => {
    const { finger, sight, zoomed } = await plan();
    await zoomed(2);
    finger('pointerdown', 200, 100, 1);
    finger('pointerdown', 100, 100, 7, { isPrimary: true });
    finger('pointermove', 130, 100, 7);
    finger('pointerup', 130, 100, 7);
    near(sight(), 2, -220, -100);
  });

  test('nobody listens any more once the plan is gone, and again when it is back', async () => {
    const { page, stage, finger, sight, zoomed } = await plan();
    await zoomed(2);
    finger('pointerdown', 200, 100);
    page.remove();
    finger('pointermove', 240, 100, 1, {}, window);
    near(sight(), 2, -250, -100);
    document.body.append(page);
    finger('pointerdown', 200, 100, 1, { isPrimary: true });
    finger('pointermove', 240, 100);
    finger('pointerup', 240, 100);
    near(sight(), 2, -210, -100);
    page.stage = false;
    page.requestUpdate();
    await page.updateComplete;
    finger('pointerdown', 200, 100, 1, { isPrimary: true }, stage);
    finger('pointermove', 240, 100, 1, {}, stage);
    near(sight(), 2, -210, -100);
  });

  test('before the plan was measured there is nothing to move', async () => {
    const { page, finger } = await plan({ fitNow: null });
    finger('pointerdown', 100, 50, 1);
    finger('pointerdown', 200, 50, 2);
    finger('pointermove', 300, 50, 2);
    page.zoom.zoomBy(1);
    page.zoom.fit();
    page.zoom.showOn([[1, 1]]);
    vi.advanceTimersByTime(1000);
    expect([page.zoom.sight.zoom, page.settled.mock.calls.length]).toEqual([1, 0]);
  });
});

describe('the buttons', () => {
  const buttons = (page: TestPlan): HTMLButtonElement[] => page.all<HTMLButtonElement>('.zooms button');
  const off = (page: TestPlan): boolean[] => buttons(page).map((button) => button.getAttribute('aria-disabled') === 'true');

  test('go in steps, around the middle, and back', async () => {
    const { page, sight } = await plan();
    const steps: number[] = [];
    const press = (step: 1 | -1): void => { page.zoom.zoomBy(step); vi.advanceTimersByTime(200); steps.push(sight().zoom); };
    for (let i = 0; i < 5; i += 1) press(1);
    near(sight(), 4, -750, -300);
    for (let i = 0; i < 5; i += 1) press(-1);
    expect(steps).toEqual([1.5, 2, 3, 4, 4, 3, 2, 1.5, 1, 1]);
  });

  test('from between two steps go to the next one', async () => {
    const { page, finger, sight } = await plan();
    const pinch = (to: number): void => { finger('pointerdown', 100, 50, 1); finger('pointerdown', 200, 50, 2); finger('pointermove', 100 + 100 * to, 50, 2); finger('pointerup', 0, 0, 2); finger('pointerup', 0, 0, 1); };
    pinch(1.7);
    page.zoom.zoomBy(1);
    vi.advanceTimersByTime(200);
    expect(sight().zoom).toBe(2);
    pinch(1.2);
    page.zoom.zoomBy(-1);
    vi.advanceTimersByTime(200);
    expect(sight().zoom).toBe(2);
  });

  test('two quick ones are two steps, and are done once', async () => {
    const { page, sight, drawing } = await plan();
    page.zoom.zoomBy(1);
    vi.advanceTimersByTime(100);
    page.zoom.zoomBy(1);
    expect(seen(drawing)).toEqual([-250, -100, 2]);
    vi.advanceTimersByTime(199);
    expect([sight().zoom, page.settled.mock.calls.length]).toEqual([1, 0]);
    vi.advanceTimersByTime(1);
    expect([sight().zoom, page.settled.mock.calls.length]).toEqual([2, 1]);
  });

  test('have names, and one that can go no further says so and keeps the keyboard', async () => {
    const { page } = await plan();
    expect(buttons(page).map((button) => button.getAttribute('aria-label'))).toEqual(['Uitzoomen', 'Inzoomen', 'Passend']);
    expect(off(page)).toEqual([true, false, true]);
    const [out, into, whole] = buttons(page);
    into!.focus();
    for (let i = 0; i < 4; i += 1) {
      into!.click();
      vi.advanceTimersByTime(200);
      await page.updateComplete;
    }
    expect([off(page), page.zoom.sight.zoom, into!.disabled]).toEqual([[false, true, false], 4, false]);
    expect(page.renderRoot instanceof ShadowRoot && page.renderRoot.activeElement).toBe(into);
    page.settled.mockClear();
    into!.click();
    vi.advanceTimersByTime(1000);
    expect(page.settled).not.toHaveBeenCalled();
    out!.click();
    vi.advanceTimersByTime(200);
    expect(page.zoom.sight.zoom).toBe(3);
    whole!.click();
    vi.advanceTimersByTime(200);
    await page.updateComplete;
    expect([page.zoom.sight, off(page)]).toEqual([{ zoom: 1, dx: 0, dy: 0 }, [true, false, true]]);
  });
});

describe('going to a place', () => {
  test('glides there, and is done when it is there', async () => {
    const { page, sight, drawing, zoomed } = await plan();
    await zoomed(2);
    page.zoom.showOn([[200, 100]]);
    expect([seen(drawing), drawing.style.getPropertyValue('transition')]).toEqual([[0, 0, 2], 'transform var(--motion-effects)']);
    expect(page.all('.point').map((point) => point.style.getPropertyValue('transition'))).toEqual(['transform var(--motion-effects)', 'transform var(--motion-effects)']);
    near(sight(), 2, -250, -100);
    vi.advanceTimersByTime(200);
    // one place is slid to: it does not zoom out
    near(sight(), 2, 0, 0);
    expect([drawing.style.getPropertyValue('transition'), page.settled.mock.calls.length]).toEqual(['', 1]);
  });

  test('is there at once for who asked for less movement, and when that is asked for', async () => {
    still = true;
    const { page, sight, drawing } = await plan();
    page.zoom.zoomBy(1);
    expect([sight().zoom, page.settled.mock.calls.length, drawing.style.getPropertyValue('transition')]).toEqual([1.5, 1, '']);
    still = false;
    page.zoom.fit(true);
    expect([sight().zoom, page.settled.mock.calls.length]).toEqual([1, 2]);
  });

  test('zooms in until all of them can be touched apart, with their middle in the middle', async () => {
    const { page, sight } = await plan();
    const both: PlanPoint[] = [[480, 200], [520, 200]];
    page.zoom.showOn(both);
    vi.advanceTimersByTime(200);
    const [one, other] = both.map((point) => toScreen(point, page.fitNow!, sight()));
    expect(other!.x - one!.x).toBeGreaterThanOrEqual(48);
    expect(sight().zoom).toBeLessThan(2.5);
    expect((one!.x + other!.x) / 2).toBeCloseTo(250, 4);
  });

  test('zooms out no further than it has to for all of them to be in sight', async () => {
    const { page, sight, zoomed } = await plan();
    await zoomed(4);
    const far: PlanPoint[] = [[300, 200], [700, 200]];
    page.zoom.showOn(far);
    vi.advanceTimersByTime(200);
    for (const point of far) {
      const { x } = toScreen(point, page.fitNow!, sight());
      expect(x).toBeGreaterThan(23.99);
      expect(x).toBeLessThan(476.01);
    }
    expect(sight().zoom).toBeGreaterThan(2);
    expect(sight().zoom).toBeLessThan(4);
    // from the whole plan two that are apart already need nothing
    page.zoom.fit(true);
    page.zoom.showOn(far);
    vi.advanceTimersByTime(200);
    expect(sight().zoom).toBe(1);
  });

  test('says that it is there also when it was already, and does nothing without a place', async () => {
    const { page } = await plan();
    page.zoom.showOn([[500, 200]]);
    vi.advanceTimersByTime(200);
    expect(page.settled).toHaveBeenCalledTimes(1);
    page.zoom.showOn([]);
    vi.advanceTimersByTime(200);
    expect(page.settled).toHaveBeenCalledTimes(1);
  });

  test('stops for a finger: the plan is where it was going at once', async () => {
    const { page, finger, sight } = await plan();
    page.zoom.zoomBy(1);
    vi.advanceTimersByTime(50);
    finger('pointerdown', 200, 100);
    expect([sight().zoom, page.settled.mock.calls.length]).toEqual([1.5, 1]);
    finger('pointermove', 220, 100);
    finger('pointerup', 220, 100);
    near(sight(), 1.5, -105, -50);
    vi.advanceTimersByTime(1000);
    expect(page.settled).toHaveBeenCalledTimes(2);
  });
});

describe('another size', () => {
  test('keeps what is in the middle there, as far zoomed in', async () => {
    const { page, sight, drawing, zoomed } = await plan();
    await zoomed(2);
    page.zoom.showOn([[300, 200]]);
    vi.advanceTimersByTime(200);
    near(sight(), 2, -50, -100);
    page.fitNow = fitIn(800);
    page.requestUpdate();
    await page.updateComplete;
    near(sight(), 2, -80, -160);
    expect(seen(drawing)).toEqual([-80, -160, 2]);
    // on its side
    page.fitNow = fitIn(200, true);
    page.requestUpdate();
    await page.updateComplete;
    const at = toScreen([300, 200], page.fitNow, sight());
    expect([at.x, at.y]).toEqual([100, 250]);
  });

  test('of another floor begins whole', async () => {
    const { page, sight, zoomed } = await plan();
    await zoomed(2);
    page.fitNow = fitOf({ w: 1000, h: 700 }, { w: 500, h: 4000 }, false);
    page.requestUpdate();
    await page.updateComplete;
    expect([sight(), page.hasAttribute('data-own-swipe')]).toEqual([{ zoom: 1, dx: 0, dy: 0 }, false]);
  });
});
