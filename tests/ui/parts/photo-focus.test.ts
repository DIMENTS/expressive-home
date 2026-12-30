// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createTranslate } from '../../../src/i18n';
import type { Focus } from '../../../src/layout/types';
import { cropOf } from '../../../src/ui/model/photo-math';
import type { MhPhoto } from '../../../src/ui/parts/photo';
import { MhPhotoFocus } from '../../../src/ui/parts/photo-focus';
import { inside, key, mount, record, settle } from '../../helpers/mount';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); });

const LAKE = { width: 1600, height: 800 };
const PHONE = { width: 400, height: 800 };

async function focus(props: Partial<MhPhotoFocus> = {}) {
  const element = await mount<MhPhotoFocus>('mh-photo-focus', { src: '/api/file/1', photo: LAKE, frame: PHONE, value: [50, 50], ...props });
  const area = inside(element, '[role="slider"]');
  // a photo of 400 by 200 on the page, away from its corner
  vi.spyOn(area, 'getBoundingClientRect').mockReturnValue({ left: 100, top: 300, width: 400, height: 200 } as DOMRect);
  const point = (type: string, x: number, y: number, init: PointerEventInit = {}, at: Element = area): PointerEvent => {
    const event = new PointerEvent(type, { clientX: 100 + x, clientY: 300 + y, pointerId: 1, isPrimary: true, button: 0, pointerType: 'mouse', bubbles: true, composed: true, cancelable: true, ...init });
    at.dispatchEvent(event);
    return event;
  };
  return {
    element, area, point, ring: inside(element, '.ring'), says: () => area.getAttribute('aria-valuetext'), placed: (name: string) => element.style.getPropertyValue(name),
    frame: () => element.shadowRoot!.querySelector('.frame'), slides: record<{ value: Focus }>(element, 'slide'), commits: record<{ value: Focus }>(element, 'commit'),
  };
}

test('it says what it is and where it stands, in both languages', async () => {
  const s = await focus({ value: [40, 65] });
  expect([s.area.getAttribute('aria-label'), s.says(), s.area.getAttribute('aria-valuenow'), s.area.tabIndex]).toEqual(['Wat in beeld blijft', '40% van links, 65% van boven', '40', 0]);
  expect([s.placed('--_x'), s.placed('--_y')]).toEqual(['40%', '65%']);
  s.element.t = createTranslate('en');
  await settle(s.element);
  expect([s.area.getAttribute('aria-label'), s.says()]).toEqual([createTranslate('en')('backdrop.focusLabel'), createTranslate('en')('backdrop.focusAt', { x: 40, y: 65 })]);
});

test('the whole photo is there, in its own shape, so that every part of it can be pointed at', async () => {
  const s = await focus();
  const photo = inside<MhPhoto>(s.element, 'mh-photo');
  expect([photo.src, photo.fit, s.placed('--_ratio')]).toEqual(['/api/file/1', 'cover', '2']);
  // of a size nobody knows there is nothing to say about what a narrow screen shows
  const unknown = await focus({ photo: { width: 0, height: 0 } });
  expect([unknown.placed('--_ratio'), unknown.frame()]).toEqual(['1.5', null]);
});

test('the arrows move it five at a time and stop at the edge; Home and End go all the way to the left and right, Page Up and Page Down up and down', async () => {
  const s = await focus();
  const after = async (...names: string[]) => {
    for (const name of names) expect(key(s.area, name).defaultPrevented).toBe(true);
    await settle(s.element);
    return s.commits.at(-1)!.value;
  };
  expect(await after('ArrowRight')).toEqual([55, 50]);
  expect(await after('ArrowDown', 'ArrowDown')).toEqual([55, 60]);
  expect(await after('ArrowLeft', 'ArrowUp')).toEqual([50, 55]);
  expect(await after('End')).toEqual([100, 55]);
  expect(await after('ArrowRight')).toEqual([100, 55]);
  expect(await after('Home')).toEqual([0, 55]);
  expect(await after('PageUp')).toEqual([0, 0]);
  expect(await after('ArrowUp')).toEqual([0, 0]);
  expect(await after('PageDown')).toEqual([0, 100]);
  expect(s.says()).toBe('0% van links, 100% van boven');
  // what changes nothing is not told, and the other keys are left alone
  expect(s.commits).toHaveLength(9);
  expect(key(s.area, 'Tab').defaultPrevented).toBe(false);
  expect(key(s.area, 'ArrowLeft', { ctrlKey: true }).defaultPrevented).toBe(false);
});

test('a tap of a finger puts it there; a finger that scrolls past does not', async () => {
  const s = await focus();
  const finger = { pointerType: 'touch' };
  s.point('pointerdown', 100, 50, finger);
  s.point('pointermove', 100, 90, finger);
  s.point('pointercancel', 100, 90, finger);
  expect([s.slides, s.commits]).toEqual([[], []]);
  s.point('pointerdown', 100, 50, finger);
  s.point('pointerup', 100, 50, finger);
  s.point('click', 100, 50, finger);
  expect(s.commits).toEqual([{ value: [25, 25] }]);
  await settle(s.element);
  expect(s.says()).toBe('25% van links, 25% van boven');
});

test('a mouse puts it there at once and takes it along, not off the photo; its click after that does nothing more', async () => {
  const s = await focus();
  s.point('pointerdown', 40, 20);
  await settle(s.element);
  expect([s.says(), s.slides]).toEqual(['10% van links, 10% van boven', [{ value: [10, 10] }]]);
  s.point('pointermove', 200, 40);
  s.point('pointermove', 900, 60);
  await settle(s.element);
  expect(s.says()).toBe('100% van links, 30% van boven');
  // on the way it is told now and then, and once at the end
  vi.advanceTimersByTime(1000);
  expect(s.slides.at(-1)).toEqual({ value: [100, 30] });
  s.point('pointerup', 300, 100);
  s.point('click', 300, 100);
  expect(s.commits).toEqual([{ value: [75, 50] }]);
  const told = s.slides.length;
  s.point('pointermove', 10, 10);
  vi.advanceTimersByTime(1000);
  expect(s.slides).toHaveLength(told);
});

test('the ring is taken along by a finger too, from where it was held', async () => {
  const s = await focus();
  const finger = { pointerType: 'touch' };
  // the ring is at 200, 100: held a little beside its middle it does not jump
  s.point('pointerdown', 210, 104, finger, s.ring);
  expect([s.slides, s.commits]).toEqual([[], []]);
  s.point('pointermove', 250, 144, finger, s.ring);
  s.point('pointerup', 250, 144, finger, s.ring);
  s.point('click', 250, 144, finger, s.ring);
  expect(s.commits).toEqual([{ value: [60, 70] }]);
  // only what the ring stands on keeps the page from scrolling
  expect(String((MhPhotoFocus.styles as unknown[]).join(' '))).toMatch(/\.ring \{[^}]*touch-action: none;/);
});

test('a drag that is taken away keeps where it was, and one that came nowhere is no change', async () => {
  const s = await focus();
  s.point('pointerdown', 40, 20);
  s.point('pointermove', 80, 40);
  s.point('pointercancel', 0, 0);
  expect(s.commits).toEqual([{ value: [20, 20] }]);
  s.point('pointerdown', 80, 40, { pointerType: 'touch' }, s.ring);
  s.point('pointerup', 80, 40, { pointerType: 'touch' }, s.ring);
  expect(s.commits).toHaveLength(1);
  // another button is not for this
  s.point('pointerdown', 200, 100, { button: 2 });
  s.point('pointerup', 200, 100, { button: 2 });
  expect(s.commits).toHaveLength(1);
});

test('the frame is what a narrow screen shows of the photo, and goes along with the ring', async () => {
  const s = await focus({ value: [20, 50] });
  const drawn = () => ['--_left', '--_top', '--_wide', '--_high'].map((name) => parseFloat(s.placed(name)));
  const wanted = (at: Focus) => { const { x, y, width, height } = cropOf(LAKE, PHONE, at); return [x, y, width, height].map((part) => part * 100); };
  expect(drawn()).toEqual(wanted([20, 50]));
  expect(drawn().map(Math.round)).toEqual([15, 0, 25, 100]);
  key(s.area, 'End');
  await settle(s.element);
  expect(drawn()).toEqual(wanted([100, 50]));
  expect(s.frame()).not.toBeNull();
  s.element.frame = null;
  await settle(s.element);
  expect(s.frame()).toBeNull();
});

test('a second finger changes nothing of what the first one drags', async () => {
  const s = await focus();
  const [first, second] = [{ pointerType: 'touch' }, { pointerType: 'touch', pointerId: 2, isPrimary: false }];
  s.point('pointerdown', 200, 100, first, s.ring);
  s.point('pointermove', 240, 120, first, s.ring);
  s.point('pointerdown', 10, 10, second);
  s.point('pointermove', 20, 20, second);
  s.point('pointerup', 20, 20, second);
  s.point('pointermove', 280, 140, first, s.ring);
  s.point('pointerup', 280, 140, first, s.ring);
  expect(s.commits).toEqual([{ value: [70, 70] }]);
});

test('what comes from outside does not move it under a finger, and counts after that', async () => {
  const s = await focus();
  s.point('pointerdown', 40, 20);
  s.element.value = [70, 70];
  await settle(s.element);
  expect(s.says()).toBe('10% van links, 10% van boven');
  s.point('pointerup', 40, 20);
  s.element.value = [30, 30];
  await settle(s.element);
  expect(s.says()).toBe('30% van links, 30% van boven');
});

test('when its window goes while it is dragged nothing is told any more', async () => {
  const s = await focus();
  s.point('pointerdown', 40, 20);
  s.point('pointermove', 80, 40);
  s.element.remove();
  const told = s.slides.length;
  vi.advanceTimersByTime(1000);
  expect([s.slides.length, s.commits]).toEqual([told, []]);
});
