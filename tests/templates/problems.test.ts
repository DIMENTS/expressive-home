import { expect, test } from 'vitest';
import { createTranslate } from '../../src/i18n';
import { readTemplate } from '../../src/templates/check';
import { problemAt, sayProblem, type ProblemCode, type TemplateProblem } from '../../src/templates/problems';
import { inFace } from '../helpers/template-texts';

const [nl, en] = [createTranslate('nl'), createTranslate('en')];
const said = (problem: TemplateProblem): [string, string] => [sayProblem(problem, nl), sayProblem(problem, en)];
const of = (faces: string): string => `<template name="A" for="any">${faces}</template>`;
const slots = (props: string): string => inFace('<name/>', { before: `<slot ${props}/>` });

/** Every problem: a text that has it and no other, or what it is told with; and the sentence in Dutch. */
const EVERY: Record<ProblemCode, [string | Partial<TemplateProblem>, string]> = {
  noTemplate: ['', 'Begin met <template name="…" for="…">.'],
  notClosed: [inFace('<row><value></row>'), '<value> wordt niet gesloten. Schrijf <value/> of zet er </value> achter.'],
  closedOnly: [inFace('</row>'), '</row> sluit niets.'],
  badSign: [inFace('<row><name/></row'), 'Hier staat iets dat niet te lezen is: </row.'],
  quote: [inFace('<name size="s/>'), 'De waarde van size mist een aanhalingsteken.'],
  twice: [inFace('<name size="s" size="m"/>'), 'size staat er twee keer.'],
  unknownBlock: [inFace('<div/>'), 'Het blok div bestaat niet.'],
  unknownProp: [inFace('<name siz="s"/>'), 'name kent siz niet. Bedoelde je size?'],
  badOption: [inFace('<name colour="error"/>'), 'colour kan niet error zijn. Kies uit auto, primary, secondary, tertiary, surface, muted.'],
  needs: [inFace('<image/>'), 'image heeft src nodig.'],
  address: [inFace('<image src="/x.png"/>'), 'Alleen een foto of icoon uit Bestanden kan: asset:naam.'],
  nameEmpty: ['<template name="" for="any"><face size="small"/></template>', 'Geef het sjabloon een naam.'],
  nameLong: [`<template name="${'x'.repeat(61)}" for="any"><face size="small"/></template>`, 'De naam mag hooguit 60 tekens zijn.'],
  kindEmpty: ['<template name="A" for=""><face size="small"/></template>', 'Zeg voor welke tegels het is.'],
  kindUnknown: ['<template name="A" for="garage"><face size="small"/></template>', 'De soort garage bestaat niet.'],
  kindNever: ['<template name="A" for="camera"><face size="small"/></template>', 'Voor een camera kan geen sjabloon.'],
  noFace: [of(''), 'Een sjabloon heeft minstens één vlak nodig.'],
  faceTwice: [of('<face size="wide"/><face size="wide"/>'), 'Er zijn twee vlakken voor Breed.'],
  tooManyFaces: [of(['small', 'wide', 'tall', 'large', 'small'].map((size) => `<face size="${size}"/>`).join('')), 'Hooguit 4 vlakken.'],
  tooManyBlocks: [inFace('<name/>'.repeat(41)), 'Hooguit 40 blokken in één vlak.'],
  tooDeep: [inFace('<row>'.repeat(7) + '</row>'.repeat(7)), 'Blokken kunnen hooguit 6 diep in elkaar staan.'],
  tooManyControls: [inFace('<toggle/>'.repeat(4)), 'Hooguit 3 keer bediening in één vlak.'],
  tooManyCharts: [inFace('<chart/>'.repeat(3)), 'Hooguit 2 grafiekjes in één vlak.'],
  tooManyImages: [inFace('<image src="asset:a"/>'.repeat(5)), 'Hooguit 4 foto’s in één vlak.'],
  inside: [inFace('<dial><slider/></dial>'), 'In dial kan geen slider staan.'],
  oneInside: [inFace('<dial><icon/><icon/></dial>'), 'In dial past één blok.'],
  strayText: [inFace('hoi'), 'Losse tekst hoort in <text>.'],
  slotName: [slots('name="dim" label="x"'), 'De naam dim kan niet voor een plek.'],
  slotTwice: [slots('name="a" label="x"/><slot name="a" label="x"'), 'De plek a staat er twee keer.'],
  tooManySlots: [inFace('<name/>', { before: Array.from({ length: 9 }, (_, at) => `<slot name="a${at}" label="x"/>`).join('') }), 'Hooguit 8 plekken.'],
  slotLabel: [slots('name="a"'), 'Geef de plek a een label.'],
  partName: [inFace('<name part="Kop"/>'), 'Een naam voor CSS begint met een kleine letter; daarna kleine letters, cijfers en -.'],
  controlSlot: [inFace('<dial of="a.dim"/>', { before: '<slot name="a" label="x"/>' }), 'Bediening werkt alleen op het apparaat van de tegel zelf, niet op a.dim.'],
  tooBig: [inFace(`<text>${'x'.repeat(16 * 1024)}</text>`), 'De tekst is 16,1 kB; hooguit 16 kB kan.'],
  value: [inFace('<text>{if dim}aan</text>'), '{if} wordt niet afgesloten met {end}.'],
  css: [{ with: { text: 'x' } }, 'In de CSS: x'],
  notOnDevice: [{ with: { word: 'measure_temp', device: 'Buiten', near: 'measure_temperature' } }, 'measure_temp heeft Buiten niet, dus dit blok valt daar weg. Bedoelde je measure_temperature?'],
  notSettable: [{ with: { word: 'dim', device: '' } }, 'Naamloos apparaat laat dim niet veranderen, dus dit blok valt daar weg.'],
  guarded: [{ with: { word: 'locked' } }, 'locked gaat over een slot, garage of alarm: daar kan geen schuif, draaiknop of schakelaar.'],
  realState: [{}, 'Hier zet het dashboard zelf de echte stand; dit blok valt daarom weg.'],
  noHistory: [{ with: { word: 'dim' } }, 'dim heeft geen geschiedenis: er staat alleen het getal.'],
  corner: [{ with: { size: 'small', block: 'dial' } }, 'In Klein ligt Draaiknop onder ⋮. Het valt daar weg.'],
  small: [{ with: { size: 'small', block: 'slider' } }, 'In Klein is Schuif kleiner dan een vinger. Het valt daar weg.'],
  outside: [{ with: { size: 'wide', block: 'buttons' } }, 'In Breed past Knoppen niet op de tegel.'],
  'over-control': [{ with: { size: 'small', block: 'dial' } }, 'In Klein ligt Draaiknop over andere bediening. Het valt daar weg.'],
  'over-state': [{ with: { size: 'wide', block: 'buttons' } }, 'In Breed ligt Knoppen over de strook met de echte stand. Het valt daar weg.'],
  'manyShown.charts': [{ with: { max: 12 } }, 'Op een dashboard staan hooguit 12 grafiekjes tegelijk; daarboven staat alleen het getal.'],
  'manyShown.images': [{ with: { max: 12 } }, 'Op een dashboard staan hooguit 12 verschillende foto’s; daarboven staat het icoon.'],
  noFile: [{ with: { word: 'asset:a' } }, 'asset:a staat niet in Bestanden.'],
};

test.each(Object.entries(EVERY) as [ProblemCode, (typeof EVERY)[ProblemCode]][])('%s has a sentence in both languages', (code, [from, sentence]) => {
  const problems = typeof from === 'string' ? readTemplate(from).problems : [problemAt('', code, { from: 0, to: 0 }, { level: 'warning', ...from })];
  expect(problems.map((one) => one.code)).toEqual([code]);
  const [dutch, english] = said(problems[0]!);
  expect(dutch).toBe(sentence);
  // everything there is to say in it is filled in, in the other language too
  expect(english).not.toMatch(/undefined|template\.|\{(?!if|end)/);
  expect(english).not.toBe(dutch);
});

test('a word that is meant is asked for, and what there is to choose from is named otherwise', () => {
  const sentence = (blocks: string): string => said(readTemplate(inFace(blocks)).problems[0]!)[0];
  expect(sentence('<nam/>')).toBe('Het blok nam bestaat niet. Bedoelde je name?');
  expect(sentence('<name style="x"/>')).toBe('name kent style niet.');
  expect(sentence('<name size="xxl"/>')).toBe('size kan niet xxl zijn. Bedoelde je xl?');
  expect(said(problemAt('', 'notOnDevice', { from: 0, to: 0 }, { with: { word: 'x', device: 'Lamp' } }))[1]).toBe('Lamp does not have x, so this block is left out there.');
});

test('a size that is typed wrong stays as it is typed, and numbers are written as the language does', () => {
  expect(said(readTemplate(of('<face size="smal"/>')).problems[0]!)).toEqual(['size kan niet smal zijn. Bedoelde je small?', 'size cannot be smal. Did you mean small?']);
  expect(said(readTemplate(EVERY.tooBig[0] as string).problems[0]!)[1]).toContain('16.1');
});
