// @vitest-environment happy-dom
import { afterEach, expect, test } from 'vitest';
import '../../../src/ui/screens/sizing-bar';
import type { MhSizingBar } from '../../../src/ui/screens/sizing-bar';
import { deepText } from '../../helpers/deep';
import { mount, record } from '../../helpers/mount';

afterEach(() => { document.body.replaceChildren(); });

test('the bar says what a tap does and has Klaar', async () => {
  const host = await mount<MhSizingBar>('mh-sizing-bar', {});
  const bar = host.shadowRoot!.querySelector('[role="toolbar"]')!;
  expect(bar.getAttribute('aria-label')).toBe('Tegels breder of smaller');
  expect(deepText(host)).toContain('Tik op een tegel om hem breder of smaller te maken.');
  const done = record(host, 'sizing-done');
  [...host.shadowRoot!.querySelectorAll<HTMLElement>('mh-button')].find((b) => b.textContent!.includes('Klaar'))!.click();
  expect(done).toHaveLength(1);
});
