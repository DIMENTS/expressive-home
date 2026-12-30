import { expect, test } from 'vitest';
import { both, keysOf, wrongTexts } from '../helpers/texts';

/** Every text of a floor plan, of making one and of what it takes along, by the start of its key. */
const TEXTS = keysOf({
  plan: `
    label keys floors asList asPlan turn zoomIn zoomOut fit bundle to empty groundMissing make edit remove removed add pick keep almostFull full tools keysHint at
    moved newRoom begin again todo look size text place tap light off more delete ground export exportText`,
  'plan.floors.alarm': 'one other',
  'plan.turn': 'auto never',
  'plan.hint': 'bundle zoomedIn zoomed turned',
  'plan.said': 'in warn gone',
  'plan.edge': 'many said',
  'plan.to': 'said',
  'plan.empty': 'edit',
  'plan.remove': 'title text yes',
  'plan.add': 'text name',
  'plan.pick': 'text',
  'plan.limit': 'plans house tiles',
  'plan.floor': 'first add addSaid new rename earlier later remove max last ask ask.none ask.one ask.other gone',
  'plan.editor': 'title hint keys phone',
  'plan.tool': 'select room ground snap',
  'plan.at': 'under above left right middle',
  'plan.again': 'text ask askText yes',
  'plan.begin': 'text',
  'plan.starter': 'van caravan flat house file',
  'plan.todo': 'text none placed',
  'plan.look': 'dot icon value real',
  'plan.size': 'small normal large',
  'plan.text': 'name value both none',
  'plan.place': 'x y w h turn',
  'plan.tap': 'text',
  'plan.light': 'glow shape round across upright length',
  'plan.more': 'max',
  'plan.kind': 'room shape door window text',
  'plan.room': 'open said lamps.none lamps.one lamps.other name zone noZone tap tap.room tap.popup tap.board tap.nothing tap.gone floorTap floorText',
  'plan.door': 'contact noContact to nowhere',
  'plan.item': 'bed sofa table chair counter hob fridge toilet shower bath desk cupboard stairs',
  'plan.ground': 'text photo drawing drawingText remove fit contain cover opacity dark dark.other dark.invert dark.dim dark.keep made busy failed over',
  'plan.use': 'ground',
  'plan.name': 'inside down up living kitchen bathroom bedroom bedroom2 study hall landing stairs storage cab garage seating awning balcony',
  'css.part': 'plan-drawing plan-room plan-item plan-name plan-value',
  'values.group': 'plan',
});

test('floor plans: every text is there in both languages, with the same places to fill in', () => {
  expect(TEXTS).toHaveLength(212);
  expect(wrongTexts(TEXTS)).toEqual([]);
});

test('one alarm, one light or one device is not many', () => {
  const ones = TEXTS.filter((key) => key.endsWith('.one'));
  expect(ones).toEqual(['plan.floors.alarm.one', 'plan.floor.ask.one', 'plan.room.lamps.one']);
  for (const one of ones) {
    const many = one.replace(/\.one$/, '.other');
    for (const text of both(one)) expect([one, /\b1\b/.test(text), text.includes('{n}')]).toEqual([one, true, false]);
    for (const text of both(many)) expect([many, text.includes('{n}')]).toEqual([many, true]);
  }
});

test('a point and a room say what they are, where, and what a tap does', () => {
  expect(both('plan.said.in', { said: 'Plafondlamp, aan', place: 'Keuken' })[0]).toBe('Plafondlamp, aan, Keuken');
  const lamps = both('plan.room.lamps.other', { n: 2 });
  expect(both('plan.room.open', { name: 'Keuken', lamps: lamps[0] })[0]).toBe('Keuken, kamer, 2 lampen aan, openen');
  expect(both('plan.room.open', { name: 'Kitchen', lamps: lamps[1] })[1]).toBe('Kitchen, room, 2 lights on, open');
  expect(both('plan.edge.said', { names: 'Rookmelder' })).toEqual(['Rookmelder, buiten beeld, ga ernaartoe', 'Rookmelder, out of view, go there']);
});

test('what is the same elsewhere is called the same: what a tile does, and where a device goes that is on no floor', () => {
  expect(both('plan.tap')).toEqual(both('smart.tap.title'));
  for (const key of ['plan.floor.ask.one', 'plan.floor.ask.other']) for (const language of [0, 1] as const) expect(both(key)[language]).toContain(both('plan.todo')[language]);
  // the drawing under the rooms has a word of its own, apart from the photo behind a dashboard
  expect([both('plan.ground')[1], both('plan.tool.ground')[1]]).toEqual(['Underlay', 'Underlay']);
});

test('what warns of a fake alarm names a floor plan beside the tiles: it can be either', () => {
  for (const key of ['css.fake', 'values.danger', 'pack.in.no.alarm'] as const) {
    const [nl, en] = both(key);
    expect([key, /tegel/.test(nl) && nl.includes('plattegrond'), /tile/.test(en) && en.includes('floor plan')]).toEqual([key, true, true]);
  }
});
