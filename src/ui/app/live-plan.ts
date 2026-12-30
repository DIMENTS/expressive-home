import type { HubLayout } from '../../layout/types';
import { liveLampName } from '../../theme/bases';
import type { ChosenLook } from '../../theme/choose';
import { resolveMode } from '../../theme/engine';
import { followedIn } from '../../theme/live';
import { followOf, type DeviceFollow, type LooksLive } from '../../theme/live-doc';
import { liveSlots, type LiveSource, type LiveTheme } from '../../theme/live-file';
import { VALUE_LAYERS } from '../../theme/look';
import type { Pair } from '../../theme/legible';
import { ratioUnder, type LightMap } from '../../theme/photo-light';
import { layerOf, pairsOn, type Under } from '../../theme/photo-pairs';
import { computeLook, overPhoto, overPhotoTokens, type Style } from '../../theme/styles';
import type { Mode, ShownSettings } from '../../theme/types';
import { coloursKey } from '../own-css';
import { follows, type LivePlan } from './live-look';

// Whether the colours of this page follow something now, and what: the one place with every reason that they do not.

/** A photo behind texts of the page: `id` is the number of its file, which always has the same contents, `veil` how strong the one over it is in percent, and `light` how light it is, null for not known. */
export interface PhotoBehind { id: string; under: Under; veil: number; light: LightMap | null }

export interface LiveFacts {
  /** The safe page. */
  safe: boolean;
  /** High contrast on this device. */
  contrast: boolean;
  /** This device has colours that live turned off. */
  off: boolean;
  /** Night on a tablet on the wall: the page is dark then. */
  night: boolean;
  /** The pairing screen is there. */
  pairing: boolean;
  /** One moment of a look that is being made is shown, or nothing of the moment: all else has the fixed colours. */
  changing: boolean;
  /** That look is only tried out. A theme that goes with the house as it would when it is kept is not told here. */
  trying: boolean;
  /** The look of the page, what is followed, and the devices in its places. */
  chosen: ChosenLook; live: LooksLive | undefined; device: DeviceFollow | null; slots: Pick<HubLayout, 'themeSlots' | 'houseSlots'>;
  /** The fixed look, as it is on the page without all of this. */
  style: Style; settings: ShownSettings;
  /** Whether the device asks for dark. */
  dark: boolean;
  /** Whether it draws sparingly. */
  calm: boolean;
  photos: readonly PhotoBehind[];
  /** The places of the templates of this look, and all own CSS of it and of those. */
  lamps?: { slots: readonly string[]; css: readonly string[] };
  /** What a theme that is being made follows, while its window is open: one moment of it can be tried out then. */
  draft?: LiveTheme;
}

/** What a theme goes with, its base colour among it. */
export const followedSources = (live: LiveTheme | undefined): LiveSource[] =>
  (live ? [...(live.seed ? [live.seed] : []), ...VALUE_LAYERS.flatMap((layer) => Object.values(live[layer] ?? {}))].map(({ source }) => source) : []);

const PAGE = 'page-bg';
/** A value with the colours of the theme written out in it, so that it is the same whatever becomes of those. */
const writtenOut = (value: string, tokens: Record<string, string>): string => value.replace(/var\((--c-[a-z-]+)\)/g, (whole, name: string) => tokens[name] ?? whole);

/** The style with the ground of the page as it is in the fixed colours, over a photo: that covers it, and its veil was measured with that one. */
function onStillGround(style: Style, settings: ShownSettings, dark: boolean): Style {
  const without = ({ [PAGE]: _ground, ...rest }: Record<string, string> = {}): Record<string, string> => rest;
  const fixed = computeLook(overPhoto(style), settings, dark);
  const { values } = style;
  return {
    ...style, components: { ...style.components, [PAGE]: writtenOut(fixed[`--${PAGE}`]!, fixed) },
    ...(values ? { values: { both: without(values.both), light: without(values.light), dark: without(values.dark) } } : {}),
  };
}

/** Whether a photo covers the ground of the page. */
const covers = (photos: readonly PhotoBehind[]): boolean => photos.some(({ under }) => under === 'page');

/** Whether the texts on these photos can be read as well as they have to be, or as in the fixed look where that is less. */
function readsOn(photos: readonly PhotoBehind[], { style, settings, dark, onPage }: Pick<LivePlan, 'style' | 'settings' | 'dark' | 'onPage'>): (tokens: Record<string, string>) => boolean {
  let asked: { least: number; of(tokens: Record<string, string>): number }[] | null = null;
  const covered = covers(photos);
  const all = (): NonNullable<typeof asked> => {
    const fixed = computeLook(style, settings, dark);
    const again = overPhotoTokens(overPhoto(style), resolveMode(settings.mode, dark), onPage);
    return photos.flatMap(({ under, veil, light }) => {
      if (light === null) return [];
      // a look can be drawn in another way there; the card of a room goes along with its page
      const there = (tokens: Record<string, string>): Record<string, string> => (covered || under === 'section' ? { ...tokens, ...again } : tokens);
      const of = (pairs: readonly Pair[]) => (tokens: Record<string, string>): number => ratioUnder(light, there(tokens), pairs, layerOf(under), veil);
      const least = new Map(pairsOn(under, there(fixed)).map((pair) => [pair, Math.min(pair.min, of([pair])(fixed))]));
      // those that have to stand out as much are looked at together
      return [...new Set(least.values())].map((most) => ({ least: most, of: of([...least.keys()].filter((pair) => least.get(pair) === most)) }));
    });
  };
  return (tokens) => (asked ??= all()).every(({ least, of }) => of(tokens) >= least);
}

const LAMP_NAMES = /--live-lamp-[a-z0-9-]+/g;

/** The places of lights whose colour belongs on the page: of a value that follows one, and of a template as far as own CSS reads it. */
function lampsOf(theme: LiveTheme | undefined, { slots, css }: NonNullable<LiveFacts['lamps']> = { slots: [], css: [] }): string[] {
  const read = new Set(css.flatMap((text) => text.match(LAMP_NAMES) ?? []));
  const { seed: _seed, ...values } = theme ?? {};
  const followed = liveSlots(values).flatMap(({ name, for: what }) => (what === 'lamp' ? [name] : []));
  return [...new Set([...followed, ...slots.filter((slot) => read.has(liveLampName(slot)))])];
}

/** The plan that was given last: the app asks each time it draws. */
let last: LivePlan | null = null;

/**
 * What the colours of the page follow now; null is nothing, so the fixed look. Its key names all that the colours come of,
 * so with the same one those that were worked out still count.
 */
export function livePlan(facts: LiveFacts): LivePlan | null {
  const { chosen, live, device, slots, style, settings, dark, calm, photos } = facts;
  if (facts.safe || facts.contrast || facts.off || facts.night || facts.pairing) return null;
  const mode: Mode = resolveMode(settings.mode, dark);
  const base = [coloursKey(style, settings.seed, mode), settings, dark] as const;
  if (facts.changing || facts.trying) {
    const { draft } = facts;
    if (!draft) return null;
    // whatever of it is tried out has to be seen over a photo as well
    const onPage = Object.keys(followedIn(draft, style, mode));
    const reads = photos.length > 0 ? { reads: readsOn(photos, { style, settings, dark, onPage }) } : {};
    return { key: JSON.stringify([...base, { draft }]), style, settings, dark, follow: null, values: {}, onPage, calm, draft, ...reads };
  }
  const follow = followOf({ chosen, live, device, slots });
  const covered = covers(photos);
  const { id } = chosen.file;
  const theme = live?.themes && Object.hasOwn(live.themes, id) ? live.themes[id] : undefined;
  // a photo covers the ground of the page, and what lies on it was measured in fixed colours: then the base colour alone goes on
  const values = covered ? {} : followedIn(theme, style, mode);
  const lamps = lampsOf(theme, facts.lamps);
  const south = live?.house?.south === true && Object.values(values).some(({ source }) => source === 'season');
  // which devices are in the places that are followed
  const bound = slots.themeSlots && Object.hasOwn(slots.themeSlots, id) ? slots.themeSlots[id]! : {};
  const places = [...new Set([...lamps, ...Object.values(values).flatMap(({ slot }) => slot ?? [])])].map((slot) => [slot, Object.hasOwn(bound, slot) ? bound[slot] : null]);
  const more = { ...(south ? { south } : {}), ...(lamps.length > 0 ? { lamps } : {}) };
  const key = JSON.stringify([...base, follow, values, photos.map(({ id: photo, under, veil, light }) => [photo, under, veil, light !== null]), more, places]);
  if (last?.key === key && last.calm === calm) return last;
  const plan: LivePlan = { key, style, settings, dark, follow, values, onPage: covered ? [PAGE] : Object.keys(values), calm, ...more };
  if (!follows(plan, 'sky') && !follows(plan, 'lamp') && Object.keys(values).length === 0) return null;
  if (covered) plan.style = onStillGround(style, settings, dark);
  last = photos.length === 0 ? plan : { ...plan, reads: readsOn(photos, plan) };
  return last;
}
