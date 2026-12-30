/** The icons with parts that move while their device is on. */
export type LivingName = 'fan' | 'washer' | 'dishwasher' | 'robot' | 'lamp' | 'heating' | 'charging' | 'sun' | 'rain' | 'snow' | 'wind' | 'music';

/** The icon that moves for one of ours. A lock, a garage door, a detector and an alarm are not in it: those stand still, always. */
const MOVES: ReadonlyMap<string, LivingName> = new Map([
  ['mode_fan', 'fan'], ['local_laundry_service', 'washer'], ['dishwasher', 'dishwasher'], ['cleaning_services', 'robot'],
  ['lightbulb', 'lamp'], ['mode_heat', 'heating'], ['ev_station', 'charging'],
  ['sunny', 'sun'], ['rainy', 'rain'], ['weather_snowy', 'snow'], ['air', 'wind'],
  ['speaker', 'music'], ['music_note', 'music'],
]);

/** The icon that moves in place of this one while its device is on, or null when it stays as it is. */
export const livingFor = (icon: string, on: boolean): LivingName | null => (on ? MOVES.get(icon) ?? null : null);

/** With a set of icons by others there are no loose parts: of these the whole icon turns, */
export const TURNS: ReadonlySet<LivingName> = new Set<LivingName>(['fan', 'washer']);
/** and of these it fades and comes back; all others stand still. */
export const PULSES: ReadonlySet<LivingName> = new Set<LivingName>(['lamp', 'charging']);

/** The drawings and their motion, a part of the app of its own: asked for once they are switched on. */
export const readLiving = (): Promise<Pick<typeof import('./drawings'), 'LIVING' | 'livingStyles'>> => import('./drawings');
