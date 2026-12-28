// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { TileSpec } from '../../../src/dashboard/types';
import '../../../src/ui/panels/camera-view';
import { plug } from '../../dashboard/samples';
import { cameras } from '../../helpers/cameras';
import { mount } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

// The picture of a camera, as the detail panel shows it, and plain, as a card that has buttons of its own shows it.

type CameraTile = Extract<TileSpec, { kind: 'camera' }>;

beforeEach(() => { vi.useFakeTimers({ now: new Date('2026-12-21T12:00:00.000Z'), toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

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
