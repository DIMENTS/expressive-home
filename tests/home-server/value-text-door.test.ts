import { createHash, randomBytes } from 'node:crypto';
import { expect, test } from 'vitest';
import { createDocuments } from '../../src/home-server/documents';
import { createDoor } from '../../src/home-server/door';
import { createPairing } from '../../src/home-server/pairing';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { createSharedLooks } from '../../src/home-server/shared-looks';
import { createSharedWidgets } from '../../src/home-server/shared-widgets';
import { KNOWN_KINDS } from '../../src/layout/keep-widgets';
import type { HubLayout } from '../../src/layout/types';
import { SHARED_FORMAT } from '../../src/sync/protocol';
import { board, hubLayout, overview, ownSection } from '../helpers/layout';
import { withEveryIconFile } from '../helpers/icon-files';
import { asOlderPage } from '../helpers/older-page';
import { withEveryTemplate } from '../helpers/templates';
import { noteTile, withEveryText } from '../helpers/value-text';

// A text with values shows what is of the house itself, to devices of the house: a device from outside that may arrange
// puts it on a dashboard without a yes at home.

const ID = '5f2a00000000000000000c81';

async function setup() {
  let codes = 10_000_000;
  const pairing = createPairing({
    load: () => [], save: () => {}, now: () => 1000, token: () => randomBytes(32).toString('base64url'),
    code: () => '123456', awayCode: () => String(codes++), fingerprint: (token) => createHash('sha256').update(token).digest('hex'),
  });
  const layouts = createSharedLayouts({ load: () => undefined, save: () => {} });
  const documents = createDocuments({ layouts, looks: createSharedLooks({ load: () => undefined, save: () => {} }), widgets: createSharedWidgets({ load: () => undefined, save: () => {} }) });
  const door = createDoor({ pairing, documents, now: () => 1000, boot: 'b-1' });
  const pair = async (role: 'use' | 'edit') => ((await door.handle({ call: 'pair', code: pairing.openAwayCode(role).code, name: 'Telefoon' })) as { token: string }).token;
  const put = (token: string, layout: HubLayout, format = SHARED_FORMAT, knows: readonly string[] = KNOWN_KINDS) =>
    door.handle({ call: 'put-layouts', token, format, base: layouts.get().revision, layouts: { [ID]: layout }, sectionSeeds: {}, knows: [...knows] });
  return { layouts, edit: await pair('edit'), use: await pair('use'), put };
}

test('a note with values comes in from outside of a device that may arrange', async () => {
  const s = await setup();
  const layout = hubLayout([overview(null), board('d-1', [ownSection('own:a', [noteTile('t-note', 'Binnen', { text: 'Binnen {in}', slots: { in: { deviceId: 'd1' } } })])])]);
  expect(await s.put(s.use, layout)).toEqual({ error: 'role' });
  expect(await s.put(s.edit, layout)).toMatchObject({ ok: true, doc: { revision: 1 } });
  expect(s.layouts.get().layouts[ID]).toEqual(layout);
  // and every other text with values too, also in place of another
  expect(await s.put(s.edit, withEveryText())).toMatchObject({ ok: true, doc: { revision: 2 } });
  expect(s.layouts.get().layouts[ID]).toEqual(withEveryText());
});

test('a page of before, from outside, changes nothing', async () => {
  const s = await setup();
  await s.put(s.edit, withEveryText());
  expect(await s.put(s.edit, asOlderPage(withEveryText()), SHARED_FORMAT - 1, KNOWN_KINDS.slice(0, KNOWN_KINDS.indexOf('popups')))).toEqual({ error: 'format' });
  expect(s.layouts.get()).toMatchObject({ revision: 1, layouts: { [ID]: withEveryText() } });
});

test('a page away from home that does not know the icons of the library or templates keeps them too, unless it chose another icon', async () => {
  const s = await setup();
  const away = (layout: HubLayout, unknown: string) => s.put(s.edit, layout, SHARED_FORMAT, KNOWN_KINDS.filter((kind) => kind !== unknown));
  await s.put(s.edit, withEveryIconFile());
  const icons = asOlderPage(withEveryIconFile());
  icons.dashboards[0]!.sections![0]!.tiles[0]!.icon = 'bolt';
  icons.dashboards[0]!.sections![0]!.tiles[3]!.photo = 'asset:hanglamp';
  const { iconFile: _iconFile, ...first } = withEveryIconFile().dashboards[0]!.sections![0]!.tiles[0]!;
  expect(await away(icons, 'icon-file')).toMatchObject({ ok: true, doc: { revision: 2 } });
  const [mine] = s.layouts.get().layouts[ID]!.dashboards[0]!.sections!;
  expect(mine!.tiles).toEqual([{ ...first, icon: 'bolt' }, ...withEveryIconFile().dashboards[0]!.sections![0]!.tiles.slice(1)]);
  // one of them is drawn by a widget, which is only chosen at home
  expect(await s.put(s.edit, withEveryTemplate())).toEqual({ error: 'at-home' });
  s.layouts.put(2, { layouts: { [ID]: withEveryTemplate() }, sectionSeeds: {}, knows: [...KNOWN_KINDS] });
  expect(await away(asOlderPage(withEveryTemplate()), 'templates')).toMatchObject({ ok: true, doc: { revision: 3 } });
  expect(s.layouts.get().layouts[ID]).toEqual(withEveryTemplate());
});
