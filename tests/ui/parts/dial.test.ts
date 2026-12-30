// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest';
import { arcPath, fractionAt, knobAt, onRing } from '../../../src/ui/model/dial-math';
import { SLIDER_SEND_MS } from '../../../src/ui/model/slider-math';
import '../../../src/ui/parts/dial';
import { TAP_MOVE_PX, TAP_MS, type MhDial } from '../../../src/ui/parts/dial';
import { observeHoldDim } from '../../../src/ui/parts/hold-dim';
import { letGoIn } from '../../../src/ui/parts/let-go';
import { observeLongPress } from '../../../src/ui/parts/long-press';
import { startsOwnSwipe } from '../../../src/ui/parts/swipe-boards';
import { themePixels } from '../../../src/ui/theme-pixels';
import { inside, key, mount, record, settle } from '../../helpers/mount';

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); document.body.replaceChildren(); });

const TRACK = themePixels('dial-track');
const [LEFT, TOP] = [100, 300];
type Dial = MhDial & { updateComplete: Promise<unknown> };

/** A dial that stands somewhere on the page, as large as it is made, or shown at another size. */
async function dial(props: Record<string, unknown> = {}, by = 1): Promise<Dial> {
  const own = await mount<Dial>('mh-dial', { fraction: 0.5, label: 'Helderheid Plafond', valueText: '50%', ...props });
  const size = themePixels(`dial-size-${own.size}`) * by;
  inside(own, '.dial').getBoundingClientRect = () => new DOMRect(LEFT, TOP, size, size);
  return own;
}
const sizeOf = (own: Dial): number => themePixels(`dial-size-${own.size}`);
/** Where a fraction is on the page. */
const at = (own: Dial, fraction: number, by = 1): [x: number, y: number] => {
  const { x, y } = knobAt(fraction, sizeOf(own), TRACK);
  return [LEFT + x * by, TOP + y * by];
};
const pointer = (target: Element, type: string, [clientX, clientY]: [number, number], init: PointerEventInit = {}): PointerEvent => {
  const event = new PointerEvent(type, { clientX, clientY, pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true, composed: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};
const knob = (own: Dial): HTMLElement => inside(own, '.knob');
const line = (own: Dial): Element => inside<Element>(own, '.touch');
const sent = (own: Dial): [string, number][] => {
  const all: [string, number][] = [];
  for (const type of ['slide', 'commit']) own.addEventListener(type, (event) => all.push([type, (event as CustomEvent<{ fraction: number }>).detail.fraction]));
  return all;
};

describe('turning it', () => {
  test('begins on the knob, tells where it is on the way and once where it is let go', async () => {
    vi.useFakeTimers();
    const own = await dial();
    const all = sent(own);
    pointer(knob(own), 'pointerdown', at(own, 0.5));
    expect(all).toEqual([]);
    pointer(knob(own), 'pointermove', at(own, 0.6));
    expect(all).toEqual([['slide', 0.6]]);
    for (const fraction of [0.65, 0.7, 0.75]) pointer(knob(own), 'pointermove', at(own, fraction));
    expect(all).toHaveLength(1);
    vi.advanceTimersByTime(SLIDER_SEND_MS);
    expect(all).toEqual([['slide', 0.6], ['slide', 0.75]]);
    pointer(knob(own), 'pointermove', at(own, 0.8));
    pointer(knob(own), 'pointerup', at(own, 0.8));
    pointer(knob(own), 'lostpointercapture', at(own, 0.8));
    vi.advanceTimersByTime(SLIDER_SEND_MS * 5);
    expect(all).toEqual([['slide', 0.6], ['slide', 0.75], ['commit', 0.8]]);
    expect(own.fraction).toBe(0.8);
  });

  test('takes the knob along from where the finger has it, and not to the finger', async () => {
    const own = await dial();
    const all = sent(own);
    const [x, y] = at(own, 0.5);
    pointer(knob(own), 'pointerdown', [x + 14, y + 9]);
    pointer(knob(own), 'pointermove', [x + 14, y + 9]);
    expect(all).toEqual([]);
    const [toX, toY] = at(own, 0.7);
    pointer(knob(own), 'pointermove', [toX + 14, toY + 9]);
    pointer(knob(own), 'pointerup', [toX + 14, toY + 9]);
    expect(all).toEqual([['slide', 0.7], ['commit', 0.7]]);
  });

  test('a finger that only lies on the knob sends nothing', async () => {
    const own = await dial();
    const all = sent(own);
    pointer(knob(own), 'pointerdown', at(own, 0.5));
    pointer(knob(own), 'pointerup', at(own, 0.5));
    expect(all).toEqual([]);
    expect(own.dragging).toBe(false);
  });

  test('nor does one that trembles there', async () => {
    const own = await dial({ dimmed: true });
    const all = sent(own);
    const [x, y] = at(own, 0.5);
    pointer(knob(own), 'pointerdown', [x, y]);
    for (const by of [1, -2, 5]) pointer(knob(own), 'pointermove', [x + by, y]);
    pointer(knob(own), 'pointerup', [x + 5, y]);
    expect(all).toEqual([]);
  });

  test('goes in its own steps', async () => {
    const own = await dial({ step: 0.25, fraction: 0.25 });
    const all = sent(own);
    pointer(knob(own), 'pointerdown', at(own, 0.25));
    pointer(knob(own), 'pointermove', at(own, 0.6));
    pointer(knob(own), 'pointerup', at(own, 0.6));
    expect(all).toEqual([['slide', 0.5], ['commit', 0.5]]);
  });

  test('never jumps over the opening: full stays full, and a little back is a little less', async () => {
    const own = await dial({ fraction: 0.95 });
    pointer(knob(own), 'pointerdown', at(own, 0.95));
    const size = sizeOf(own);
    const seen: number[] = [];
    for (let degrees = 125; degrees <= 235; degrees += 5) {
      const angle = (degrees * Math.PI) / 180;
      pointer(knob(own), 'pointermove', [LEFT + size / 2 + (size / 2) * Math.sin(angle), TOP + size / 2 - (size / 2) * Math.cos(angle)]);
      seen.push(own.held!);
    }
    expect(Math.min(...seen)).toBeGreaterThan(0.9);
    expect(seen.at(-1)).toBe(1);
    pointer(knob(own), 'pointermove', at(own, 0.9));
    pointer(knob(own), 'pointerup', at(own, 0.9));
    expect(own.fraction).toBe(0.9);
  });

  test.each(['pointercancel', 'lostpointercapture'])('taken away from the finger (%s) it is where it was, also on the device, and nothing is settled', async (type) => {
    vi.useFakeTimers();
    const own = await dial();
    const all = sent(own);
    pointer(knob(own), 'pointerdown', at(own, 0.5));
    pointer(knob(own), type, at(own, 0.5));
    vi.advanceTimersByTime(SLIDER_SEND_MS);
    expect([all, own.dragging]).toEqual([[], false]);
    pointer(knob(own), 'pointerdown', at(own, 0.5));
    for (const fraction of [0.7, 0.8]) pointer(knob(own), 'pointermove', at(own, fraction));
    pointer(knob(own), type, at(own, 0.8));
    await settle(own);
    expect([own.fraction, knob(own).getAttribute('aria-valuenow'), own.dragging]).toEqual([0.5, '50', false]);
    pointer(knob(own), 'pointermove', at(own, 0.9));
    pointer(knob(own), 'pointerup', at(own, 0.9));
    vi.advanceTimersByTime(SLIDER_SEND_MS * 5);
    // what went along with the finger goes back, as soon as something may be sent again
    expect(all).toEqual([['slide', 0.7], ['slide', 0.5]]);
  });

  test('back is where it was when the finger came, also when the device told meanwhile what it was sent', async () => {
    vi.useFakeTimers();
    const own = await dial();
    const all = sent(own);
    pointer(knob(own), 'pointerdown', at(own, 0.5));
    pointer(knob(own), 'pointermove', at(own, 0.7));
    own.fraction = 0.7;
    await settle(own);
    pointer(knob(own), 'pointercancel', at(own, 0.7));
    expect(own.fraction).toBe(0.5);
    vi.advanceTimersByTime(SLIDER_SEND_MS);
    expect(all).toEqual([['slide', 0.7], ['slide', 0.5]]);
  });

  test('a finger that only lies there undoes nothing that somebody else does meanwhile', async () => {
    const own = await dial();
    const all = sent(own);
    for (const [type, fraction] of [['pointerup', 0.9], ['pointercancel', 0.2]] as const) {
      pointer(knob(own), 'pointerdown', at(own, own.fraction));
      own.fraction = fraction;
      pointer(knob(own), type, at(own, 0.5));
      expect([type, own.fraction, all]).toEqual([type, fraction, []]);
    }
  });

  test('a value from outside does not move the knob meanwhile', async () => {
    const own = await dial();
    pointer(knob(own), 'pointerdown', at(own, 0.5));
    pointer(knob(own), 'pointermove', at(own, 0.7));
    own.fraction = 0.1;
    await settle(own);
    expect(knob(own).getAttribute('aria-valuenow')).toBe('70');
    pointer(knob(own), 'pointerup', at(own, 0.7));
    own.fraction = 0.1;
    await settle(own);
    expect(knob(own).getAttribute('aria-valuenow')).toBe('10');
  });

  test('another finger, and any button of a mouse but the first, does nothing', async () => {
    const own = await dial();
    const all = sent(own);
    pointer(knob(own), 'pointerdown', at(own, 0.5), { pointerType: 'mouse', button: 2 });
    pointer(knob(own), 'pointermove', at(own, 0.7), { pointerType: 'mouse' });
    expect(all).toEqual([]);
    pointer(knob(own), 'pointerdown', at(own, 0.5));
    pointer(knob(own), 'pointerdown', at(own, 0.5), { pointerId: 2, isPrimary: false });
    pointer(knob(own), 'pointermove', at(own, 0.9), { pointerId: 2, isPrimary: false });
    pointer(knob(own), 'pointerup', at(own, 0.9), { pointerId: 2, isPrimary: false });
    expect(all).toEqual([]);
    pointer(knob(own), 'pointermove', at(own, 0.6));
    pointer(knob(own), 'pointerup', at(own, 0.6));
    expect(all).toEqual([['slide', 0.6], ['commit', 0.6]]);
  });

  test('stands where it is shown, however large that is', async () => {
    const own = await dial({}, 0.5);
    const all = sent(own);
    pointer(knob(own), 'pointerdown', at(own, 0.5, 0.5));
    pointer(knob(own), 'pointermove', at(own, 0.25, 0.5));
    pointer(knob(own), 'pointerup', at(own, 0.25, 0.5));
    expect(all.at(-1)).toEqual(['commit', 0.25]);
  });

  test('what goes away with it lets go: nothing is sent any more', async () => {
    const own = await dial();
    const all = sent(own);
    pointer(knob(own), 'pointerdown', at(own, 0.5));
    pointer(knob(own), 'pointermove', at(own, 0.7));
    letGoIn(document);
    expect([own.dragging, own.held]).toEqual([false, null]);
    pointer(knob(own), 'pointerup', at(own, 0.7));
    expect(all).toEqual([['slide', 0.7]]);
    pointer(knob(own), 'pointerdown', at(own, 0.5));
    pointer(knob(own), 'pointermove', at(own, 0.2));
    own.remove();
    expect([own.dragging, own.held]).toEqual([false, null]);
  });
});

describe('a tap on the ring', () => {
  const tap = async (own: Dial, fraction: number, { ms = 100, by = 0, end = 'pointerup' } = {}): Promise<void> => {
    const now = vi.spyOn(Date, 'now');
    const [x, y] = at(own, fraction);
    now.mockReturnValue(1000);
    pointer(line(own), 'pointerdown', [x, y]);
    now.mockReturnValue(1000 + ms);
    if (by > 0) pointer(line(own), 'pointermove', [x + by, y]);
    pointer(line(own), end, [x, y]);
    now.mockRestore();
  };

  test('puts it there, wherever it was', async () => {
    const own = await dial({ fraction: 1 });
    const all = sent(own);
    await tap(own, 0.05);
    expect(all).toEqual([['commit', 0.05]]);
    expect(own.fraction).toBe(0.05);
    await tap(own, 0.95);
    expect(all.at(-1)).toEqual(['commit', 0.95]);
  });

  test('not when it lies there for longer, moves, or is taken for scrolling', async () => {
    const own = await dial();
    const all = sent(own);
    await tap(own, 0.2, { ms: TAP_MS });
    await tap(own, 0.2, { by: TAP_MOVE_PX });
    await tap(own, 0.2, { end: 'pointercancel' });
    expect(all).toEqual([]);
    expect([TAP_MS, TAP_MOVE_PX]).toEqual([500, 10]);
    await tap(own, 0.2, { ms: TAP_MS - 1, by: TAP_MOVE_PX - 1 });
    expect(all).toEqual([['commit', 0.2]]);
  });

  test('nor with two fingers, or the finger that stopped the page', async () => {
    const own = await dial();
    const all = sent(own);
    pointer(line(own), 'pointerdown', at(own, 0.2));
    pointer(line(own), 'pointerdown', at(own, 0.8), { pointerId: 2, isPrimary: false });
    pointer(line(own), 'pointerup', at(own, 0.2));
    pointer(line(own), 'pointerup', at(own, 0.8), { pointerId: 2, isPrimary: false });
    expect(all).toEqual([]);
    window.dispatchEvent(new Event('scroll'));
    pointer(line(own), 'pointerdown', at(own, 0.2));
    pointer(line(own), 'pointerup', at(own, 0.2));
    expect(all).toEqual([]);
  });

  test('is where a finger meets the line, and leaves the middle alone', async () => {
    for (const size of ['s', 'm', 'l', 'xl'] as const) {
      const own = await dial({ size });
      const [square, path] = [sizeOf(own), line(own)];
      // the band that the browser touches, as it is drawn: around the middle, so far in and so far out
      const radius = Number(/A(\S+) /.exec(path.getAttribute('d')!)![1]);
      const half = Number(path.getAttribute('stroke-width')) / 2;
      expect([size, radius + half]).toEqual([size, (square - TRACK) / 2 + themePixels('target-min') / 2]);
      expect([size, radius - half]).toEqual([size, Math.max((square - TRACK) / 2 - themePixels('target-min') / 2, square / 4)]);
      for (const far of [radius - half + 0.01, radius + half - 0.01]) expect([size, far, onRing(square / 2, square / 2 - far, square, TRACK)]).toEqual([size, far, true]);
      own.remove();
    }
  });
});

describe('the middle and what is around it', () => {
  test('a tap in the middle is not for the dial, and nothing there holds it', async () => {
    const own = await dial();
    own.append(document.createElement('span'));
    const all = sent(own);
    const reached = vi.fn();
    document.body.addEventListener('pointerdown', reached, { once: true });
    pointer(own.firstElementChild!, 'pointerdown', [LEFT + 36, TOP + 36]);
    pointer(own.firstElementChild!, 'pointerup', [LEFT + 36, TOP + 36]);
    expect(reached).toHaveBeenCalledTimes(1);
    expect(all).toEqual([]);
  });

  test('a finger on the line or on the knob begins no holding, no dimming and no tap of the tile', async () => {
    vi.useFakeTimers();
    const own = await dial();
    const tile = document.createElement('div');
    tile.append(own);
    document.body.append(tile);
    const heard = { long: vi.fn(), dim: vi.fn(), open: vi.fn(), click: vi.fn(), menu: vi.fn() };
    const stops = [observeLongPress(tile, heard.long), observeHoldDim(tile, { enabled: () => true, canDim: () => true, start: heard.dim, move: () => {}, end: () => {}, open: heard.open })];
    tile.addEventListener('click', heard.click);
    tile.addEventListener('contextmenu', heard.menu);
    for (const part of [knob(own), line(own)]) {
      pointer(part, 'pointerdown', at(own, 0.5));
      const menu = new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true });
      part.dispatchEvent(menu);
      expect(menu.defaultPrevented).toBe(true);
      vi.advanceTimersByTime(2000);
      pointer(part, 'pointerup', at(own, 0.5));
      part.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    }
    for (const [name, spy] of Object.entries(heard)) expect([name, spy.mock.calls.length]).toEqual([name, 0]);
    // a right click of a mouse is for the tile
    knob(own).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true }));
    expect(heard.menu).toHaveBeenCalledTimes(1);
    for (const stop of stops) stop();
  });

  test('a finger on it never swipes to another dashboard', async () => {
    const own = await dial();
    for (const part of [knob(own), line(own)]) {
      let swipes: boolean | null = null;
      window.addEventListener('pointermove', (event) => { swipes = startsOwnSwipe(event.composedPath(), document.body); }, { once: true });
      pointer(part, 'pointermove', at(own, 0.5));
      expect(swipes).toBe(true);
    }
  });
});

describe('what else is touched around it', () => {
  /** Whether a point is left in a drawing of areas, of which the later ones are taken out of the first. */
  const left = (path: string, x: number, y: number): boolean => path.split('Z').filter((one) => one.trim() !== '').reduce((is, one) => {
    const points = [...one.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(([, a, b]) => [Number(a), Number(b)] as const);
    const crossed = points.filter(([ax, ay], at) => { const [bx, by] = points[(at + 1) % points.length]!; return ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax); });
    return crossed.length % 2 === 1 ? !is : is;
  }, false);
  const within = (x: number, y: number, box: { left: number; top: number; width: number; height: number }): boolean => x > box.left && x < box.left + box.width && y > box.top && y < box.top + box.height;
  const TARGET = themePixels('target-min');

  test.each([['s', 1], ['m', 1], ['l', 1], ['xl', 1], ['l', 0.75]] as const)('is never under its knob or its line, wherever the knob is; of the rest nothing is lost: size %s, shown %s times as large', async (size, by) => {
    const side = themePixels(`dial-size-${size}`) * by;
    // one above it, one to the right with some room, and one at a corner
    const taken = [{ left: 0, top: -48, width: 52, height: 48 }, { left: side + 4, top: 0, width: 120, height: side }, { left: -60, top: side + 1, width: 52, height: 48 }];
    const own = await dial({ size, room: { side, taken } });
    for (const fraction of [0, 0.13, 0.35, 0.5, 0.71, 1]) {
      own.fraction = fraction;
      await settle(own);
      const written = /^path\(evenodd, ?["'](.+)["']\)$/.exec(knob(own).style.getPropertyValue('clip-path'))?.[1] ?? '';
      const angle = (fraction - 0.5) * 1.5 * Math.PI;
      // the middle of what is touched of the knob, before it is turned round the middle of the dial
      const middle = Math.min(TRACK / 2, side / 4 - TARGET / 2) - side / 2;
      const found = { over: 0, lost: 0, some: 0 };
      for (let u = 0.7; u < TARGET; u += 2.9) for (let v = 0.7; v < TARGET; v += 2.9) {
        const [across, down] = [u - TARGET / 2, middle + v - TARGET / 2];
        const [x, y] = [side / 2 + across * Math.cos(angle) - down * Math.sin(angle), side / 2 + across * Math.sin(angle) + down * Math.cos(angle)];
        const [touched, there] = [left(written, u, v), taken.some((box) => within(x, y, box))];
        found.some += 1;
        found.over += Number(touched && there);
        found.lost += Number(!touched && !there);
      }
      expect([size, fraction, found]).toEqual([size, fraction, { over: 0, lost: 0, some: 289 }]);
    }
    // the line is touched in the points it is drawn in
    const [shape] = [...own.shadowRoot!.querySelectorAll('clipPath path')];
    const id = shape!.parentElement!.id;
    expect([line(own).getAttribute('clip-path'), shape!.getAttribute('clip-rule')]).toEqual([`url(#${id})`, 'evenodd']);
    const points = shape!.getAttribute('d')!;
    for (const [x, y, free] of [[side / 2, 6, true], [26, -5, false], [side + 2, 10, true], [side + 6, 10, false], [-20, side + 9, false], [side / 2, side + 9, true]] as const) expect([x, y, left(points, x / by, y / by)]).toEqual([x, y, free]);
  });

  test('with nothing near it, it is touched all the way round', async () => {
    const own = await dial();
    expect([knob(own).style.getPropertyValue('clip-path'), line(own).hasAttribute('clip-path'), own.shadowRoot!.querySelector('clipPath')]).toEqual(['', false, null]);
    own.room = { side: 72, taken: [{ left: 80, top: 0, width: 48, height: 48 }] };
    await settle(own);
    expect(knob(own).style.getPropertyValue('clip-path')).not.toBe('');
    own.room = null;
    await settle(own);
    expect([knob(own).style.getPropertyValue('clip-path'), line(own).hasAttribute('clip-path')]).toEqual(['', false]);
  });

  test('the same said again draws nothing', async () => {
    const own = await dial({ room: { side: 72, taken: [{ left: 80, top: 0, width: 48, height: 48 }] } });
    own.room = { side: 72, taken: [{ left: 80, top: 0, width: 48, height: 48 }] };
    expect(own.isUpdatePending).toBe(false);
  });
});

describe('for the keyboard and a screen reader', () => {
  test('it is one slider, with what it is called and what it says', async () => {
    const own = await dial({ fraction: 0.8, valueText: '80%' });
    const sliders = [...own.shadowRoot!.querySelectorAll('[role]')];
    expect(sliders).toHaveLength(1);
    const names = ['role', 'aria-label', 'aria-valuemin', 'aria-valuemax', 'aria-valuenow', 'aria-valuetext', 'aria-orientation', 'aria-disabled', 'tabindex'];
    expect(names.map((name) => sliders[0]!.getAttribute(name))).toEqual(['slider', 'Helderheid Plafond', '0', '100', '80', '80%', 'horizontal', 'false', '0']);
    expect(own.shadowRoot!.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
  });

  test('arrows go one step, with Shift and with Page Up and Down ten, Home and End to the ends', async () => {
    vi.useFakeTimers();
    const own = await dial();
    const commits = record<{ fraction: number }>(own, 'commit');
    for (const [name, init] of [['ArrowRight', {}], ['ArrowUp', { shiftKey: true }], ['ArrowLeft', {}], ['ArrowDown', {}], ['PageUp', {}], ['PageDown', {}], ['Home', {}], ['End', {}]] as const) {
      expect(key(knob(own), name, init).defaultPrevented).toBe(true);
      vi.advanceTimersByTime(SLIDER_SEND_MS);
      await settle(own);
    }
    expect(commits.map(({ fraction }) => fraction)).toEqual([0.51, 0.61, 0.6, 0.59, 0.69, 0.59, 0, 1]);
    expect(key(knob(own), 'Tab').defaultPrevented).toBe(false);
  });

  test('a run of keys sends as turning does, and once more where it ends', async () => {
    vi.useFakeTimers();
    const own = await dial();
    const all = sent(own);
    for (let at = 0; at < 5; at += 1) { key(knob(own), 'ArrowRight'); own.fraction = 0.5; await settle(own); vi.advanceTimersByTime(20); }
    expect(all).toEqual([['slide', 0.51]]);
    expect(knob(own).getAttribute('aria-valuenow')).toBe('55');
    vi.advanceTimersByTime(SLIDER_SEND_MS);
    expect(all).toEqual([['slide', 0.51], ['commit', 0.55]]);
  });

  test('switched off it can be neither turned, tapped nor reached', async () => {
    const own = await dial({ disabled: true });
    const all = sent(own);
    key(knob(own), 'ArrowRight');
    for (const part of [knob(own), line(own)]) for (const type of ['pointerdown', 'pointermove', 'pointerup']) pointer(part, type, at(own, type === 'pointerdown' ? 0.5 : 0.52));
    expect(all).toEqual([]);
    expect([knob(own).getAttribute('aria-disabled'), knob(own).getAttribute('tabindex')]).toEqual(['true', '-1']);
  });
});

describe('what is drawn', () => {
  const paths = (own: Dial) => [...own.shadowRoot!.querySelectorAll('path')].map((path) => [path.getAttribute('class'), path.getAttribute('d')]);

  test('the line, the part of it that is filled and the knob at its end', async () => {
    const own = await dial({ fraction: 0.25, size: 'l' });
    const size = sizeOf(own);
    expect(own.shadowRoot!.querySelector('svg')!.getAttribute('viewBox')).toBe(`0 0 ${size} ${size}`);
    expect(paths(own).slice(0, 2)).toEqual([['rest', arcPath(0, 1, size, TRACK)], ['fill', arcPath(0, 0.25, size, TRACK)]]);
    // turned round the middle from its place at the top: a quarter of the way is an eighth of a turn before that
    const turned = (): number => Number(/^rotate\((\S+)rad\)$/.exec(inside(own, '.turn').style.transform)![1]);
    for (const fraction of [0.25, 0, 0.5, 1]) {
      own.fraction = fraction;
      await settle(own);
      expect(turned()).toBeCloseTo((fraction - 0.5) * 1.5 * Math.PI, 5);
      const { x, y } = knobAt(fraction, size, TRACK);
      expect(fractionAt(x, y, size, 0.5)).toBeCloseTo(fraction, 9);
    }
  });

  test('of a lamp that is off only where it will be, until somebody turns it', async () => {
    const own = await dial({ fraction: 0.9, dimmed: true });
    expect(paths(own).find(([name]) => name === 'fill')).toEqual(['fill', '']);
    expect(knob(own).getAttribute('aria-valuenow')).toBe('90');
    pointer(knob(own), 'pointerdown', at(own, 0.9));
    pointer(knob(own), 'pointermove', at(own, 0.8));
    await settle(own);
    expect(paths(own).find(([name]) => name === 'fill')![1]).toBe(arcPath(0, 0.8, sizeOf(own), TRACK));
  });

  test('a ring is only that: nothing to touch, to reach or to read out, with room for something in it', async () => {
    const own = await mount<Dial>('mh-dial', { variant: 'ring', size: 'l', fraction: 0.4 });
    const size = themePixels('dial-size-l');
    const track = themePixels('ring-stroke');
    expect(paths(own)).toEqual([['rest', arcPath(0, 1, size, track)], ['fill', arcPath(0, 0.4, size, track)]]);
    expect(own.shadowRoot!.querySelectorAll('.knob, .touch, [role], [tabindex], [data-own-swipe]')).toHaveLength(0);
    expect(own.shadowRoot!.querySelector('slot')).not.toBeNull();
    const all = sent(own);
    const reached = vi.fn();
    document.body.addEventListener('pointerdown', reached, { once: true });
    pointer(inside(own, '.dial'), 'pointerdown', [10, 10]);
    expect([all, reached.mock.calls.length]).toEqual([[], 1]);
  });

  test('the knob glides to a value that comes in, and jumps under a finger and for whom motion is too much', async () => {
    const { MhDial } = await import('../../../src/ui/parts/dial');
    const css = [MhDial.styles].flat(9).map(String).join('\n');
    expect(/\.turn \{[^}]*transition: transform var\(--motion-effects\)/.test(css)).toBe(true);
    expect(/:host\(\[dragging\]\) \.turn \{ transition: none; \}/.test(css)).toBe(true);
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after \{ transition: none !important/);
    // the line lets the page scroll, the knob does not
    expect(css).toMatch(/\.touch \{[^}]*pointer-events: stroke;[^}]*touch-action: pan-y pinch-zoom/);
    expect(css).toMatch(/^\s*\.knob \{[^}]*pointer-events: auto; touch-action: none/m);
    expect(css).toMatch(/:host \{[^}]*pointer-events: none/);
  });
});
