import type { Device } from '../../homey/types';
import type { MessageKey, Translate } from '../../i18n';
import { keepsSeed, type DeviceLook, type HouseLook, type LookRole } from '../../theme/choose';
import { colourWord, lampSeed, lampStand } from '../../theme/live';
import type { FollowPlace, LooksLive } from '../../theme/live-doc';
import { isBase, VALUE_LAYERS, type ThemeFile } from '../../theme/look';
import type { CssFrom } from '../../theme/looks-doc';
import { rustigExpressive } from '../../theme/rustig-expressive';
import type { SkyMoment, SkyStand } from '../../theme/sky';
import { SKY_THEME } from '../../theme/starters';
import { LIMITS_LOOKS } from '../../theme/theme-file';
import type { ModePreference } from '../../theme/types';
import type { LookOption } from '../parts/look-picker';
import { poorList } from './all-values';
import type { LightOf } from './photo-lights';

/** Where a change in the theme panel goes: this device, or the whole house. */
export type LookTarget = 'device' | 'house';

/** What the theme panel shows as chosen: a theme, its base colour and light or dark. */
export interface LookChoice { theme: string; seed: string; mode: ModePreference }

/** The name of a theme as people read it: built-in styles in the language of the app. */
export function themeName(file: ThemeFile, t: Translate): string {
  if (isBase(file.id)) return t(`theme.style.${file.id}` as MessageKey);
  return file.name || t('theme.unnamed');
}

/** Someone else's theme: taken in, with CSS of someone else, or with a maker (from the gallery); a copy of one is too. */
export function isOfOther(file: ThemeFile, look: { cssFrom?: Readonly<Record<string, CssFrom>>; takenIn?: readonly string[] }): boolean {
  if (isBase(file.id)) return false;
  return file.maker !== '' || look.cssFrom?.[file.id] === 'other' || (look.takenIn ?? []).includes(file.id);
}

/** Whether a theme follows the sky or a lamp: what its base colour does comes before its values. */
export function themeFollows(id: string, live: LooksLive | undefined): 'sky' | 'lamp' | null {
  const theme = live?.themes && Object.hasOwn(live.themes, id) ? live.themes[id] : undefined;
  const sources = [theme?.seed, ...VALUE_LAYERS.flatMap((layer) => Object.values(theme?.[layer] ?? {}))].map((value) => value?.source);
  return sources.find((source) => source === 'sky' || source === 'lamp') ?? null;
}

/** The line under a theme's name. */
export function themeNote(file: ThemeFile, role: LookRole, t: Translate, live?: LooksLive): string {
  if (isBase(file.id)) return t(file.id === 'helder' ? 'theme.builtInHelder' : 'theme.builtIn');
  const source = themeFollows(file.id, live);
  const follows = source && t(source === 'sky' ? 'follow.noteSky' : 'follow.noteLamp');
  if (!file.maker) return follows ?? t(role === 'own' ? 'theme.ownMade' : 'theme.ofHouse');
  const by = t('theme.by', { maker: file.maker });
  return follows ? t('tile.join', { a: by, b: follows }) : by;
}

/** Where changes go now: a device of its own has no house, a device that may only use changes nothing of it. */
export function lookTarget(role: LookRole, device: DeviceLook): LookTarget {
  if (role === 'own') return 'device';
  if (role === 'use') return 'house';
  return device.followStyle && device.followMode ? 'house' : 'device';
}

/** The house where that says something of the look of this device, and otherwise the device itself; `follow`: whether it follows the house in that. */
const ownerOf = (role: LookRole, device: DeviceLook, house: HouseLook | null, follow: boolean): HouseLook | DeviceLook =>
  (house !== null && (role === 'use' ? !device.fromBefore || follow : role === 'edit' && follow) ? house : device);

/** Whose theme and base colour the panel shows; its colour is null as long as nobody chose one there. */
export const styleOwner = (role: LookRole, device: DeviceLook, house: HouseLook | null): HouseLook | DeviceLook => ownerOf(role, device, house, device.followStyle);

/** What the panel shows as chosen, field by field from the device or the house. */
export function lookChoice(role: LookRole, device: DeviceLook, house: HouseLook | null): LookChoice {
  const { theme, seed } = styleOwner(role, device, house);
  return { theme, seed: seed ?? rustigExpressive.color.defaultSeed, mode: ownerOf(role, device, house, device.followMode).mode };
}

/** The cards of the themes with the one to begin with after the built-in styles, as long as nobody has it and here it may be chosen. */
export function withStarter(options: readonly LookOption[], role: LookRole, t: Translate): LookOption[] {
  const { file, live } = SKY_THEME;
  if (role === 'use' || options.some(({ id }) => id === file.id)) return [...options];
  const builtIn = options.filter(({ id }) => isBase(id));
  const own = options.filter(({ id }) => !isBase(id));
  const values = Object.fromEntries(Object.entries(live.light!).map(([name, { colours }]) => [name, colours['day']!]));
  const full = own.length >= LIMITS_LOOKS.themes;
  return [...builtIn, {
    id: file.id, label: t('starter.sky'), note: t('follow.noteSky'), file, seed: file.seed!, mode: 'light', starter: true, live: { values },
    ...(full ? { disabled: true, reason: t('import.full') } : {}),
  }, ...own];
}

/** Whether to say that this theme looks its best when light and dark follow the sun, which it never changes by itself. */
export const asksForSun = ({ theme, mode }: LookChoice): boolean => theme === SKY_THEME.file.id && mode !== 'sun';

/** Where what the base colour follows is kept: with a theme that keeps its own colour, otherwise where the base colour goes. */
export function followSpot(role: LookRole, device: DeviceLook, file: ThemeFile): { place: FollowPlace; themeId?: string } {
  return keepsSeed(file) ? { place: 'theme', themeId: file.id } : { place: lookTarget(role, device) };
}

/** The sky as it is now; null while the hub gives no weather. */
export function skyWords(stand: SkyStand | null, t: Translate): string {
  if (!stand) return t('follow.skyNone');
  const name = (moment: SkyMoment): string => t(`follow.${moment}`).toLocaleLowerCase(t.locale);
  return stand.share === 0 ? t('follow.skyNow', { moment: name(stand.from) }) : t('follow.skyBetween', { from: name(stand.from), to: name(stand.to) });
}

/** The lamp the base colour follows as it is now; undefined is one that is not there, null that none was chosen. */
export function lampWords(lamp: Device | undefined | null, t: Translate): string {
  if (lamp === null) return t('follow.lampNone');
  const stand = lampStand(lamp);
  if (stand === 'off') return t('follow.lampOff');
  if (stand === 'gone') return t('follow.lampGone');
  if (stand === 'plain') return t('follow.lampPlain');
  return t('follow.lampNow', { colour: t(`colour.${colourWord(lampSeed(stand))}`) });
}

const MODE_KEYS: Record<ModePreference, MessageKey> = { light: 'theme.mode.light', dark: 'theme.mode.dark', auto: 'theme.mode.auto', sun: 'theme.mode.sun' };

/** "Glas, automatisch": a look in a few words. */
export function lookWords(theme: string, mode: ModePreference, themes: readonly ThemeFile[], t: Translate): string {
  const file = themes.find((item) => item.id === theme);
  return t('theme.lookName', { style: file ? themeName(file, t) : t('theme.style.rustig'), mode: t(MODE_KEYS[mode]).toLowerCase() });
}

/** In how many places text is hard to read with a theme in this colour, light or dark: a place counts once, and so does the photo behind the page. */
export const poorPlaces = (file: ThemeFile, seed: string, light?: LightOf): number => new Set(poorList(file, seed, light).map(({ id }) => id)).size;
