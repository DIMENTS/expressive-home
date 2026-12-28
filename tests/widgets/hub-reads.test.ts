import { expect, test } from 'vitest';
import { moodsFrom } from '../../src/widgets/moods';
import { variablesFrom } from '../../src/widgets/logic';
import { usersFrom } from '../../src/widgets/people';
import { notificationsFrom, ownersFrom } from '../../src/widgets/timeline';

test('moods keep their id, name, room and per device the names of the states, in the order of the hub', () => {
  expect(moodsFrom({
    'm-2': { id: 'm-2', name: '  Avond ', zone: 'living', preset: null, devices: { 'd-1': { state: { onoff: true, dim: 0.4 } }, 'd-2': { state: { locked: true } } } },
    'm-1': { id: 'm-1', name: 'Film', zone: null, devices: {} },
  })).toEqual([
    { id: 'm-2', name: 'Avond', zone: 'living', devices: { 'd-1': ['onoff', 'dim'], 'd-2': ['locked'] } },
    { id: 'm-1', name: 'Film', zone: null, devices: {} },
  ]);
});

test('moods from the app on the hub come with the names of the states only, and read the same', () => {
  expect(moodsFrom([{ id: 'm-1', name: 'Nacht', zone: 'hall', devices: { 'd-2': ['locked'] } }]))
    .toEqual([{ id: 'm-1', name: 'Nacht', zone: 'hall', devices: { 'd-2': ['locked'] } }]);
});

test('broken moods are left out and broken parts of one are dropped', () => {
  expect(moodsFrom('kapot')).toEqual([]);
  expect(moodsFrom(null)).toEqual([]);
  expect(moodsFrom([null, { id: '', name: 'x' }, { id: 'm-1' }, { id: 'm-2', name: '   ' }, { id: '__proto__', name: 'x' },
    { id: 'm-3', name: 'Goed', zone: 42, devices: { 'd-1': null, 'd-2': { state: 'x' }, 'd-3': [1, 'onoff'] } }]))
    .toEqual([{ id: 'm-3', name: 'Goed', zone: null, devices: { 'd-1': [], 'd-2': [], 'd-3': ['onoff'] } }]);
});

test('a mood whose devices cannot be read sets something unknown: missing, empty, a list, or a device that cannot be named', () => {
  const read = (devices: unknown) => moodsFrom([{ id: 'm-1', name: 'Weg', zone: null, ...(devices === undefined ? {} : { devices }) }])[0]!.devices;
  expect(read(undefined)).toBeNull();
  expect(read(null)).toBeNull();
  expect(read([{ id: 'door', state: { locked: false } }])).toBeNull();
  expect(read('door')).toBeNull();
  expect(read({ '': { state: { locked: false } } })).toBeNull();
  expect(read({ 'd-1': { state: { onoff: true } }, ['x'.repeat(300)]: { state: { locked: false } } })).toBeNull();
  // as the app passes it on: still unknown on the page
  expect(moodsFrom(JSON.parse(JSON.stringify([{ id: 'm-1', name: 'Weg', zone: null, devices: null }])))[0]!.devices).toBeNull();
});

test('variables keep id, name, kind and a value of their own kind', () => {
  expect(variablesFrom({
    v1: { id: 'v1', name: 'Vakantie', type: 'boolean', value: true },
    v2: { id: 'v2', name: 'Wasbeurten', type: 'number', value: 3 },
    v3: { id: 'v3', name: 'Status', type: 'string', value: 'Iedereen weg' },
  })).toEqual([
    { id: 'v1', name: 'Vakantie', type: 'boolean', value: true },
    { id: 'v2', name: 'Wasbeurten', type: 'number', value: 3 },
    { id: 'v3', name: 'Status', type: 'string', value: 'Iedereen weg' },
  ]);
});

test('a variable with a value of another kind keeps no value; one of an unknown kind is left out; long text is cut', () => {
  expect(variablesFrom([
    { id: 'v1', name: 'A', type: 'boolean', value: 'ja' },
    { id: 'v2', name: 'B', type: 'number', value: Number.NaN },
    { id: 'v3', name: 'C', type: 'colour', value: '#fff' },
    { id: 'v4', name: 'D', type: 'string', value: 'x'.repeat(600) },
    { name: 'E', type: 'number', value: 1 },
  ])).toEqual([
    { id: 'v1', name: 'A', type: 'boolean', value: null },
    { id: 'v2', name: 'B', type: 'number', value: null },
    { id: 'v4', name: 'D', type: 'string', value: 'x'.repeat(500) },
  ]);
  expect(variablesFrom(42)).toEqual([]);
});

test('users keep only id, name, whether enabled, present and asleep: never a picture or an account', () => {
  const users = usersFrom({
    u1: { id: 'u1', name: 'Anna', role: 'owner', enabled: true, present: true, asleep: false, avatar: 'https://example.invalid/a.png', athomId: 'abc', inviteUrl: 'x' },
    u2: { id: 'u2', name: 'Bram', enabled: false, present: null },
    u3: { id: 'u3', name: '', present: 'ja' },
  });
  expect(users).toEqual([
    { id: 'u1', name: 'Anna', enabled: true, present: true, asleep: false },
    { id: 'u2', name: 'Bram', enabled: false, present: null, asleep: null },
    { id: 'u3', name: '', enabled: true, present: null, asleep: null },
  ]);
  expect(JSON.stringify(users)).not.toMatch(/example|abc|owner/);
});

test('people from the app on the hub come as a state, and read the same', () => {
  expect(usersFrom([
    { id: 'u1', name: 'Anna', state: 'home' }, { id: 'u2', name: 'Bram', state: 'away' },
    { id: 'u3', name: 'Cas', state: 'asleep' }, { id: 'u4', name: 'Dien', state: 'unknown' }, { id: 'u5', name: 'Eef', state: 'weird' },
  ])).toEqual([
    { id: 'u1', name: 'Anna', enabled: true, present: true, asleep: false },
    { id: 'u2', name: 'Bram', enabled: true, present: false, asleep: false },
    { id: 'u3', name: 'Cas', enabled: true, present: true, asleep: true },
    { id: 'u4', name: 'Dien', enabled: true, present: null, asleep: null },
    { id: 'u5', name: 'Eef', enabled: true, present: null, asleep: null },
  ]);
});

test('notifications keep id, sender, its name, when and the text; broken ones are left out', () => {
  expect(notificationsFrom({
    n1: { id: 'n1', ownerUri: 'homey:manager:flow', ownerName: 'Flows', dateCreated: '2026-12-06T13:00:00.000Z', excerpt: 'De **was** is klaar', priority: 'x' },
    n2: { id: 'n2', ownerUri: 'homey:app:com.example', ownerName: 42, dateCreated: 'gisteren', excerpt: 'x' },
    n3: { id: 'n3', ownerUri: 'homey:app:com.example', dateCreated: '2026-12-06T12:00:00.000Z', excerpt: 7 },
    n4: { id: 'n4', ownerUri: 'homey:app:com.example', dateCreated: '2026-12-06T11:00:00.000Z', excerpt: 'y'.repeat(1200) },
  })).toEqual([
    { id: 'n1', owner: 'homey:manager:flow', ownerName: 'Flows', at: Date.parse('2026-12-06T13:00:00.000Z'), text: 'De **was** is klaar' },
    { id: 'n4', owner: 'homey:app:com.example', ownerName: '', at: Date.parse('2026-12-06T11:00:00.000Z'), text: 'y'.repeat(1000) },
  ]);
  expect(notificationsFrom(undefined)).toEqual([]);
});

test('of a great many notifications, oldest first, the newest are read', () => {
  const many = Array.from({ length: 800 }, (_, i) => ({ id: `n${i}`, ownerUri: 'homey:manager:flow', dateCreated: new Date(Date.UTC(2026, 11, 7) + i * 60_000).toISOString(), excerpt: `Melding ${i}` }));
  expect(notificationsFrom(many).map((notice) => notice.id)).toContain('n799');
});

test('the senders the hub knows come with their id and name', () => {
  expect(ownersFrom({
    'homey:manager:flow': { id: 'homey:manager:flow', name: 'Flows', enabled: true },
    'homey:app:com.example': { name: '  Was ' },
    broken: 7,
  })).toEqual([{ id: 'homey:manager:flow', name: 'Flows' }, { id: 'homey:app:com.example', name: 'Was' }]);
  expect(ownersFrom([{ id: 'homey:manager:flow', name: '' }])).toEqual([{ id: 'homey:manager:flow', name: 'homey:manager:flow' }]);
});
