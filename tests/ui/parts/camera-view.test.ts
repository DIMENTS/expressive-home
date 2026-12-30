// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { CameraImageData } from '../../../src/controls/camera-image';
import type { TileSpec } from '../../../src/dashboard/types';
import { CAMERA_DETAIL_INTERVAL_MS } from '../../../src/ui/model/camera-view';
import '../../../src/ui/parts/camera-view';
import { plug } from '../../dashboard/samples';
import { cameras } from '../../helpers/cameras';
import { mount } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

// The picture of a camera, as the detail panel shows it, and plain, as a card that has buttons of its own shows it.

type CameraTile = Extract<TileSpec, { kind: 'camera' }>;

beforeEach(() => { vi.useFakeTimers({ now: new Date('2026-12-21T12:00:00.000Z'), toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); document.body.replaceChildren(); });

const TILE: CameraTile = { kind: 'camera', id: 't-cam', deviceId: 'cam-driveway', size: 'wide', rows: 2, quickActions: [{ kind: 'device', deviceId: plug.id }] };

async function setup(plain: boolean) {
  const fake = fakeContext([cameras.mains(), structuredClone(plug)]);
  fake.ctx.camera = { mode: 'served', allowed: () => true, onAllowed: () => () => {}, paused: () => false };
  const view = await mount<HTMLElement & { plain: boolean }>('mh-camera-view', { ctx: fake.ctx, device: fake.ctx.store.getDevice('cam-driveway'), cameraTile: TILE, plain, active: true });
  return { view, root: view.shadowRoot! };
}

test('plain shows the picture alone: no refresh, no full screen and no quick actions, also when the tile has them', async () => {
  const plain = await setup(true);
  expect(plain.root.querySelector('img.layer')?.getAttribute('src')).toMatch(/^api\/camera\/cam-driveway\//);
  expect([plain.root.querySelector('.actions'), plain.root.querySelector('.quick')]).toEqual([null, null]);
  document.body.replaceChildren();
  const full = await setup(false);
  expect([full.root.querySelector('.actions') !== null, full.root.querySelector('.quick') !== null]).toEqual([true, true]);
});

test('whoever shows it can give its lenses other colours; without that they have those of the day', () => {
  const css = (customElements.get('mh-camera-view') as unknown as { styles: { cssText: string }[] }).styles.map((one) => one.cssText).join('\n');
  expect(css).toMatch(/\.lens \{[^}]*background: var\(--camera-lens-bg, var\(--c-surface-container-high\)\);[^}]*color: var\(--camera-lens-fg, var\(--c-on-surface\)\)/);
  expect(css).toMatch(/\.lens\[aria-pressed="true"\] \{[^}]*background: var\(--camera-lens-on-bg, var\(--c-secondary-container\)\);[^}]*color: var\(--camera-lens-on-fg, var\(--c-on-secondary-container\)\)/);
  expect(css).toMatch(/\.stage \{[^}]*filter: var\(--camera-picture-filter, none\)/);
});

test('opened from another tile of the same camera it begins with the lens of that tile; from the same tile the lens somebody chose stays', async () => {
  const fake = fakeContext([cameras.doorbellDual()]);
  fake.ctx.camera = { mode: 'served', allowed: () => true, onAllowed: () => () => {}, paused: () => false };
  const tile = (id: string, imageId?: string): CameraTile => ({ kind: 'camera', id, deviceId: 'doorbell-front', size: 'wide', ...(imageId ? { imageId } : {}) });
  const view = await mount<HTMLElement & { cameraTile: CameraTile | null; active: boolean }>('mh-camera-view', { ctx: fake.ctx, device: fake.ctx.store.getDevice('doorbell-front'), cameraTile: tile('page', 'img-front'), active: true });
  const lens = () => view.shadowRoot!.querySelector('.lens[aria-pressed="true"]')!.textContent!.trim();
  /** The window closes, which leaves the camera in it, and opens again. */
  const again = async (next: CameraTile) => {
    for (const [cameraTile, active] of [[null, false], [next, true]] as const) { Object.assign(view, { cameraTile, active }); await view.updateComplete; }
  };
  expect(lens()).toBe('Front door');
  await again(tile('popup', 'img-package'));
  expect(lens()).toBe('Package');
  [...view.shadowRoot!.querySelectorAll<HTMLElement>('.lens')].find((one) => one.textContent!.trim() === 'Front door')!.click();
  await view.updateComplete;
  await again(tile('popup', 'img-package'));
  expect(lens()).toBe('Front door');
  // one without a lens of its own shows the first
  await again(tile('page', 'img-package'));
  await again(tile('other'));
  expect(lens()).toBe('Front door');
});

test.each(['served', 'blob'] as const)('off the page it asks for nothing and hears nothing, whatever is drawn or given to it there; back on it a picture comes at once, and then live (%s)', async (mode) => {
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:test');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  const fake = fakeContext([cameras.mains()]);
  const listening = new Set<unknown>();
  const fetchBlob = vi.fn(async (): Promise<CameraImageData> => ({ bytes: new Uint8Array([1]), type: 'image/jpeg', updatedAt: null }));
  fake.ctx.camera = { mode, allowed: () => true, onAllowed: (listener) => { listening.add(listener); return () => { listening.delete(listener); }; }, paused: () => false, fetchBlob };
  const view = await mount<HTMLElement & { ctx: unknown }>('mh-camera-view', { ctx: fake.ctx, device: fake.ctx.store.getDevice('cam-driveway'), cameraTile: TILE, active: true });
  /** How many pictures came in so much time, each as soon as it was asked for; they load off the page as well. */
  const pictures = async (ms: number): Promise<number> => {
    let came = 0;
    for (let at = 0; at <= ms; at += CAMERA_DETAIL_INTERVAL_MS) {
      await vi.advanceTimersByTimeAsync(at === 0 ? 0 : CAMERA_DETAIL_INTERVAL_MS);
      const pending = view.shadowRoot!.querySelector('img.pending');
      if (!pending) continue;
      came += 1;
      pending.dispatchEvent(new Event('load'));
      await vi.advanceTimersByTimeAsync(0);
    }
    return came;
  };
  expect(await pictures(6000)).toBe(4);
  view.remove();
  const asked = fetchBlob.mock.calls.length;
  expect(await pictures(20_000)).toBe(0);
  view.ctx = { ...fake.ctx };
  expect(await pictures(20_000)).toBe(0);
  expect([fetchBlob.mock.calls.length, listening.size]).toEqual([asked, 0]);
  document.body.append(view);
  expect(await pictures(0)).toBe(1);
  expect([view.shadowRoot!.querySelector('img.shown') !== null, listening.size]).toEqual([true, 1]);
  expect(await pictures(6000)).toBe(3);
  // put somewhere else in one go it goes on as well
  document.body.appendChild(document.createElement('div')).append(view);
  expect(await pictures(0)).toBe(1);
  expect(await pictures(6000)).toBe(3);
});
