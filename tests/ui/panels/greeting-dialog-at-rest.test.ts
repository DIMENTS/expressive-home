// @vitest-environment happy-dom
import { afterEach, expect, test } from 'vitest';
import type { MhDialog } from '../../../src/ui/parts/dialog';
import type { MhGreetingDialog } from '../../../src/ui/panels/greeting-dialog';
import '../../../src/ui/panels/greeting-dialog';
import { deep, deepAll } from '../../helpers/deep';
import { mount } from '../../helpers/mount';
import { textHouse } from '../../helpers/text-house';

afterEach(() => { document.body.replaceChildren(); });

// It comes on the page as soon as a dashboard is edited, and most of the time nobody writes a greeting then.
test('until it opens there is nothing in the window of the greeting, and it fades in as any window', async () => {
  const element = await mount<MhGreetingDialog>('mh-greeting-dialog', { ctx: textHouse().ctx });
  const drawn = async () => { for (let i = 0; i < 12; i += 1) { await element.updateComplete; await Promise.resolve(); } };
  await drawn();
  const parts = () => deepAll(element, 'mh-value-text-field, mh-value-slots, mh-button, p');
  // the window itself is there, closed, so that it can fade in
  const dialog = deep(element, 'mh-dialog') as MhDialog;
  expect([dialog.open, parts()]).toEqual([false, []]);

  element.open = true;
  await drawn();
  expect(deep(element, 'mh-dialog')).toBe(dialog);
  expect(dialog.open).toBe(true);
  expect(parts().map((part) => part.localName)).toEqual(expect.arrayContaining(['mh-value-text-field', 'mh-value-slots', 'mh-button']));

  // and it keeps what it showed while it fades out
  const shown = parts().length;
  element.open = false;
  await drawn();
  expect([dialog.open, parts().length]).toEqual([false, shown]);
});
