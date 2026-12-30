import type { FollowStore } from '../../storage/follow-store';
import type { LooksStore, StoredLooks } from '../../storage/looks-store';
import { DEFAULT_HOUSE, chooseLook, deviceAfterUpdate, followHouse, type ChosenLook, type DeviceLook, type HouseLook, type LookRole } from '../../theme/choose';
import { withHouseLive, withLiveRoom, withThemeLive, type DeviceFollow, type FollowPlace, type LooksLive } from '../../theme/live-doc';
import { LIVE_LIMITS, liveCount, readLive, type LiveTheme, type LiveValue } from '../../theme/live-file';
import { BUILT_IN, type ThemeFile } from '../../theme/look';
import { emptyLooksDoc, withBoardTheme, withinLive, type LooksDoc, type CssFrom } from '../../theme/looks-doc';
import { applyLookOps, type LookOp } from '../../theme/look-ops';
import { rustigExpressive } from '../../theme/rustig-expressive';
import { LIMITS_LOOKS, hasCss, isOwnThemeId } from '../../theme/theme-file';
import type { ThemeSettings } from '../../theme/types';
import type { SlotBinding } from '../../value-text/types';

export interface LooksDeps {
  store: LooksStore;
  /** What this device follows itself. */
  follow: FollowStore;
  /** What this device may: its own (own key, example house), edit or use; null while the hub has not said yet. */
  role(): LookRole | null;
  /** The theme settings of 1.0.0, which keep this device's colour, light or dark, and density. */
  theme(): ThemeSettings;
  setTheme(theme: ThemeSettings): void;
  publish(): void;
  /** The example house keeps no themes, and nothing of it goes to the hub. */
  demo(): boolean;
  /** Changes of the house's looks to the hub; only on a device the hub served. */
  send?(ops: LookOp[]): unknown;
  /** A page away from home: the hub decides where new CSS comes from, and so does what is shown here meanwhile. */
  away?: boolean;
}

export interface LookState {
  role: LookRole;
  device: DeviceLook;
  /** Null for a device of its own: there is no house. */
  house: HouseLook | null;
  /** The built-in styles first, then those of the house (or of this browser). */
  themes: readonly ThemeFile[];
  boards: Readonly<Record<string, string>>;
  /** Where the CSS of each theme comes from: written in this house, or taken in. */
  cssFrom: Readonly<Record<string, CssFrom>>;
  /** The themes taken in from someone else. */
  takenIn: readonly string[];
  /** What the house follows, and its themes (or those of this browser); undefined while nothing does. */
  live: LooksLive | undefined;
  /** What this device follows itself, and its own lamp; null for nothing. */
  follow: DeviceFollow | null;
}

/** The fields a device that may only use can change: high contrast for itself. */
const USE_FIELDS = new Set<keyof DeviceLook>(['helder']);
/** Whether more follows something in a theme than may: whoever reads it next would leave the last of it out without a word. */
const tooMany = (live: LiveTheme | null | undefined): boolean => liveCount(live ?? undefined) > LIVE_LIMITS.values;

/**
 * The looks of this device: what it chose itself, what the house chose, the themes there are and the dashboards with a
 * theme of their own. Decides what is shown (`chosen`), and refuses what this device may not change.
 */
export function createLooks(deps: LooksDeps) {
  let stored: StoredLooks = deps.store.load();
  /** What was changed of the themes in the example house, of this browser and of the house: it lasts until it is left. */
  let demoOwn: StoredLooks['own'] | null = null;
  let demoHub: LooksDoc | null = null;
  /** What a layout file showed of this device in the example house, which keeps nothing of it: it lasts until it is left. */
  let demoDevice: DeviceLook | null = null;
  /** What this device follows itself. */
  let follow: DeviceFollow | null = deps.follow.load();
  /** The same as chosen in the example house, until it is left; undefined while nothing is chosen there. */
  let demoFollow: DeviceFollow | null | undefined;
  /** The browser refused the last save: what is stored is older than what is here. */
  let unsaved = false;
  /** What the hub says of the changes that are being made now, for whoever wants to know. */
  let answers: unknown[] = [];

  const role = (): LookRole => deps.role() ?? stored.role ?? 'own';
  const storedDevice = (): DeviceLook => stored.device ?? deviceAfterUpdate(deps.theme(), role());
  const device = (): DeviceLook => (deps.demo() ? demoDevice : null) ?? storedDevice();
  const following = (): DeviceFollow | null => (deps.demo() && demoFollow !== undefined ? demoFollow : follow);
  const own = (): StoredLooks['own'] => (deps.demo() ? demoOwn : null) ?? stored.own;
  const hub = (): LooksDoc | null => (deps.demo() ? demoHub : null) ?? stored.hub;

  function save(): void {
    unsaved = !deps.store.save(stored);
  }

  function state(): LookState {
    const current = role();
    if (current === 'own') return { role: current, device: device(), house: null, themes: [...BUILT_IN, ...own().themes], boards: own().boards, cssFrom: own().cssFrom ?? {}, takenIn: own().takenIn ?? [], live: own().live, follow: following() };
    const doc = hub();
    return { role: current, device: device(), house: doc?.house ?? { ...DEFAULT_HOUSE }, themes: [...BUILT_IN, ...(doc?.themes ?? [])], boards: doc?.boards ?? {}, cssFrom: doc?.cssFrom ?? {}, takenIn: doc?.takenIn ?? [], live: doc?.live, follow: following() };
  }

  function chosen(boardId: string | null): ChosenLook {
    const { role: current, device: look, house, themes, boards } = state();
    return chooseLook({ role: current, device: look, house, board: boardId === null ? null : boards[boardId] ?? null, themes });
  }

  /** What 1.0.0 shows of this device: its own colour and light or dark stay in the old settings too. */
  function mirror(look: DeviceLook): void {
    const theme = deps.theme();
    const mine = role() === 'own';
    const seed = mine || !look.followStyle ? look.seed ?? rustigExpressive.color.defaultSeed : theme.seed;
    const mode = mine || !look.followMode ? look.mode : theme.mode;
    if (seed !== theme.seed || mode !== theme.mode) deps.setTheme({ ...theme, seed, mode });
  }

  function storeDevice(look: DeviceLook): void {
    stored = { ...stored, device: look };
    mirror(look);
    save();
    deps.publish();
  }

  /**
   * The hub said what this device may: the first time, what it had becomes its look. A device that may edit has no
   * choice "from before" any more: when it may only use again, it follows the house, and what it had stays kept.
   */
  function roleChanged(): void {
    const known = deps.role();
    if (known === null) return;
    const next = known === 'own' ? stored.role : known;
    if (stored.device !== null && stored.role === next) return;
    const look = stored.device ?? deviceAfterUpdate(deps.theme(), known);
    stored = { ...stored, role: next, device: next === 'edit' && look.fromBefore ? { ...look, fromBefore: false } : look };
    save();
    deps.publish();
  }

  function setFollowing(next: DeviceFollow | null): void {
    if (deps.demo()) demoFollow = next;
    else {
      follow = next;
      deps.follow.save(next);
    }
    deps.publish();
  }

  /** This device follows the house again, as was chosen by hand or by the owner for every device: what it followed itself is gone. */
  function forgetFollowing(): void {
    demoFollow = undefined;
    if (follow === null) return;
    follow = null;
    deps.follow.save(null);
  }

  /**
   * A change of the house, by a device that may edit: shown at once, and sent to the hub; in the example house it is only
   * shown. One that would make more follow something than there is room for is not made: the hub would refuse it, and here
   * nothing has changed then.
   */
  function change(ops: LookOp[]): boolean {
    if (role() !== 'edit' || !deps.send) return false;
    const demo = deps.demo();
    const before = hub() ?? emptyLooksDoc();
    const after = applyLookOps(before, ops, { away: deps.away === true && !demo });
    if (!withinLive(before.live, after.live)) return false;
    if (demo) {
      demoHub = after;
      deps.publish();
      return true;
    }
    stored = { ...stored, hub: after };
    save();
    deps.publish();
    answers.push(deps.send(ops));
    return true;
  }

  function setOwn(next: StoredLooks['own']): void {
    if (deps.demo()) demoOwn = next;
    else {
      stored = { ...stored, own: next };
      save();
    }
    deps.publish();
  }

  /** What the themes of this browser follow, with this theme changed; null when there is no room for it. */
  function ownLive(id: string, live: LiveTheme | null, themes: readonly ThemeFile[]): { live?: LooksLive } | null {
    const before = own().live;
    const after = withLiveRoom(withThemeLive(before, id, live), themes.map((file) => file.id));
    if (!withinLive(before, after)) return null;
    return after ? { live: after } : {};
  }

  /** All that a theme follows; null: nothing. */
  function setThemeLive(id: string, live: LiveTheme | null): boolean {
    if (tooMany(live) || !isOwnThemeId(id) || !state().themes.some((file) => file.id === id)) return false;
    if (role() === 'edit') return change([{ liveTheme: { id, live } }]);
    const { live: _was, ...mine } = own();
    const next = ownLive(id, live, mine.themes);
    if (next) setOwn({ ...mine, ...next });
    return next !== null;
  }

  return {
    state,
    chosen,
    roleChanged,
    /** A change of this device's own look; false when this device may not make it. */
    setDevice(change: Partial<DeviceLook>): boolean {
      if (role() === 'use' && Object.keys(change).some((key) => !USE_FIELDS.has(key as keyof DeviceLook))) return false;
      const { fromBefore: _never, ...rest } = change;
      const { theme, followStyle: _own, ...lasting } = rest;
      const has = (themes: readonly ThemeFile[] = []): boolean => themes.some(({ id }) => id === theme);
      // a theme that was made in the example house is gone after it, and so is the choice of it
      const madeThere = deps.demo() && has(state().themes) && !has(BUILT_IN) && !has(role() === 'own' ? stored.own.themes : stored.hub?.themes);
      // in the example house what is chosen by hand is kept, what a file brought is not
      if (deps.demo() && (demoDevice || madeThere)) demoDevice = { ...device(), ...rest };
      storeDevice({ ...storedDevice(), ...(madeThere ? lasting : rest) });
      return true;
    },
    /** "Voortaan het huis volgen": style, colour and light or dark come from the house, and so does what the colour follows. */
    followHouse(): boolean {
      if (role() === 'own') return false;
      demoDevice = null;
      forgetFollowing();
      storeDevice(followHouse(storedDevice()));
      return true;
    },
    /**
     * The colour and light or dark of a layout file, where this device chooses them itself: on a device of its own, and
     * where a device that may edit does not follow the house; what follows the house stays with it. In the example house
     * it lasts until that is left. Says which of the two it took.
     */
    fromFile(theme: Pick<ThemeSettings, 'seed' | 'mode'>): { seed: boolean; mode: boolean } {
      const current = role();
      const look = device();
      const seed = current === 'own' || (current === 'edit' && !look.followStyle);
      const mode = current === 'own' || (current === 'edit' && !look.followMode);
      if (!seed && !mode) return { seed, mode };
      const next = { ...look, ...(seed ? { seed: theme.seed.toLowerCase() } : {}), ...(mode ? { mode: theme.mode } : {}) };
      if (deps.demo()) {
        demoDevice = next;
        deps.publish();
      } else {
        storeDevice(next);
      }
      return { seed, mode };
    },
    /**
     * What the base colour follows, as a theme, this device or the house says; null: nothing, the fixed colour counts. Only
     * that: what else a theme follows stays. A browser of its own has no house. False when this device may not say it, when
     * the theme is not there, or when there is no room for it: then nothing has changed.
     */
    setFollow(place: FollowPlace, seed: LiveValue | null, themeId?: string): boolean {
      const read = seed === null ? undefined : readLive({ seed })?.seed;
      if (role() === 'use' || (seed !== null && !read)) return false;
      /** The same with this as what the base colour follows; null when that is nothing at all. */
      const withSeed = <T extends { seed?: LiveValue }>(now: T | null | undefined): T | null => {
        const { seed: _was, ...rest } = now ?? {};
        const next = { ...rest, ...(read ? { seed: read } : {}) } as T;
        return Object.keys(next).length > 0 ? next : null;
      };
      const { live } = state();
      if (place === 'device') {
        setFollowing(withSeed(following()));
        return true;
      }
      if (place === 'house') return change([{ liveHouse: { seed: read ?? null } }]);
      return themeId !== undefined && setThemeLive(themeId, withSeed(live?.themes?.[themeId]));
    },
    /** Whether the seasons are those of the southern half of the world: of the whole house, or of this browser where it has no house. */
    setSouth(on: boolean): boolean {
      if (role() === 'edit') return change([{ liveHouse: { south: on } }]);
      if (role() !== 'own') return false;
      const { live: before, ...mine } = own();
      const live = withHouseLive(before, { south: on });
      if (!withinLive(before, live)) return false;
      setOwn({ ...mine, ...(live ? { live } : {}) });
      return true;
    },
    /** The lamp that the base colour of this device follows; that of the house and of a theme is a place in the layout. */
    setFollowLamp(lamp: SlotBinding | null): boolean {
      if (role() === 'use') return false;
      const { seed } = following() ?? {};
      setFollowing(seed || lamp ? { ...(seed ? { seed } : {}), ...(lamp ? { lamp } : {}) } : null);
      return true;
    },
    /**
     * A theme of this browser (own key, example house); on a hub the house keeps them. Its CSS goes with it, with where it
     * comes from: written in this house, or taken in from someone else. So does what follows something in it (`live`), as in
     * a copy or a theme that comes back; without a word about that it stays as it was, and null takes it away. False when
     * there is no room for all of it: then nothing has changed.
     */
    saveTheme(file: ThemeFile, cssFrom: CssFrom = 'house', takenIn = false, live?: LiveTheme | null): boolean {
      if (!isOwnThemeId(file.id) || tooMany(live)) return false;
      // as the hub reads it: something in which nothing follows anything is nothing
      const living = live === undefined ? undefined : readLive(live) ?? null;
      const css = hasCss(file) ? file.css : null;
      if (role() === 'edit') {
        const house = hub()?.themes ?? [];
        // a house with as many themes as there may be takes no new one: the hub would leave it out
        if (!house.some((item) => item.id === file.id) && house.length >= LIMITS_LOOKS.themes) return false;
        const had = house.find((item) => item.id === file.id)?.css !== undefined;
        const written: LookOp = { css: { id: file.id, text: css?.text ?? null, from: cssFrom, ...(css ? { version: css.version } : {}) } };
        const follows: LookOp[] = living === undefined || (living === null && !hub()?.live?.themes?.[file.id]) ? [] : [{ liveTheme: { id: file.id, live: living } }];
        const saved = change([{ save: file }, ...(css === null && !had ? [] : [written]), ...follows]);
        // apart: a hub of 1.3 refuses an operation it does not know, and with it everything sent along
        if (saved && takenIn) change([{ takenIn: { id: file.id, on: true } }]);
        return saved;
      }
      if (role() !== 'own') return false;
      const { themes, boards, cssFrom: before = {}, takenIn: marked = [] } = own();
      const known = themes.some((item) => item.id === file.id);
      if (!known && themes.length >= LIMITS_LOOKS.themes) return false;
      const { [file.id]: _old, ...others } = before;
      const origins = css === null ? others : { ...others, [file.id]: cssFrom };
      const taken = takenIn && !marked.includes(file.id) ? [...marked, file.id] : marked;
      const all = known ? themes.map((item) => (item.id === file.id ? file : item)) : [...themes, file];
      const follows = ownLive(file.id, living === undefined ? own().live?.themes?.[file.id] ?? null : living, all);
      if (!follows) return false;
      setOwn({
        themes: all, boards,
        ...(Object.keys(origins).length > 0 ? { cssFrom: origins } : {}), ...(taken.length > 0 ? { takenIn: taken } : {}), ...follows,
      });
      return true;
    },
    /**
     * The CSS of a theme that counts as someone else's, as it is now, becomes the house's: every screen then uses all of
     * it. Only at home, by a device that may edit; away from home the hub would not take the page's word for it.
     */
    houseCss(id: string): boolean {
      if (role() !== 'edit' || deps.away) return false;
      const file = hub()?.themes.find((item) => item.id === id);
      return file !== undefined && hasCss(file) && change([{ css: { id, text: file.css.text, from: 'house', version: file.css.version } }]);
    },
    removeTheme(id: string): boolean {
      if (role() === 'edit') return state().themes.some((item) => item.id === id && isOwnThemeId(id)) && change([{ remove: id }]);
      if (role() !== 'own') return false;
      const { themes, boards, cssFrom = {}, takenIn = [] } = own();
      if (!themes.some((item) => item.id === id)) return false;
      // where the CSS of the other themes comes from stays: without it, CSS of this house would count as someone else's
      const { [id]: _gone, ...origins } = cssFrom;
      const taken = takenIn.filter((item) => item !== id);
      const left = themes.filter((item) => item.id !== id);
      setOwn({
        themes: left, boards: Object.fromEntries(Object.entries(boards).filter(([, theme]) => theme !== id)),
        ...(Object.keys(origins).length > 0 ? { cssFrom: origins } : {}), ...(taken.length > 0 ? { takenIn: taken } : {}), ...ownLive(id, null, left),
      });
      return true;
    },
    setBoardTheme(boardId: string, themeId: string | null): boolean {
      if (role() === 'edit') return (themeId === null || state().themes.some((item) => item.id === themeId)) && change([{ board: boardId, theme: themeId }]);
      if (role() !== 'own') return false;
      const mine = own();
      if (themeId !== null && !state().themes.some((item) => item.id === themeId)) return false;
      setOwn({ ...mine, boards: withBoardTheme(mine.boards, boardId, themeId) });
      return true;
    },
    /**
     * Makes a change, and waits until the house has it: at once where it is kept here, else once the hub says so. False when
     * it was not made, or the hub did not keep it. Of what is sent apart after it nothing is asked.
     */
    async kept(make: () => boolean): Promise<boolean> {
      answers = [];
      if (!make()) return false;
      const [first] = answers;
      return (await first) !== false;
    },
    /** The theme of the house: only a device that may edit chooses it. Only what changes is sent. */
    setHouse(house: Partial<HouseLook>): boolean {
      const current = state().house;
      if (current === null) return false;
      if (house.theme !== undefined && !state().themes.some((item) => item.id === house.theme)) return false;
      const changed: Partial<HouseLook> = {};
      if (house.theme !== undefined && house.theme !== current.theme) changed.theme = house.theme;
      const seed = house.seed === undefined ? undefined : house.seed?.toLowerCase() ?? null;
      if (seed !== undefined && seed !== current.seed) changed.seed = seed;
      if (house.mode !== undefined && house.mode !== current.mode) changed.mode = house.mode;
      // nothing changes: there is nothing to send
      if (Object.keys(changed).length === 0) return role() === 'edit' && deps.send !== undefined;
      return change([{ house: changed }]);
    },
    /**
     * What the hub has now; kept, so the next start shows it at once. When the owner put everything back in Rustig since
     * this device last looked, it follows the house again, Helder stays if it was on. The first time it sees a house, an
     * earlier rescue is not for it.
     */
    adoptHub(doc: LooksDoc): void {
      const rescued = stored.rescue !== null && doc.rescue > stored.rescue && role() !== 'own';
      stored = { ...stored, hub: doc, rescue: doc.rescue };
      if (rescued) {
        forgetFollowing();
        storeDevice({ ...followHouse(storedDevice()), ignoreBoards: false });
      } else {
        save();
        deps.publish();
      }
    },
    /**
     * Another tab changed what is stored; a page of 1.0.0 only writes the old settings, which then win. When this
     * browser refused the last save, what is stored is older than what is here, and what is here stays.
     */
    reload(): void {
      if (!unsaved) stored = deps.store.load();
      follow = deps.follow.load();
      // what is stored wins, also over what a file showed in the example house
      demoDevice = null;
      const look = stored.device;
      const theme = deps.theme();
      if (look !== null) {
        const mine = role() === 'own';
        const seed = (mine || !look.followStyle) && (look.seed ?? rustigExpressive.color.defaultSeed) !== theme.seed ? theme.seed : look.seed;
        const mode = (mine || !look.followMode) && look.mode !== theme.mode ? theme.mode : look.mode;
        if (seed !== look.seed || mode !== look.mode) {
          stored = { ...stored, device: { ...look, seed, mode } };
          save();
        }
      }
      deps.publish();
    },
    /** This device was taken away from the hub: what it knew of the house goes, what it chose itself stays. */
    forgetHouse(): void {
      stored = { ...stored, role: null, hub: null, rescue: null };
      save();
      deps.publish();
    },
    leaveDemo(): void {
      demoOwn = null;
      demoHub = null;
      demoDevice = null;
      demoFollow = undefined;
      deps.publish();
    },
  };
}

export type Looks = ReturnType<typeof createLooks>;
