import { expect, test, vi } from 'vitest';
import { probeNewWidgets, type RawWidgetManagers } from '../../src/inspect/widgets-probe';

const USER = (id: string, name: string, extra: Record<string, unknown>) => ({ id, name, role: 'owner', enabled: true, avatar: `https://example.invalid/${id}.png`, athomId: 'a1b2c3', ...extra });

/** A hub with made-up things in it; every name, text and id here must stay out of the measurement. */
function hub(over: Partial<Record<string, (args?: Record<string, unknown>) => unknown>> = {}): { raw: RawWidgetManagers; asked: string[]; heard: string[] } {
  const asked: string[] = [];
  const heard: string[] = [];
  const answers: Record<string, (args?: Record<string, unknown>) => unknown> = {
    'sessions.getSessionMe': () => ({ intersectedScopes: ['homey.mood.readonly', 'homey.logic.readonly', 'homey.user.readonly', 'homey.notifications.readonly', 'not a scope'] }),
    'moods.getMoods': () => ({
      'c0ffee00-0000-4000-8000-000000000001': { id: 'c0ffee00-0000-4000-8000-000000000001', name: 'Avondrust', zone: 'zone-woonkamer', preset: null, devices: {
        'dddddddd-0000-4000-8000-000000000001': { state: { onoff: true, dim: 0.4 } },
        'dddddddd-0000-4000-8000-000000000002': { state: { locked: true } },
      } },
      'c0ffee00-0000-4000-8000-000000000002': { id: 'c0ffee00-0000-4000-8000-000000000002', name: 'Filmavond', zone: 'zone-woonkamer', preset: 'movie', devices: {} },
    }),
    'logic.getVariables': () => ({
      v1: { id: 'v1', name: 'Vakantiestand', type: 'boolean', value: true },
      v2: { id: 'v2', name: 'Wasbeurten', type: 'number', value: 3 },
      v3: { id: 'v3', name: 'Streeftemperatuur', type: 'number', value: 20.5 },
      v4: { id: 'v4', name: 'Status', type: 'string', value: 'Iedereen weg bij Jansen' },
    }),
    'users.getUsers': () => ({
      u1: USER('u1', 'Marieke de Vries', { present: true, asleep: false }),
      u2: USER('u2', 'Jeroen', { present: null }),
      u3: USER('u3', 'Gast', { enabled: false }),
    }),
    'users.getUserMe': () => USER('u1', 'Marieke de Vries', { present: true, asleep: false }),
    'presence.getPresent': () => ({ value: false }),
    'presence.getAsleep': () => ({ value: false }),
    'notifications.getNotifications': () => ({
      n1: { id: 'n1', ownerUri: 'homey:app:com.example.wasmachine', ownerName: 'Wasmachine van Jansen', dateCreated: '2026-12-06T13:00:00.000Z', excerpt: 'De **wasmachine** is klaar' },
      n2: { id: 'n2', ownerUri: 'homey:manager:flow', ownerName: 'Flows', dateCreated: '2026-12-06T12:00:00.000Z', excerpt: 'Voordeur open\nsinds 10 min' },
      n3: { id: 'n3', ownerUri: 'homey:manager:flow', ownerName: 'Flows', dateCreated: '2026-12-06T11:00:00.000Z', excerpt: 'klaar' },
    }),
    'notifications.getOwners': () => ({ 'homey:manager:flow': { id: 'homey:manager:flow', name: 'Flows', enabled: true }, [`homey:app:${'x'.repeat(120)}`]: { id: `homey:app:${'x'.repeat(120)}`, name: 'Lange app', enabled: true } }),
    ...over,
  };
  const raw: RawWidgetManagers = {
    async call(manager, operation, args) {
      const name = `${manager}.${operation}`;
      asked.push(args ? `${name} ${JSON.stringify(args)}` : name);
      const answer = answers[name];
      if (!answer) throw Object.assign(new Error('Not Found'), { statusCode: 404 });
      return answer(args);
    },
    async listen(uri, onEvent) {
      heard.push(uri);
      if (uri === 'homey:manager:logic') { onEvent('variable.update'); onEvent('variable.update'); }
      if (uri === 'homey:manager:users') onEvent('user.update');
      return () => {};
    },
  };
  return { raw, asked, heard };
}

const SECRETS = ['Avondrust', 'Filmavond', 'zone-woonkamer', 'c0ffee00', 'dddddddd', 'Vakantiestand', 'Wasbeurten', 'Streeftemperatuur', 'Iedereen weg', 'Jansen',
  'Marieke', 'Jeroen', 'Gast', 'example.invalid', 'a1b2c3', 'wasmachine', 'Voordeur', 'sinds 10', 'Lange app', 'com.example', '20.5', 'u1', 'u2', 'v1', 'n1'];

test('the measurement tells shapes and counts of moods, Logic, users and notifications, and nothing of what or who', async () => {
  const { raw } = hub();
  const text = await probeNewWidgets(raw, 0);
  for (const secret of SECRETS) expect(text).not.toContain(secret);
  expect(text).toContain('rechten: homey.logic.readonly homey.mood.readonly homey.notifications.readonly homey.user.readonly');
  // moods: how many, their fields, how many devices, which states they set
  expect(text).toContain('moods: 2');
  expect(text).toContain('mood velden: devices id name preset zone');
  expect(text).toContain('apparaten per mood: 0 tot 2');
  expect(text).toContain('standen in moods: dim 1, locked 1, onoff 1');
  // Logic: per kind, and whole numbers or not
  expect(text).toContain('variabelen: 4 (ja/nee 1, getal 2, tekst 1)');
  expect(text).toContain('getallen: 1 heel, 1 met decimalen');
  expect(text).toContain('variabele velden: id name type value');
  // users: present and asleep as shapes, per user
  expect(text).toContain('gebruikers: 3 (ingeschakeld 2)');
  expect(text).toContain('present: waar 1, leeg 1, ontbreekt 1');
  expect(text).toContain('asleep: onwaar 1, ontbreekt 2');
  expect(text).toContain('rollen: owner 3');
  expect(text).toContain('gebruiker velden: asleep athomId avatar enabled id name present role');
  expect(text).toContain('ik: present waar, asleep onwaar');
  // notifications: how many, how long, which marks
  expect(text).toContain('meldingen: 3');
  expect(text).toContain('melding velden: dateCreated excerpt id ownerName ownerUri');
  expect(text).toContain('lengte tekst: 5 tot 26');
  expect(text).toContain('tekens: ** 1, regeleinde 1');
  expect(text).toContain('afzenders in meldingen: 2');
  expect(text).toContain('afzenders: 2 (langer dan 100 tekens: 1)');
});

test('without present on a user, presence is asked per enabled user, and only its shape is told', async () => {
  const { raw, asked } = hub();
  const text = await probeNewWidgets(raw, 0);
  expect(asked).toContain('presence.getPresent {"id":"u2"}');
  expect(asked).toContain('presence.getAsleep {"id":"u2"}');
  expect(asked).not.toContain('presence.getPresent {"id":"u3"}');
  expect(text).toContain('aanwezig per gebruiker: {value ja/nee}');
  expect(text).toContain('slaapt per gebruiker: {value ja/nee}');
});

test('a right the hub refuses is told by its code; the rest goes on', async () => {
  const refuse = () => { throw Object.assign(new Error('Missing Scopes'), { statusCode: 403 }); };
  const { raw } = hub({ 'moods.getMoods': refuse, 'users.getUsers': refuse });
  const text = await probeNewWidgets(raw, 0);
  expect(text).toContain('moods: fout 403');
  expect(text).toContain('gebruikers: fout 403');
  expect(text).toContain('variabelen: 4');
});

test('it listens to the four managers at once, and tells only the names of what came and how often', async () => {
  const { raw, heard } = hub();
  const text = await probeNewWidgets(raw, 0);
  expect(heard.sort()).toEqual(['homey:manager:logic', 'homey:manager:moods', 'homey:manager:notifications', 'homey:manager:users']);
  expect(text).toContain('nieuws logic in 0 s: variable.update 2');
  expect(text).toContain('nieuws users in 0 s: user.update 1');
  expect(text).toContain('nieuws moods in 0 s: niets');
});

test('lists may come as arrays too, and broken answers do not break the measurement', async () => {
  const { raw } = hub({
    'moods.getMoods': () => [{ id: 'x', name: 'Avondrust', devices: null }],
    'logic.getVariables': () => 'kapot',
    'notifications.getNotifications': () => [{ excerpt: 42 }],
  });
  const text = await probeNewWidgets(raw, 0);
  expect(text).toContain('moods: 1');
  expect(text).toContain('apparaten per mood: 0 tot 0');
  expect(text).toContain('variabelen: geen lijst');
  expect(text).toContain('meldingen: 1');
  expect(text).not.toContain('Avondrust');
});

test('it tells in which shape a mood holds its devices, and whether a device holds its states as a record', async () => {
  const text = await probeNewWidgets(hub().raw, 0);
  expect(text).toContain('apparaten van een mood als: record 2');
  expect(text).toContain('standen van een apparaat als: {…} 2');
  const listed = await probeNewWidgets(hub({ 'moods.getMoods': () => [{ id: 'x', devices: [{ id: 'd', state: [] }] }] }).raw, 0);
  expect(listed).toContain('apparaten van een mood als: lijst 1');
  expect(listed).toContain('standen van een apparaat als: lijst 1');
});

test('it tells the order of the notifications as given, and how many of their senders the list of senders knows', async () => {
  const text = await probeNewWidgets(hub().raw, 0);
  expect(text).toContain('volgorde meldingen: nieuwste eerst');
  expect(text).toContain('afzenders gevonden: 1 van 2');
  const mixed = await probeNewWidgets(hub({ 'notifications.getNotifications': () => [
    { ownerUri: 'homey:manager:flow', dateCreated: '2026-12-06T11:00:00.000Z' }, { ownerUri: 'homey:manager:flow', dateCreated: '2026-12-06T13:00:00.000Z' },
  ] }).raw, 0);
  expect(mixed).toContain('volgorde meldingen: oudste eerst');
  expect(mixed).toContain('afzenders gevonden: 1 van 1');
});

test('only plain names of news are told, never one that could hold an id', async () => {
  const { raw } = hub();
  const listen = raw.listen;
  raw.listen = async (uri, onEvent) => {
    if (uri === 'homey:manager:moods') { onEvent('c0ffee00-0000-4000-8000-000000000001'); onEvent('mood.update'); onEvent('mood:c0ffee00'); }
    return listen(uri, onEvent);
  };
  const text = await probeNewWidgets(raw, 0);
  expect(text).toContain('nieuws moods in 0 s: mood.update 1');
  expect(text).not.toContain('c0ffee00');
});

test('a listener that answers after the hub was given up on is stopped all the same', async () => {
  vi.useFakeTimers();
  try {
    const { raw } = hub();
    const stop = vi.fn();
    const listen = raw.listen;
    raw.listen = async (uri, onEvent) => {
      if (uri !== 'homey:manager:moods') return listen(uri, onEvent);
      return new Promise((done) => { setTimeout(() => done(stop), 20_000); });
    };
    const measured = probeNewWidgets(raw, 0);
    await vi.advanceTimersByTimeAsync(16_000);
    const text = await measured;
    expect(text).toContain('nieuws moods: fout');
    expect(stop).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(stop).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});
