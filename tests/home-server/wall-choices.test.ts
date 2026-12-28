import { expect, test } from 'vitest';
import { boardChoices, cameraChoices, tabletChoices } from '../../src/home-server/wall-choices';
import type { PairedDevice } from '../../src/home-server/pairing';
import { createTranslate } from '../../src/i18n';
import { OVERVIEW_ID, roomBoardId, ROOMS_ID } from '../../src/layout/types';
import { camperSnapshot } from '../helpers/fake-hub';
import { board, hubLayout, overview } from '../helpers/layout';
import { cameras } from '../helpers/cameras';

// What the flow cards of the wall tablets offer to choose from while somebody types.

const nl = createTranslate('nl');
const en = createTranslate('en');
const device = (id: string, name: string, more: Partial<PairedDevice> = {}): PairedDevice => ({
  id, name, role: 'use', pairedAt: '2026-12-06T09:00:00.000Z', lastSeen: '2026-12-07T13:02:00.000Z', ...more,
});

test('all wall tablets first, then the devices at home, the wall tablets among them first; none paired from outside', () => {
  const devices = [
    device('d1', 'Telefoon'), device('d2', 'Keuken', { wallSeen: '2026-12-07T08:00:00.000Z' }), device('d3', 'Weg', { via: 'cloud' }),
    device('d4', 'Hal', { wallSeen: '2026-12-07T08:00:00.000Z' }),
  ];
  expect(tabletChoices(devices, '', nl, 'Europe/Amsterdam')).toEqual([
    { id: 'all', name: 'Alle wandtablets', description: 'Die nu het rustbeeld aan hebben' },
    { id: 'd4', name: 'Hal (wandtablet)', description: 'Gekoppeld op 6 december · laatst gezien 7 december 14:02' },
    { id: 'd2', name: 'Keuken (wandtablet)', description: 'Gekoppeld op 6 december · laatst gezien 7 december 14:02' },
    { id: 'd1', name: 'Telefoon', description: 'Gekoppeld op 6 december · laatst gezien 7 december 14:02' },
  ]);
  expect(tabletChoices(devices, 'KEU', nl, 'Europe/Amsterdam').map((choice) => choice.id)).toEqual(['d2']);
  expect(tabletChoices(devices, 'wall', en, 'UTC').map((choice) => choice.name)).toEqual(['All wall tablets', 'Hal (wall tablet)', 'Keuken (wall tablet)']);
  expect(tabletChoices([device('d1', 'Hal')], '', en, 'UTC')[1]!.description).toBe('Paired on 6 December · last seen 7 December 13:02');
  // a device kept by an older version knows no day of pairing
  expect(tabletChoices([device('d1', 'Oud', { pairedAt: '' })], 'oud', nl, 'UTC')).toEqual([{ id: 'd1', name: 'Oud', description: 'Laatst gezien 7 december 13:02' }]);
});

test('the dashboards of the house, then the rooms screen and its rooms as the page has them', () => {
  const house = camperSnapshot();
  const layout = hubLayout([overview(null), board('kitchen', [], { name: 'Keuken' }), board('d-2', [])]);
  const choices = boardChoices(layout, house, '', nl);
  expect(choices.slice(0, 4)).toEqual([
    { id: OVERVIEW_ID, name: 'Overzicht' }, { id: 'kitchen', name: 'Keuken' }, { id: 'd-2', name: 'Nieuw dashboard' }, { id: ROOMS_ID, name: 'Kamers' },
  ]);
  const rooms = choices.slice(4);
  expect(rooms.length).toBeGreaterThan(1);
  for (const room of rooms) expect(room).toEqual({ id: expect.stringMatching(/^room:/), name: expect.any(String), description: 'Kamer' });
  expect(rooms.map((room) => room.id)).toContain(roomBoardId(Object.values(house.devices)[0]!.zoneId!));
  expect(boardChoices(layout, house, 'keu', nl).map((choice) => choice.id)).toEqual(['kitchen']);
  // the rooms screen hidden, or not known yet: the dashboards alone
  expect(boardChoices(hubLayout([overview(null)], { rooms: false }), house, '', en)).toEqual([{ id: OVERVIEW_ID, name: 'Overview' }]);
  expect(boardChoices(null, null, '', en)).toEqual([{ id: OVERVIEW_ID, name: 'Overview' }]);
});

test('the cameras of the house by name, with what each is and where; nothing else, nor a doorbell without a picture', () => {
  const house = camperSnapshot();
  const zone = Object.values(house.zones)[0]!;
  const snapshot = {
    ...house,
    devices: {
      ...house.devices,
      [cameras.mains().id]: cameras.mains({ zoneId: zone.id }),
      [cameras.doorbellDual().id]: cameras.doorbellDual({ name: 'Voordeur' }),
      [cameras.doorbellButtonOnly().id]: cameras.doorbellButtonOnly(),
      [cameras.speakerWithAlbumArt().id]: cameras.speakerWithAlbumArt(),
      unnamed: cameras.battery({ id: 'unnamed', name: ' ' }),
    },
  };
  expect(cameraChoices(snapshot, '', nl)).toEqual([
    { id: 'cam-driveway', name: 'Driveway', description: `Camera · ${zone.name}` },
    { id: 'unnamed', name: 'Naamloos apparaat', description: 'Camera' },
    { id: 'doorbell-front', name: 'Voordeur', description: 'Deurbel' },
  ]);
  expect(cameraChoices(snapshot, 'deur', en)).toEqual([{ id: 'doorbell-front', name: 'Voordeur', description: 'Doorbell' }]);
  expect(cameraChoices(null, '', nl)).toEqual([]);
  expect(cameraChoices(house, '', nl)).toEqual([]);
});
