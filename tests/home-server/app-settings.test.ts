import { readFileSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

// The settings of the app on the hub: what app.json promises, api.js and app.js do, and every text is there in both languages.

type Texts = Record<string, Record<string, string>>;
const read = (path: string): string => readFileSync(`homey-app/${path}`, 'utf8');
const [nl, en] = ['nl', 'en'].map((language) => JSON.parse(read(`locales/${language}.json`)) as Texts);
const manifest = JSON.parse(read('app.json')) as { api: Record<string, { method: string; path: string }> };
const page = read('settings/index.html');

type Loader = { _load(request: string, ...rest: unknown[]): unknown };
const loader = Module as unknown as Loader;
const original = loader._load;
class App {}
beforeEach(() => {
  loader._load = (request, ...rest) => (request === 'homey' ? { App } : request === 'homey-api' ? {} : original.call(loader, request, ...rest));
});
afterEach(() => { loader._load = original; });

function load<T>(file: string): T {
  const path = `${process.cwd()}/homey-app/${file}`;
  const require = createRequire(path);
  delete require.cache[require.resolve(path)];
  return require(path) as T;
}

interface MaterialApp {
  server: unknown;
  getState(): Promise<Record<string, unknown>>;
  getCode(body: unknown): Promise<unknown>;
  setRole(id: string, role: unknown): unknown;
  renameDevice(id: string, name: unknown): Promise<unknown>;
  setFlowKey(key: unknown): Promise<unknown>;
  removeFlowKey(): unknown;
}
const app = (server: unknown): MaterialApp => Object.assign(new (load<new () => MaterialApp>('app.js'))(), { server });

test('every request of the settings has a place in the app', () => {
  const api = load<Record<string, (request: Record<string, unknown>) => Promise<unknown>>>('api.js');
  expect(Object.keys(api).sort()).toEqual(Object.keys(manifest.api).sort());
  // never for who Homey does not know, except the door for a device away from home, which keeps its own pairing
  expect(Object.entries(manifest.api).filter(([, route]) => 'public' in route).map(([name, route]) => [name, (route as { public?: unknown }).public])).toEqual([['sync', true]]);
  expect(manifest.api).toMatchObject({ getCode: { method: 'POST', path: '/code' }, setRole: { method: 'PUT', path: '/devices/:id' }, setFlowKey: { method: 'POST', path: '/flow-key' }, removeFlowKey: { method: 'DELETE', path: '/flow-key' } });
});

test('a key for flows goes to the server, and only what became of it comes back', async () => {
  const server = {
    connected: () => true, address: () => new Promise(() => {}), devices: () => [], codes: () => ({ scan: 'x' }), buttons: () => ['Film'],
    flowKey: () => 'works', setFlowKey: vi.fn(async () => 'works'), removeFlowKey: vi.fn(), recording: () => true, appLive: () => ({ state: 'on', apps: 2 }),
    calendars: () => ({ calendars: [], app: 'none' }),
  };
  const homey = { app: app(server) };
  const api = load<Record<string, (request: Record<string, unknown>) => Promise<unknown>>>('api.js');
  expect(await api['setFlowKey']!({ homey, body: { key: 'een sleutel' } })).toEqual({ result: 'works' });
  expect(server.setFlowKey).toHaveBeenCalledWith('een sleutel');
  expect(await api['setFlowKey']!({ homey, body: null })).toEqual({ result: 'works' });
  await api['removeFlowKey']!({ homey });
  expect(server.removeFlowKey).toHaveBeenCalledOnce();
  expect(await api['getState']!({ homey })).toEqual({ running: true, connected: true, devices: [], hasCameras: false, flowKey: 'works', codes: { scan: 'x' }, away: null, buttons: ['Film'], recording: true, appLive: { state: 'on', apps: 2 }, calendars: { calendars: [], app: 'none' } });
});

test('a calendar link goes to the server with its name, and only what became of it comes back; one is removed by its id', async () => {
  const server = { addCalendar: vi.fn(async () => ({ ok: true, id: 'c-1', problem: null })), removeCalendar: vi.fn(() => 'removed') };
  const homey = { app: app(server) };
  const api = load<Record<string, (request: Record<string, unknown>) => Promise<unknown>>>('api.js');
  expect(await api['addCalendar']!({ homey, body: { link: 'https://example.com/secret.ics', name: 'Gezin' } })).toEqual({ ok: true, id: 'c-1', problem: null });
  expect(server.addCalendar).toHaveBeenCalledWith('https://example.com/secret.ics', 'Gezin');
  expect(await api['removeCalendar']!({ homey, params: { id: 'c-1' } })).toEqual({ result: 'removed' });
  expect(manifest.api).toMatchObject({ addCalendar: { method: 'POST', path: '/calendars' }, removeCalendar: { method: 'DELETE', path: '/calendars/:id' } });
});

test('a code is asked for with a slot, a right and whether it has to be a new one', async () => {
  const server = { code: vi.fn(async () => ({ code: '123456' })) };
  const homey = { app: app(server) };
  const api = load<Record<string, (request: Record<string, unknown>) => Promise<unknown>>>('api.js');
  expect(await api['getCode']!({ homey, body: { slot: 'here', role: 'use', fresh: true } })).toEqual({ code: '123456' });
  // as the settings of version 0.1.0 ask for it, and the least of all
  for (const body of [{ role: 'edit' }, {}, null]) await api['getCode']!({ homey, body });
  expect(server.code.mock.calls).toEqual([['here', 'use', true], ['scan', 'edit', false], ['scan', null, false], ['scan', null, false]]);
  for (const body of [{ slot: 'x' }, { role: 'admin' }, { slot: '__proto__' }]) await expect(api['getCode']!({ homey, body })).rejects.toThrow();
});

test('the right of a device is one of two', async () => {
  const server = { setRole: vi.fn(() => true) };
  const homey = { app: app(server) };
  const api = load<Record<string, (request: Record<string, unknown>) => Promise<unknown>>>('api.js');
  expect(await api['setRole']!({ homey, params: { id: 'd1' }, body: { role: 'edit' } })).toBe(true);
  expect(server.setRole).toHaveBeenCalledWith('d1', 'edit');
  for (const body of [{ role: 'admin' }, {}, null]) await expect(api['setRole']!({ homey, params: { id: 'd1' }, body })).rejects.toThrow();
});

test('without a server there is nothing to set', async () => {
  const stopped = app(null);
  await expect(stopped.setFlowKey('x')).rejects.toThrow();
  await expect(stopped.getCode({})).rejects.toThrow();
  expect(() => stopped.setRole('d1', 'use')).toThrow();
  expect(await stopped.getState()).toMatchObject({ running: false });
});

test('both languages have every text the settings use', () => {
  const keys = (texts: Texts) => Object.entries(texts).flatMap(([group, values]) => Object.keys(values).map((key) => `${group}.${key}`));
  expect(keys(nl!)).toEqual(keys(en!));
  for (const texts of [nl!, en!]) for (const value of Object.values(texts).flatMap((group) => Object.values(group))) expect(value.trim()).not.toBe('');
  const used = [...page.matchAll(/data-i18n="settings\.([\w-]+)"/g), ...page.matchAll(/\bt\('([\w-]+)'[,)]/g)].map((match) => match[1]!);
  expect(used.filter((key) => !(key in nl!['settings']!))).toEqual([]);
  // what is said of a key, by what the app calls it
  for (const state of ['none', 'works', 'wide', 'refused']) expect(nl!['settings']).toHaveProperty(`flowKey-${state}`);
  for (const result of ['not-a-key', 'refused', 'no-right', 'unreachable']) expect(nl!['settings']).toHaveProperty(`flowKeyFailed-${result}`);
  // how the live news of widgets of apps is doing, under a key that may do everything
  for (const state of ['idle', 'waiting', 'on', 'on-one', 'refused']) for (const texts of [nl!, en!]) expect(texts['settings']).toHaveProperty(`live-${state}`);
  expect(nl!['settings']!['live-on']).toContain('__apps__');
  expect(page).toMatch(/id="liveState"[^>]*aria-live="polite"/);
});

test('every value the settings fill in stands in both languages the way Homey fills it in', () => {
  // Homey replaces __name__ and nothing else; {name} would be shown as it is
  const filled = [...page.matchAll(/\bt\('([\w-]+)',\s*\{([^}]*)\}/g)].map((match) => ({ key: match[1]!, tokens: [...match[2]!.matchAll(/(\w+)\s*:/g)].map((token) => token[1]!) }));
  expect(filled.map(({ key }) => key)).toEqual(expect.arrayContaining(['until', 'paired', 'calendarCount', 'calendarRemove', 'calendarConfirm']));
  for (const texts of [nl!, en!]) {
    for (const { key, tokens } of filled) for (const token of tokens) expect(texts['settings']![key], `${key}: ${token}`).toContain(`__${token}__`);
    for (const value of Object.values(texts).flatMap((group) => Object.values(group))) expect(value).not.toMatch(/\{\w+\}/);
  }
});

test('what somebody types as a key is not shown and not kept by a browser', () => {
  const input = /<input[^>]*id="key"[^>]*>/.exec(page)![0];
  expect(input).toContain('type="password"');
  expect(input).toContain('autocomplete="off"');
  // what became of it is read out with the field
  expect(input).toContain('aria-describedby="keyResult"');
});

test('the app has one name, in every place somebody sees it', () => {
  const app = JSON.parse(read('app.json')) as { id: string; name: Record<string, string>; author: { name: string } };
  expect(app.author).toEqual({ name: 'DIMENTS' });
  expect([app.id, app.name]).toEqual(['app.expressive.home', { en: 'Expressive Home', nl: 'Expressive Home' }]);
  for (const path of ['app.json', 'app.js', 'package.json', 'locales/nl.json', 'locales/en.json', 'settings/index.html', 'README.txt', 'README.nl.txt']) expect([path, /material.?(?:homey|dashboard)/i.test(read(path))]).toEqual([path, false]);
});

test('the settings only use the styles that Homey has', () => {
  const known = ['homey-header', 'homey-title', 'homey-button-primary-full', 'homey-button-secondary-shadow', 'homey-button-danger-shadow', 'homey-button-small', 'homey-form-fieldset', 'homey-form-legend', 'homey-form-label', 'homey-form-input', 'homey-form-select', 'homey-form-checkbox', 'homey-form-checkbox-input', 'homey-form-checkbox-checkmark', 'homey-form-checkbox-text'];
  const used = [...page.matchAll(/homey-(?:button|form|header|title)[\w-]*/g)].map((match) => match[0]);
  expect(used.length).toBeGreaterThan(10);
  expect([...new Set(used)].filter((name) => !known.includes(name))).toEqual([]);
});

test('what stands on the settings is never made from text', () => {
  expect(page).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\sstyle="/);
});

test('recording what Homey does not keep is switched on and off, and wiped, from the settings', async () => {
  expect(manifest.api['setRecording']).toEqual({ method: 'PUT', path: '/recording' });
  expect(manifest.api['wipeRecording']).toEqual({ method: 'DELETE', path: '/recording' });
  expect(manifest.api).not.toHaveProperty('measureHistory');
  const server = { setRecording: vi.fn(), wipeRecording: vi.fn(async () => {}), recording: () => true };
  const homey = { app: app(server) };
  const api = load<Record<string, (request: Record<string, unknown>) => Promise<unknown>>>('api.js');
  await api['setRecording']!({ homey, body: { on: false } });
  expect(server.setRecording).toHaveBeenCalledWith(false);
  await expect(api['setRecording']!({ homey, body: { on: 'ja' } })).rejects.toThrow();
  await api['wipeRecording']!({ homey });
  expect(server.wipeRecording).toHaveBeenCalledOnce();
  expect(page).toMatch(/<input[^>]*id="record"[^>]*type="checkbox"/);
  expect(page).toMatch(/<button[^>]*id="wipe"[^>]*data-i18n="settings\.recordWipe"/);
  expect(page).not.toContain('/history/measure');
});

test('the page is one list of sections, without anything folded away, with three choices for the key for flows', () => {
  const legends = [...page.matchAll(/<legend class="homey-form-legend" data-i18n="settings\.([\w-]+)"/g)].map((match) => match[1]);
  expect(legends.filter((key) => ['devices', 'here', 'flows', 'record', 'night', 'help'].includes(key!))).toEqual(['devices', 'here', 'flows', 'record', 'night', 'help']);
  expect(page).not.toContain('<details');
  const levels = [...page.matchAll(/<input[^>]*name="level"[^>]*value="(\w+)"/g)].map((match) => match[1]);
  expect(levels).toEqual(['none', 'flows', 'full']);
  for (const key of ['levelNone', 'levelNoneText', 'levelFlows', 'levelFlowsText', 'levelFull', 'levelFullText', 'flowsStep2Full', 'help', 'helpText']) {
    expect([key, nl!['settings']![key]?.length ?? 0]).not.toEqual([key, 0]);
    expect([key, en!['settings']![key]?.length ?? 0]).not.toEqual([key, 0]);
  }
});

test('the door passes only the body of a request to the server, and says so when the server is not running', async () => {
  const seen: unknown[] = [];
  const server = { door: (body: unknown) => { seen.push(body); return { error: 'not-paired' }; } };
  const api = load<Record<string, (request: Record<string, unknown>) => Promise<unknown>>>('api.js');
  expect(manifest.api['sync']).toEqual({ method: 'POST', path: '/sync', public: true });
  const homey = { app: app(server) };
  expect(await api['sync']!({ homey, body: { call: 'session', token: 't' }, query: { x: '1' }, params: {} })).toEqual({ error: 'not-paired' });
  expect(seen).toEqual([{ call: 'session', token: 't' }]);
  expect(await api['sync']!({ homey: { app: app(null) }, body: { call: 'session' } })).toEqual({ error: 'not-running' });
  expect(await api['sync']!({ homey: { app: app({ door: () => { throw new Error('geheim'); } }) }, body: {} })).toEqual({ error: 'bad' });
  // the server answers later; what goes wrong then is not passed on either
  expect(await api['sync']!({ homey: { app: app({ door: async () => { throw new Error('geheim'); } }) }, body: {} })).toEqual({ error: 'bad' });
  expect(await api['sync']!({ homey: { app: app({ door: async () => ({ ok: true }) }) }, body: {} })).toEqual({ ok: true });
});

test('a code for a phone away from home is asked for on purpose, with a right; what became of it is in the state', async () => {
  const server = {
    awayCode: vi.fn(() => ({ code: '12345678', role: 'use', expiresAt: 1, serial: 's' })), awayCodes: () => ({ open: null, used: { serial: 's', name: 'Telefoon' } }),
    connected: () => true, devices: () => [{ id: 'd1', name: 'Telefoon', role: 'use', via: 'cloud' }], flowKey: () => 'none', codes: () => ({}), buttons: () => [], recording: () => true, appLive: () => ({}), calendars: () => ({ calendars: [], app: 'none' }),
  };
  const homey = { app: app(server) };
  const api = load<Record<string, (request: Record<string, unknown>) => Promise<unknown>>>('api.js');
  expect(await api['getCode']!({ homey, body: { slot: 'away' } })).toEqual({ code: '12345678', role: 'use', expiresAt: 1, serial: 's' });
  await api['getCode']!({ homey, body: { slot: 'away', role: 'edit' } });
  expect(server.awayCode.mock.calls).toEqual([[null], ['edit']]);
  await expect(api['getCode']!({ homey, body: { slot: 'away', role: 'admin' } })).rejects.toThrow();
  expect(await api['getState']!({ homey })).toMatchObject({ away: { open: null, used: { name: 'Telefoon' } }, devices: [{ via: 'cloud' }] });
});

test('the state says whether the hub has cameras, so the right to view them is only asked where there are any', async () => {
  const base = {
    connected: () => true, devices: () => [], flowKey: () => 'none', codes: () => ({}), buttons: () => [], recording: () => true, appLive: () => ({}), calendars: () => ({ calendars: [], app: 'none' }),
  };
  expect(await app({ ...base, hasCameras: () => true }).getState()).toMatchObject({ hasCameras: true });
  expect(await app({ ...base, hasCameras: () => false }).getState()).toMatchObject({ hasCameras: false });
  // the checkbox stays away when the hub has no camera, and for a device paired through the cloud
  expect(page).toMatch(/camWrap\.hidden = now\.via === 'cloud' \|\| !hasCameras;/);
});

test('the settings have a way to pair a phone for away from home, and mark a device paired through the cloud', () => {
  expect(page).toMatch(/<button[^>]*id="away"[^>]*data-i18n="settings\.away"/);
  expect(page).toMatch(/id="awayCode"/);
  expect(page).toContain("t('cloud')");
  for (const key of ['away', 'awayIntro', 'awayUse', 'awayEdit', 'awayUntil', 'awayUsed', 'awayFresh', 'cloud']) {
    expect([key, nl!['settings']![key]?.length ?? 0]).not.toEqual([key, 0]);
    expect([key, en!['settings']![key]?.length ?? 0]).not.toEqual([key, 0]);
  }
  // what that phone then has besides the dashboards
  expect(nl!['settings']!['awayIntro']).toContain('Widgets van apps op je dashboards werken daar dan ook, de Agenda toont er de titels en tijden van je afspraken, en Wie is thuis toont er per persoon de naam en of die thuis is. Wie die telefoon in handen heeft, ziet dus ook wanneer iedereen weg is.');
  expect(en!['settings']!['awayIntro']).toContain('Widgets of apps on your dashboards then work there too, the calendar shows the titles and times of your appointments, and Who’s home shows each person’s name and whether they are home. So whoever holds that phone can also see when everyone is out.');
  // lists can be changed there, and what was fetched there does not stay behind
  expect(nl!['settings']!['awayIntro']).toContain('Lijstjes zijn daar ook bij te werken, behalve waar je dat uitzet. Eigen foto’s en letters zijn daar ook te zien; na ontkoppelen zijn ze er weg.');
  expect(en!['settings']!['awayIntro']).toContain('Lists can be updated there too, except where you switch that off. Your own photos and fonts can be seen there too; after unpairing they are gone.');
  // and the calendars say the same
  expect(nl!['settings']!['calendarsText']).not.toMatch(/alleen thuis/i);
  expect(nl!['settings']!['calendarsText']).toContain('op een telefoon die voor onderweg gekoppeld is, alleen de titels en tijden');
  expect(en!['settings']!['calendarsText']).not.toMatch(/at home only/i);
  expect(en!['settings']!['calendarsText']).toContain('on a phone paired for away from home, only their titles and times');
});

test('the measuring of the new widgets was for a test version only: the app has none of it', async () => {
  expect(manifest.api).not.toHaveProperty('measureWidgets');
  const api = load<Record<string, unknown>>('api.js');
  expect(api).not.toHaveProperty('measureWidgets');
  expect(read('app.js')).not.toMatch(/measure/i);
  expect(page).not.toMatch(/measure/i);
  for (const texts of [nl!, en!]) expect(Object.keys(texts['settings']!).filter((key) => /measur/i.test(key))).toEqual([]);
  await expect(app(null).getState()).resolves.not.toHaveProperty('measuredWidgets');
});

test('a paired device gets another name in the settings, for the flow cards; only text goes to the server', async () => {
  expect(manifest.api).toMatchObject({ renameDevice: { method: 'PUT', path: '/devices/:id/name' } });
  const server = { renameDevice: vi.fn((_id: string, name: string) => name !== 'nee') };
  const homey = { app: app(server) };
  const api = load<Record<string, (request: Record<string, unknown>) => Promise<unknown>>>('api.js');
  expect(await api['renameDevice']!({ homey, params: { id: 'd1' }, body: { name: 'Hal' } })).toBe(true);
  expect(server.renameDevice).toHaveBeenCalledWith('d1', 'Hal');
  for (const body of [{ name: 7 }, {}, null]) await expect(api['renameDevice']!({ homey, params: { id: 'd1' }, body })).rejects.toThrow();
  await expect(app(null).renameDevice('d1', 'Hal')).rejects.toThrow();
  // the name is a field of its own on every row, with a label that says whose it is
  expect(page).toContain("call('PUT', '/devices/' + encodeURIComponent(id) + '/name', { name: ");
  expect(page).toContain("t('nameOf', { name: now.name })");
  expect(nl!['settings']!['nameOf']).toBe('Naam van __name__ in flows');
  expect(en!['settings']!['nameOf']).toBe('Name of __name__ in flows');
});
