import { describe, expect, test } from 'vitest';
import type { SeenFile } from '../../../src/files/types';
import { createTranslate } from '../../../src/i18n';
import { TEMPLATE_LIMITS } from '../../../src/templates/types';
import { applyEdit } from '../../../src/layout/edit';
import type { HubLayout, TileLayout } from '../../../src/layout/types';
import { layoutWithNewName, missingText, newNameEdits, templatesWithNewName } from '../../../src/ui/model/file-changes';
import { fakeFiles } from '../../helpers/files';
import { board, deepFreeze, hubLayout, overview, ownSection, sensorTile } from '../../helpers/layout';
import { backdrop } from '../../helpers/photos';
import { inFace } from '../../helpers/template-texts';
import { fakeTemplates } from '../../helpers/templates';

const t = createTranslate('nl');
const file = (name: string, ...aliases: string[]): Pick<SeenFile, 'name' | 'aliases'> => ({ name, aliases });
const tile = (id: string, more: Partial<TileLayout>): TileLayout => sensorTile(id, 'd1', 'measure_temperature', more);
const house = (tiles: TileLayout[], more: Partial<HubLayout> = {}): HubLayout => hubLayout([overview(null), board('d-1', [ownSection('own:a', tiles)])], more);

describe('the name of now everywhere on the dashboards', () => {
  const BEFORE = deepFreeze(house([
    tile('t-1', { iconFile: { file: 'asset:kachel', colours: true } }), tile('t-2', { iconFile: { file: 'asset:haard' } }), tile('t-3', { photo: 'asset:kachel' }), tile('t-4', { iconFile: { file: 'asset:lamp' } }),
  ], { backdrop: backdrop('haard') }));

  test('goes to photos and to icons on tiles alike, and an icon keeps its colours', () => {
    const next = layoutWithNewName(BEFORE, file('stoof', 'kachel', 'haard'));
    const [one, two, three, four] = next.dashboards[1]!.sections![0]!.tiles;
    expect([one!.iconFile, two!.iconFile, three!.photo, four!.iconFile, next.backdrop!.file]).toEqual([{ file: 'asset:stoof', colours: true }, { file: 'asset:stoof' }, 'asset:stoof', { file: 'asset:lamp' }, 'asset:stoof']);
  });

  test('is one edit for each name of before and each kind of place, that together do the same', () => {
    const edits = newNameEdits(file('stoof', 'kachel', 'haard'));
    expect(edits).toEqual([
      { type: 'rename-photo', from: 'asset:kachel', to: 'asset:stoof' }, { type: 'rename-icon-file', from: 'asset:kachel', to: 'asset:stoof' },
      { type: 'rename-photo', from: 'asset:haard', to: 'asset:stoof' }, { type: 'rename-icon-file', from: 'asset:haard', to: 'asset:stoof' },
    ]);
    expect(edits.reduce(applyEdit, BEFORE)).toEqual(layoutWithNewName(BEFORE, file('stoof', 'kachel', 'haard')));
  });

  test('changes nothing where no name of before stands', () => {
    expect(layoutWithNewName(BEFORE, file('stoof'))).toBe(BEFORE);
    expect(layoutWithNewName(BEFORE, file('stoof', 'oven'))).toBe(BEFORE);
  });
});

describe('the name of now in the templates', () => {
  const [OLD, NEW] = ['kachel', 'stoof'].map((name) => inFace(`<icon src="asset:${name}"/>`)) as [string, string];
  const stove = file('stoof', 'kachel');

  test('goes to those of the house that name one of before, and to no others', async () => {
    const library = fakeTemplates([{ text: OLD }, { text: NEW }, { text: inFace('<icon src="asset:kachel-2"/>') }, { text: `${OLD}<!-- kachel -->` }]);
    const { items } = library.list();
    const next = templatesWithNewName(items, stove);
    expect(next).toEqual([{ id: items[0]!.id, text: NEW }, { id: items[3]!.id, text: `${NEW}<!-- kachel -->` }]);
    // they are kept as any other text of the house, and then there is nothing more to change
    expect(await library.change(next.map((save) => ({ save })))).toEqual({ ok: true });
    expect(library.list().items.map(({ from, waiting }) => [from, waiting])).toEqual(Array(4).fill(['house', undefined]));
    expect(templatesWithNewName(library.list().items, stove)).toEqual([]);
    expect(templatesWithNewName(items, file('stoof'))).toEqual([]);
  });

  test('not to one of somebody else, for a yes is for one text, nor to one that waits: that would let it work', () => {
    const { items } = fakeTemplates([{ text: OLD, from: 'other', consent: 1 }, { text: OLD, from: 'other', waiting: true }, { text: OLD, waiting: true }]).list();
    expect(templatesWithNewName(items, stove)).toEqual([]);
  });

  test('not to one that has no room for a longer name', () => {
    const full = (text: string): string => text.padEnd(TEMPLATE_LIMITS.textBytes, ' ');
    const { items } = fakeTemplates([{ text: full(OLD) }]).list();
    expect(templatesWithNewName(items, stove)).toEqual([{ id: items[0]!.id, text: full(OLD).replace('kachel', 'stoof') }]);
    expect(templatesWithNewName(items, file('tegelkachel', 'kachel'))).toEqual([]);
  });
});

describe('what a layout names and the files do not have', () => {
  const source = fakeFiles([{ name: 'zee' }, { name: 'stoof', kind: 'icon', aliases: ['kachel'] }, { name: 'weg', kind: 'icon', lost: 'missing' }]);

  test('icons are counted beside photos, each file once', () => {
    const icons = [tile('t-1', { iconFile: { file: 'asset:haard' } }), tile('t-2', { iconFile: { file: 'asset:haard', colours: true } }), tile('t-3', { iconFile: { file: 'asset:kachel' } })];
    expect(missingText(house(icons), source, t)).toBe('1 eigen icoon ontbreekt in Bestanden.');
    // one that is lost is not to be seen, and a photo is no icon
    expect(missingText(house([...icons, tile('t-4', { iconFile: { file: 'asset:weg' } }), tile('t-5', { iconFile: { file: 'asset:zee' } })]), source, t)).toBe('3 eigen iconen ontbreken in Bestanden.');
    expect(missingText(house(icons, { backdrop: backdrop('kade') }), source, t)).toBe('1 foto ontbreekt in Bestanden. 1 eigen icoon ontbreekt in Bestanden.');
    expect(missingText(house([tile('t-1', { photo: 'asset:kade' }), tile('t-2', { photo: 'asset:strand' })]), source, t)).toBe('2 foto’s ontbreken in Bestanden.');
  });

  test('nothing is said when all of it is there, or for as long as nobody knows what there is', () => {
    expect(missingText(house([tile('t-1', { iconFile: { file: 'asset:stoof' } })], { backdrop: backdrop('zee') }), source, t)).toBe('');
    const waiting = fakeFiles([]);
    waiting.say({ why: 'wait' });
    expect(missingText(house([tile('t-1', { iconFile: { file: 'asset:haard' } })]), waiting, t)).toBe('');
  });
});
