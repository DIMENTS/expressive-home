// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createTranslate } from '../../../src/i18n';
import { CAMERA_DETAIL_INTERVAL_MS } from '../../../src/ui/model/camera-view';
import { cameraLeftText, type MhWallCamera } from '../../../src/ui/parts/wall-camera';
import type { ShownCamera } from '../../../src/wall/camera';
import { cameras } from '../../helpers/cameras';
import { key, mount, record } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

// A camera that a flow on the hub shows on a wall tablet: what it is, its picture, how long it stays, Close and longer.

const NOW = new Date('2026-12-21T20:14:00').getTime();
beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

const shown = (deviceId: string, seconds: number | null): ShownCamera => ({ deviceId, at: NOW, until: seconds === null ? null : NOW + seconds * 1000 });

async function setup(camera: ShownCamera | null, look: 'over' | 'rest' | 'night' = 'over', allowed = true) {
  const fake = fakeContext([cameras.doorbellDual({ name: 'Voordeur' }), cameras.mains()]);
  const listeners = new Set<(allowed: boolean) => void>();
  fake.ctx.camera = { mode: 'served', allowed: () => allowed, onAllowed: (fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, paused: () => true };
  const element = await mount<MhWallCamera>('mh-wall-camera', { ctx: fake.ctx, camera, look });
  const root = element.shadowRoot!;
  const view = () => root.querySelector<HTMLElement & { updateComplete: Promise<unknown>; plain: boolean; active: boolean }>('mh-camera-view');
  await view()?.updateComplete;
  const status = () => root.querySelector('[role="status"]')!;
  const left = () => root.querySelector('.left')?.textContent?.trim() ?? null;
  const button = (name: string) => [...root.querySelectorAll<HTMLElement>('mh-button')].find((one) => one.textContent!.trim() === name) ?? null;
  const tick = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); await element.updateComplete; };
  return { ...fake, element, root, view, status, left, button, tick, closed: record(element, 'camera-close'), longer: record(element, 'camera-longer'), touched: record(element, 'camera-touched') };
}

test('what it is and its name are read out; the picture comes the way of every camera, without its own buttons', async () => {
  const s = await setup(shown('doorbell-front', 30));
  expect(s.status().textContent!.replace(/\s+/g, ' ').trim()).toBe('Deurbel Voordeur');
  expect(s.root.querySelector('.kind mh-icon')!.getAttribute('name')).toBe('doorbell');
  expect(s.root.querySelector('.kind mh-icon')!.closest('[aria-hidden="true"]')).not.toBeNull();
  const view = s.view()!;
  expect(view.plain).toBe(true);
  const img = view.shadowRoot!.querySelector('img.layer');
  expect(img?.getAttribute('src')).toMatch(/^api\/camera\/doorbell-front\/img-front\?priority=high&v=/);
  // the lenses of the doorbell, but no refresh, full screen or quick actions
  expect([...view.shadowRoot!.querySelectorAll('.lens')].map((lens) => lens.textContent!.trim())).toEqual(['Front door', 'Package']);
  expect(view.shadowRoot!.querySelector('.actions, .quick')).toBeNull();
  // nothing of it is for a theme to change
  expect(s.root.querySelectorAll('[part]')).toHaveLength(0);
  // a camera that is no doorbell says so
  s.element.camera = shown('cam-driveway', 30);
  await s.element.updateComplete;
  expect(s.status().textContent!.replace(/\s+/g, ' ').trim()).toBe('Camera Driveway');
  expect(s.root.querySelector('.kind mh-icon')!.getAttribute('name')).toBe('videocam');
});

test('the time that is left counts down outside of what is read out, with a bar that runs out', async () => {
  const s = await setup(shown('doorbell-front', 90));
  const bar = () => Number(s.root.querySelector<HTMLElement>('.fill')!.style.getPropertyValue('--_left'));
  expect(s.left()).toBe('Sluit over 2 min');
  expect(bar()).toBe(1);
  await s.tick(31_000);
  expect(s.left()).toBe('Sluit over 59 s');
  expect(bar()).toBeCloseTo(59 / 90, 2);
  expect(s.status().textContent).not.toMatch(/Sluit/);
  expect(s.status().contains(s.root.querySelector('.left'))).toBe(false);
  expect(s.root.querySelector('.bar')!.getAttribute('aria-hidden')).toBe('true');
});

test('Close, Escape and longer are asked of the page; until somebody taps Close there is no longer', async () => {
  const s = await setup(shown('doorbell-front', 30));
  expect(s.button('Langer bekijken (+30 s)')).not.toBeNull();
  s.button('Langer bekijken (+30 s)')!.click();
  expect(s.longer).toHaveLength(1);
  s.button('Sluiten')!.click();
  expect(s.closed).toHaveLength(1);
  key(s.root.querySelector('.card')!, 'Escape');
  expect(s.closed).toHaveLength(2);
  s.element.camera = shown('doorbell-front', null);
  await s.element.updateComplete;
  expect(s.left()).toBe('Tot iemand Sluiten tikt');
  expect(s.button('Langer bekijken (+30 s)')).toBeNull();
  expect(s.root.querySelector('.bar')).toBeNull();
});

test('without a camera, or with one the page does not know, nothing is seen, but what is read out is there already', async () => {
  const s = await setup(null);
  expect(s.root.querySelector('.card')).toBeNull();
  expect(s.status().textContent!.trim()).toBe('');
  expect(s.view()).toBeNull();
  s.element.camera = shown('gone', 30);
  await s.element.updateComplete;
  expect(s.root.querySelector('.card')).toBeNull();
});

test('on the rest screen and at night it says which look it has', async () => {
  for (const look of ['rest', 'night'] as const) {
    const s = await setup(shown('doorbell-front', 30), look);
    expect(s.element.getAttribute('look')).toBe(look);
    expect(s.root.querySelector('.card')).not.toBeNull();
    document.body.replaceChildren();
  }
});

test('in English too', async () => {
  const s = await setup(shown('doorbell-front', 30));
  s.ctx.t = createTranslate('en');
  s.element.ctx = { ...s.ctx };
  await s.element.updateComplete;
  expect(s.left()).toBe('Closes in 30 s');
  expect(s.button('Watch longer (+30 s)')).not.toBeNull();
  expect(s.button('Close')).not.toBeNull();
  expect(s.status().textContent!.replace(/\s+/g, ' ').trim()).toBe('Doorbell Voordeur');
});

test('what is said of the time in whole steps', () => {
  const en = createTranslate('en');
  expect([cameraLeftText(30, en), cameraLeftText(60, en), cameraLeftText(61, en), cameraLeftText(null, en)])
    .toEqual(['Closes in 30 s', 'Closes in 1 min', 'Closes in 2 min', 'Until someone taps Close']);
});

test('what is read out stays the same place before a camera comes, while it stands and after it went, so that one that comes is heard', async () => {
  const s = await setup(null);
  const region = s.status();
  expect(region.textContent!.trim()).toBe('');
  s.element.camera = shown('doorbell-front', 30);
  await s.element.updateComplete;
  expect([s.status() === region, region.isConnected, region.textContent!.replace(/\s+/g, ' ').trim()]).toEqual([true, true, 'Deurbel Voordeur']);
  s.element.camera = shown('cam-driveway', 30);
  await s.element.updateComplete;
  expect([s.status() === region, region.textContent!.replace(/\s+/g, ' ').trim()]).toEqual([true, 'Camera Driveway']);
  s.element.camera = null;
  await s.element.updateComplete;
  expect([s.status() === region, region.isConnected, region.textContent!.trim()]).toEqual([true, true, '']);
});

test('the picture is live only while that is wanted, and a touch or a key on it says somebody is there', async () => {
  const s = await setup(shown('cam-driveway', 30), 'rest');
  expect([s.element.live, s.view()!.active]).toEqual([true, true]);
  s.element.live = false;
  await s.element.updateComplete;
  expect(s.view()!.active).toBe(false);
  const card = s.root.querySelector('.card')!;
  card.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
  key(card, 'Tab');
  expect(s.touched).toHaveLength(2);
  expect(s.closed).toHaveLength(0);
});

/** Every way in which a camera on a wall goes: its time is over, or what shows it goes with the page behind it. */
const GOES: Record<string, (element: MhWallCamera) => void> = {
  'its time is over': (element) => { element.camera = null; },
  'what shows it goes': (element) => { element.remove(); },
};

test.each(Object.keys(GOES))('a camera that went asks for no more pictures, ring after ring (%s)', async (goes) => {
  const views: HTMLElement[] = [];
  /** The pictures that everything which ever stood here asks for in so much time, each there as soon as it was asked for; they come off the page as well. */
  const asked = async (ms: number): Promise<string[]> => {
    const came: string[] = [];
    for (let at = 0; at <= ms; at += CAMERA_DETAIL_INTERVAL_MS) {
      await vi.advanceTimersByTimeAsync(at === 0 ? 0 : CAMERA_DETAIL_INTERVAL_MS);
      for (const view of views) {
        const pending = view.shadowRoot!.querySelector('img.pending');
        if (!pending) continue;
        came.push(pending.getAttribute('src')!);
        pending.dispatchEvent(new Event('load'));
        await vi.advanceTimersByTimeAsync(0);
      }
    }
    return came;
  };
  for (const ring of [1, 2, 3]) {
    const s = await setup({ ...shown('cam-driveway', 30), at: Date.now(), until: Date.now() + 30_000 });
    views.push(s.view()!);
    expect(await asked(6000), `ring ${ring}, on the page`).toHaveLength(4);
    GOES[goes]!(s.element);
    await s.element.updateComplete;
    expect(await asked(60_000), `ring ${ring}, gone`).toEqual([]);
  }
});

test('at night the picture is dimmed, and its lenses have the colours of the night, which are not dimmed', () => {
  const css = (customElements.get('mh-wall-camera') as unknown as { styles: { cssText: string }[] }).styles.map((one) => one.cssText).join('\n');
  const night = /:host\(\[look='night'\]\) mh-camera-view \{([^}]*)\}/.exec(css)?.[1] ?? '';
  expect(night).toContain('--camera-picture-filter: brightness(var(--wall-camera-night-brightness))');
  expect(night).toContain('--camera-lens-bg: var(--rest-night-message-icon-bg)');
  expect(night).toContain('--camera-lens-fg: var(--rest-night-message-fg)');
  expect(night).toContain('--camera-lens-on-bg: var(--rest-night-message-fg)');
  expect(night).toContain('--camera-lens-on-fg: var(--rest-night-message-bg)');
  expect(night).not.toMatch(/(^|;)\s*filter:/);
});
