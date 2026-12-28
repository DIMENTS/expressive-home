import { readFileSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { BUTTON_CARD } from '../../src/homey/buttons';
import { createTranslate } from '../../src/i18n';

// The flow cards of the app on the hub: what app.json promises, app.js does.

interface Card { id: string; title: Record<string, string>; titleFormatted?: Record<string, string>; hint?: Record<string, string>; args?: { type: string; name: string }[]; tokens?: { name: string; type: string }[] }
const manifest = JSON.parse(readFileSync('homey-app/app.json', 'utf8')) as { flow: { actions: Card[]; triggers: Card[] } };

type Loader = { _load(request: string, ...rest: unknown[]): unknown };
const loader = Module as unknown as Loader;
const original = loader._load;
class App {}
beforeEach(() => {
  loader._load = (request, ...rest) => (request === 'homey' ? { App } : request === 'homey-api' ? {} : original.call(loader, request, ...rest));
});
afterEach(() => { loader._load = original; });

/** The app as Homey starts it, with a server that could not start. */
async function start() {
  const path = `${process.cwd()}/homey-app/app.js`;
  const require = createRequire(path);
  delete require.cache[require.resolve(path)];
  const MaterialApp = require(path) as new () => Record<string, unknown> & { onInit(): Promise<void>; server: unknown };
  const app = new MaterialApp();
  const listeners = new Map<string, (args?: Record<string, unknown>) => Promise<unknown>>();
  const autocomplete = new Map<string, (query: string) => Promise<unknown>>();
  Object.assign(app, {
    log: () => {}, error: () => {},
    homey: { __: (key: string) => key, flow: { getActionCard: (id: string) => ({
      registerRunListener: (listener: (args?: Record<string, unknown>) => Promise<unknown>) => { listeners.set(id, listener); },
      registerArgumentAutocompleteListener: (name: string, listener: (query: string) => Promise<unknown>) => { autocomplete.set(`${id}:${name}`, listener); },
    }) } },
  });
  return { app, listeners, autocomplete };
}

test('every card has a title in both languages and an id of its own', () => {
  const { actions } = manifest.flow;
  expect(actions.map((card) => card.id)).toEqual(['night_on', 'night_off', 'theme_set', 'mode_set', 'wall_show', 'wall_wake', 'wall_message', 'wall_camera']);
  expect(actions.map((card) => card.title)).toEqual([
    { en: 'Switch the wall tablets to night', nl: 'Zet de wandtablets op nacht' }, { en: 'End the night on the wall tablets', nl: 'Haal de wandtablets uit de nacht' },
    { en: 'Set the theme of the house', nl: 'Zet het thema van het huis' }, { en: 'Set light or dark for the house', nl: 'Zet licht of donker voor het huis' },
    { en: 'Show a dashboard on a wall tablet', nl: 'Toon een dashboard op een wandtablet' }, { en: 'Wake a wall tablet', nl: 'Maak een wandtablet wakker' },
    { en: 'Show a message on a wall tablet', nl: 'Toon een bericht op een wandtablet' }, { en: 'Show a camera on a wall tablet', nl: 'Toon een camera op een wandtablet' },
  ]);
  expect(actions[2]).toMatchObject({ titleFormatted: { en: 'Set the theme of the house to [[theme]]', nl: 'Zet het thema van het huis op [[theme]]' }, args: [{ type: 'autocomplete', name: 'theme' }] });
  expect(actions[3]).toMatchObject({ titleFormatted: { en: 'Set the house to [[mode]]', nl: 'Zet het huis op [[mode]]' }, args: [{ type: 'dropdown', name: 'mode' }] });
  expect((actions[3]!.args![0] as unknown as { values: { id: string }[] }).values.map((value) => value.id)).toEqual(['light', 'dark', 'auto']);
});

test('every card does what it says', async () => {
  const { app, listeners } = await start();
  await app.onInit();
  expect([...listeners.keys()].sort()).toEqual(manifest.flow.actions.map((card) => card.id).sort());
  const setNight = vi.fn();
  app.server = { setNight };
  expect(await listeners.get('night_on')!()).toBe(true);
  expect(await listeners.get('night_off')!()).toBe(true);
  expect(setNight.mock.calls).toEqual([[true], [false]]);
});

test('the theme cards change the house, offer its themes, and say when a theme is gone', async () => {
  const { app, listeners, autocomplete } = await start();
  await app.onInit();
  const setHouseTheme = vi.fn((id: string) => id !== 't-gone000000000000');
  const setHouseMode = vi.fn();
  const themeChoices = vi.fn((query: string) => [{ id: 'glas', name: `Glas ${query}` }]);
  app.server = { setHouseTheme, setHouseMode, themeChoices };
  expect(await autocomplete.get('theme_set:theme')!('av')).toEqual([{ id: 'glas', name: 'Glas av' }]);
  expect(await listeners.get('theme_set')!({ theme: { id: 'glas', name: 'Glas' } })).toBe(true);
  await expect(listeners.get('theme_set')!({ theme: { id: 't-gone000000000000', name: 'Weg' } })).rejects.toThrow('flow.themeGone');
  expect(await listeners.get('mode_set')!({ mode: 'dark' })).toBe(true);
  await expect(listeners.get('mode_set')!({ mode: 'night' })).rejects.toThrow();
  expect([setHouseTheme.mock.calls, setHouseMode.mock.calls]).toEqual([[['glas'], ['t-gone000000000000']], [['dark']]]);
  for (const language of ['nl', 'en']) expect((JSON.parse(readFileSync(`homey-app/locales/${language}.json`, 'utf8')) as { flow: { themeGone: string } }).flow.themeGone).not.toBe('');
});

test('a card of an app that could not start says so', async () => {
  const { app, listeners } = await start();
  await app.onInit();
  app.server = null;
  await expect(listeners.get('night_on')!()).rejects.toThrow('flow.notRunning');
  for (const language of ['nl', 'en']) expect((JSON.parse(readFileSync(`homey-app/locales/${language}.json`, 'utf8')) as { flow: { notRunning: string } }).flow.notRunning).not.toBe('');
});

test('the card of a button is what the server asks for, with a name that somebody fills in', () => {
  const [card, ...rest] = manifest.flow.triggers;
  expect(rest).toEqual([]);
  expect(card).toMatchObject({
    id: BUTTON_CARD, args: [{ type: 'text', name: 'button' }], tokens: [{ name: 'device', type: 'string' }],
    title: { en: 'A dashboard button was pressed', nl: 'Er is op een dashboardknop gedrukt' },
    titleFormatted: { en: 'Dashboard button [[button]] was pressed', nl: 'Er is op de dashboardknop [[button]] gedrukt' },
  });
  // as the store asks of a card: short, without its own column in it, and with a word of explanation
  for (const language of ['en', 'nl']) {
    for (const text of [card!.title[language]!, card!.titleFormatted![language]!]) {
      expect(text.length).toBeLessThan(60);
      expect(text).not.toMatch(/\b(?:when|and|then|als|en|dan)\b|[()]/i);
    }
    expect(card!.hint![language]!.length).toBeGreaterThan(20);
  }
});

test('the cards of the wall tablets: which tablet, which dashboard, what message for how long', () => {
  const card = (id: string) => manifest.flow.actions.find((one) => one.id === id)!;
  expect(card('wall_show')).toMatchObject({ titleFormatted: { en: 'Show [[board]] on [[tablet]]', nl: 'Toon [[board]] op [[tablet]]' }, args: [{ type: 'autocomplete', name: 'tablet' }, { type: 'autocomplete', name: 'board' }] });
  expect(card('wall_wake')).toMatchObject({ titleFormatted: { en: 'Wake [[tablet]]', nl: 'Maak [[tablet]] wakker' }, args: [{ type: 'autocomplete', name: 'tablet' }] });
  expect(card('wall_message')).toMatchObject({ titleFormatted: { en: 'Show [[text]] on [[tablet]] [[for]]', nl: 'Toon [[text]] op [[tablet]], [[for]]' }, args: [{ type: 'autocomplete', name: 'tablet' }, { type: 'text', name: 'text' }, { type: 'dropdown', name: 'for' }] });
  const lengths = (card('wall_message').args![2] as unknown as { values: { id: string; title: Record<string, string> }[] }).values;
  expect(lengths.map((value) => value.id)).toEqual(['10', '30', '60', '300', 'ok']);
  expect(lengths.map((value) => value.title['nl'])).toEqual(['10 seconden lang', '30 seconden lang', '1 minuut lang', '5 minuten lang', 'tot iemand Oké tikt']);
  expect(lengths.map((value) => value.title['en'])).toEqual(['for 10 seconds', 'for 30 seconds', 'for 1 minute', 'for 5 minutes', 'until someone taps OK']);
  expect(card('wall_camera')).toMatchObject({ titleFormatted: { en: 'Show [[camera]] on [[tablet]] [[for]]', nl: 'Toon [[camera]] op [[tablet]], [[for]]' }, args: [{ type: 'autocomplete', name: 'tablet' }, { type: 'autocomplete', name: 'camera' }, { type: 'dropdown', name: 'for' }] });
  // as long as a message, closed with the button the tablet shows
  const watching = (card('wall_camera').args![2] as unknown as { values: { id: string; title: Record<string, string> }[] }).values;
  expect(watching.map((value) => value.id)).toEqual(['10', '30', '60', '300', 'ok']);
  expect(watching.map((value) => value.title['nl'])).toEqual(['10 seconden lang', '30 seconden lang', '1 minuut lang', '5 minuten lang', 'tot iemand Sluiten tikt']);
  expect(watching.map((value) => value.title['en'])).toEqual(['for 10 seconds', 'for 30 seconds', 'for 1 minute', 'for 5 minutes', 'until someone taps Close']);
  for (const language of ['en', 'nl'] as const) expect(watching.at(-1)!.title[language]).toContain(createTranslate(language)('wall.camera.close'));
  // the night of the wake card says the brightness with the name it has in the panel
  for (const language of ['en', 'nl'] as const) expect(card('wall_wake').hint![language]).toContain(createTranslate(language)('wall.screenDim'));
  for (const id of ['wall_show', 'wall_wake', 'wall_message', 'wall_camera']) {
    for (const language of ['en', 'nl']) {
      expect(card(id).hint![language]!.length).toBeGreaterThan(40);
      expect(card(id).titleFormatted![language]!.length).toBeLessThan(60);
    }
  }
});

test('the cards of the wall tablets offer the tablets and dashboards, send what is asked, and say why it did not happen', async () => {
  const { app, listeners, autocomplete } = await start();
  await app.onInit();
  const sent: unknown[] = [];
  const results: unknown[] = [];
  const server = {
    wallTablets: vi.fn((query: string) => [{ id: 'all', name: `Alle ${query}` }]),
    wallBoards: vi.fn((query: string) => [{ id: 'overview', name: `Overzicht ${query}` }]),
    wallCameras: vi.fn((query: string) => [{ id: 'cam-1', name: `Voordeur ${query}` }]),
    wallSend: vi.fn(async (target: string, action: unknown) => { sent.push([target, action]); return results.shift() ?? { ok: true }; }),
  };
  app.server = server;
  for (const id of ['wall_show', 'wall_wake', 'wall_message', 'wall_camera']) expect(await autocomplete.get(`${id}:tablet`)!('ha')).toEqual([{ id: 'all', name: 'Alle ha' }]);
  expect(await autocomplete.get('wall_show:board')!('')).toEqual([{ id: 'overview', name: 'Overzicht ' }]);
  expect(await autocomplete.get('wall_camera:camera')!('vo')).toEqual([{ id: 'cam-1', name: 'Voordeur vo' }]);
  const hal = { id: 'd1', name: 'Hal' };
  expect(await listeners.get('wall_show')!({ tablet: hal, board: { id: 'room:zone-1', name: 'Keuken' } })).toBe(true);
  expect(await listeners.get('wall_wake')!({ tablet: { id: 'all', name: 'Alle wandtablets' } })).toBe(true);
  expect(await listeners.get('wall_message')!({ tablet: hal, text: 'De deur', for: '30' })).toBe(true);
  expect(await listeners.get('wall_message')!({ tablet: hal, text: 'Tot straks', for: 'ok' })).toBe(true);
  const door = { id: 'cam-1', name: 'Voordeur' };
  expect(await listeners.get('wall_camera')!({ tablet: hal, camera: door, for: '60' })).toBe(true);
  expect(await listeners.get('wall_camera')!({ tablet: { id: 'all', name: 'Alle wandtablets' }, camera: door, for: 'ok' })).toBe(true);
  expect(sent).toEqual([
    ['d1', { do: 'show', board: 'room:zone-1' }], ['all', { do: 'wake' }],
    ['d1', { do: 'message', text: 'De deur', for: 30 }], ['d1', { do: 'message', text: 'Tot straks', for: 'ok' }],
    ['d1', { do: 'camera', deviceId: 'cam-1', for: 60 }], ['all', { do: 'camera', deviceId: 'cam-1', for: 'ok' }],
  ]);
  // what was not filled in, or is no choice, is not sent
  for (const [id, args] of [
    ['wall_wake', {}], ['wall_wake', { tablet: 'd1' }], ['wall_show', { tablet: hal }], ['wall_message', { tablet: hal, text: 'Hoi', for: '20' }], ['wall_message', { tablet: hal, for: '10' }],
    ['wall_camera', { tablet: hal, for: '10' }], ['wall_camera', { tablet: hal, camera: 'cam-1', for: '10' }], ['wall_camera', { tablet: hal, camera: door, for: '20' }], ['wall_camera', { tablet: hal, camera: door }],
  ] as const) await expect(listeners.get(id)!(args)).rejects.toThrow();
  expect(sent).toHaveLength(6);
  const locales = ['nl', 'en'].map((language) => (JSON.parse(readFileSync(`homey-app/locales/${language}.json`, 'utf8')) as { flow: Record<string, string> }).flow);
  for (const why of ['not-arrived', 'older', 'too-many', 'unpaired', 'not-wall', 'none-arrived', 'unknown-board', 'empty', 'no-camera-access', 'unknown-camera']) {
    results.push({ ok: false, why });
    await expect(listeners.get('wall_wake')!({ tablet: hal })).rejects.toThrow(`flow.wall-${why}`);
    for (const flow of locales) expect([why, flow[`wall-${why}`]?.length ?? 0]).not.toEqual([why, 0]);
  }
  expect(locales[0]!['wall-not-arrived']).toBe('Kwam niet aan op deze wandtablet.');
  expect(locales[1]!['wall-older']).toBe('This wall tablet still has an older version of the dashboard.');
  app.server = null;
  await expect(listeners.get('wall_wake')!({ tablet: hal })).rejects.toThrow('flow.notRunning');
  expect(await autocomplete.get('wall_wake:tablet')!('')).toEqual([]);
  expect(await autocomplete.get('wall_camera:camera')!('')).toEqual([]);
});
