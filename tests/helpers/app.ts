import type { MhApp } from '../../src/ui/app/app';
import { WINDOW_TAGS, windowScripts, type AnyWindow } from '../../src/ui/app/windows';

/**
 * The app, with the script of every window as they are there once the page has stood still for a while. None of them is on the
 * page before it is asked for. How it goes while a script still has to come is in tests/ui/app/windows-app.test.ts.
 */
export async function loadApp(): Promise<void> {
  await import('../../src/ui/app/app');
  // what these windows ask of the app comes later as well
  await import('../../src/ui/app/packs');
  await import('../../src/ui/app/tile-widgets');
  const scripts = windowScripts();
  for (const tag of WINDOW_TAGS) await scripts.load(tag);
}

/** A window, or the second use of the same one. */
export type SeenWindow = AnyWindow | 'mh-name-icon-dialog:board';

/**
 * The app as somebody has it who opened these windows before and closed them again: they are on the page, closed, and a test can
 * tell what they are given and what they answer without opening each. That it is the same as opening and closing one is
 * tested in windows-app.test.ts. Whoever leaves the dashboard takes them off the page, here as well.
 */
export function windowsSeen<App extends Element>(app: App, ...windows: SeenWindow[]): App {
  const { asked } = (app as unknown as { windows: { asked: Map<string, unknown> } }).windows;
  for (const key of windows) asked.set(key, { tag: key.split(':')[0], stand: 'there', close: () => {}, timers: [], late: false });
  (app as unknown as MhApp).requestUpdate();
  return app;
}
