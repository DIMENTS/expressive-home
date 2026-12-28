import { describe, expect, test, vi } from 'vitest';
import { canViewCameras, createPairing, type StoredDevice } from '../../src/home-server/pairing';

function makePairing(initial: StoredDevice[] = []) {
  let saved: StoredDevice[] = initial;
  let seq = 0;
  const pairing = createPairing({
    load: () => saved,
    save: (devices) => { saved = devices; },
    now: () => 1_700_000_000_000,
    token: () => `tok-${++seq}`,
    code: () => `${100000 + seq}`,
    awayCode: () => `${10000000 + seq}`,
    fingerprint: (tok) => `fp-${tok}`,
  });
  return { pairing, getSaved: () => saved };
}

describe('pairing camera access', () => {
  test('local devices default to ON including migrated stored devices; cloud devices are always excluded', () => {
    const localStored: StoredDevice = {
      id: 'local-1', name: 'Kitchen tablet', role: 'use',
      pairedAt: '2026-12-01T00:00:00.000Z', lastSeen: '2026-12-01T00:00:00.000Z', fingerprint: 'fp-1',
    };
    const localOff: StoredDevice = {
      id: 'local-2', name: 'Hallway tablet', role: 'use', cameras: false,
      pairedAt: '2026-12-01T00:00:00.000Z', lastSeen: '2026-12-01T00:00:00.000Z', fingerprint: 'fp-2',
    };
    const cloudBad: StoredDevice = {
      id: 'cloud-1', name: 'Phone away', role: 'use', via: 'cloud', cameras: true,
      pairedAt: '2026-12-01T00:00:00.000Z', lastSeen: '2026-12-01T00:00:00.000Z', fingerprint: 'fp-3',
    };
    const { pairing } = makePairing([localStored, localOff, cloudBad]);
    const list = pairing.list();
    expect(canViewCameras(list[0]!)).toBe(true);
    expect(canViewCameras(list[1]!)).toBe(false);
    expect(canViewCameras(list[2]!)).toBe(false);
    expect('cameras' in list[2]!).toBe(false);
  });

  test('setCameras persists false, omits field when true, fires onCameras only on change, and rejects cloud devices', () => {
    const { pairing, getSaved } = makePairing([
      {
        id: 'local-1', name: 'Tablet', role: 'edit',
        pairedAt: '2026-12-01T00:00:00.000Z', lastSeen: '2026-12-01T00:00:00.000Z', fingerprint: 'fp-1',
      },
      {
        id: 'cloud-1', name: 'Phone', role: 'edit', via: 'cloud',
        pairedAt: '2026-12-01T00:00:00.000Z', lastSeen: '2026-12-01T00:00:00.000Z', fingerprint: 'fp-2',
      },
    ]);
    const listener = vi.fn();
    pairing.onCameras(listener);

    expect(pairing.setCameras('missing', false)).toBe(false);
    expect(pairing.setCameras('cloud-1', true)).toBe(false);
    expect(pairing.setCameras('cloud-1', false)).toBe(false);
    expect(listener).not.toHaveBeenCalled();

    // already true (default)
    expect(pairing.setCameras('local-1', true)).toBe(true);
    expect(listener).not.toHaveBeenCalled();

    expect(pairing.setCameras('local-1', false)).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenLastCalledWith('local-1', false);
    expect(getSaved().find((d) => d.id === 'local-1')?.cameras).toBe(false);

    expect(pairing.setCameras('local-1', true)).toBe(true);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(listener).toHaveBeenLastCalledWith('local-1', true);
    expect('cameras' in getSaved().find((d) => d.id === 'local-1')!).toBe(false);
  });
});
