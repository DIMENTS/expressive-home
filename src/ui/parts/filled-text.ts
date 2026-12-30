import type { ReactiveController, ReactiveControllerHost } from 'lit';
import { houseNet } from '../../dashboard/hero';
import { isDeviceTile, type DeviceTileSpec, type HeroSpec, type Section, type TileSpec } from '../../dashboard/types';
import type { Device } from '../../homey/types';
import type { PlanSpot } from '../../plan/types';
import { limitView } from '../../smart/limit-view';
import type { Store } from '../../state/store';
import { createTemplateScope } from '../../templates/scope';
import { fillText } from '../../value-text/evaluate';
import { parseValueText } from '../../value-text/parse';
import { createScope, needsOf, type ScopeFacts, type ValueScope } from '../../value-text/scope';
import type { ValuePlace, ValueText } from '../../value-text/types';
import type { UiContext } from '../app/context';
import { heroFacts, heroView, type HeroView } from '../model/hero-view';
import { sectionCounts } from '../model/layout';
import { tileView, type TileView } from '../model/tile-view';

/** The device a text stands with: what its tile shows of it now, under the name it has on the dashboard. */
export interface OwnFacts { spec: DeviceTileSpec; device: Device | undefined; view: TileView }
/** A text with values as it stands somewhere, with what only that place knows. `own`: it is about one device, and no other. */
export interface TextUse { value: ValueText | undefined; place: ValuePlace; facts?: () => Partial<ScopeFacts>; own?: (ctx: UiContext) => OwnFacts }

/** Where there may be nothing at all; anywhere else what usually stands there takes the place of an empty text. */
const MAY_BE_EMPTY: ReadonlySet<ValuePlace> = new Set(['heroLine', 'note']);

/** What a text knows now, on this page; `away` is the name of a device to show as if it cannot be reached. */
export function scopeFor(ctx: UiContext, use: TextUse, now: Date, away?: string): ValueScope {
  const { store, t } = ctx;
  const own = use.own?.(ctx);
  if (own) {
    const { spec, device, view } = own;
    return createTemplateScope({ spec, ...(device ? { device } : {}), view, place: 'plan', slots: {}, now, t, snapshot: store.getSnapshot(), net: null, getDevice: (id) => store.getDevice(id) });
  }
  // the whole house is only gone through for a text that asks for something of it
  let net: ScopeFacts['net'] | undefined;
  const facts: ScopeFacts = {
    place: use.place, slots: use.value?.slots, now, t,
    get snapshot() { return store.getSnapshot(); },
    get net() { return net === undefined ? net = netRefs(store, t.locale) : net; },
    getDevice: (id) => store.getDevice(id),
    ...(away === undefined ? {} : { away }),
  };
  return createScope(Object.defineProperties(facts, Object.getOwnPropertyDescriptors(use.facts?.() ?? {})));
}

function netRefs(store: Store, locale: string): ScopeFacts['net'] {
  const snapshot = store.getSnapshot();
  return snapshot && houseNet(snapshot, locale);
}

/** What only a title knows: how many tiles of its section are on, there are, and have an alarm. */
const COUNTED: readonly string[] = ['on', 'count', 'alarm'];

/** Whether the title of a section says something of its tiles, so that it changes with them. */
export function titleCounts(section: Section): boolean {
  const parsed = section.title && parseValueText(section.title.text);
  return parsed?.ok === true && parsed.names.some(({ name }) => COUNTED.includes(name));
}

/** The title of a section as it stands large on the page. It counts the tiles that are shown, in the colour they have there. */
export function titleUse(section: Section, ctx: UiContext): TextUse {
  const { smart } = ctx;
  return {
    value: section.title, place: 'title',
    facts: () => {
      const tiles = section.tiles.filter((spec) => smart?.tile(spec.id)?.hidden !== true);
      return { counts: sectionCounts({ ...section, tiles }, (id) => ctx.store.getDevice(id), ctx.t, (id) => smart?.tile(id)?.level === 'alarm') };
    },
  };
}

/** The name and the line of a hero, which know its big number and the line it has by itself. */
export function heroUses(hero: HeroSpec, ctx: UiContext): { name: TextUse; line: TextUse } {
  const facts = () => heroFacts(hero, (id) => ctx.store.getDevice(id), ctx.t);
  return { name: { value: hero.nameText, place: 'heroName', facts }, line: { value: hero.lineText, place: 'heroLine', facts } };
}

/** A hero as it stands on the page now, with the values in its name and its line filled in. */
export function filledHero(texts: FilledTexts, hero: HeroSpec, ctx: UiContext): HeroView {
  const getDevice = (id: string) => ctx.store.getDevice(id);
  const plain = heroView(hero, getDevice, ctx.t);
  if (!hero.nameText && !hero.lineText) return plain;
  const { name, line } = heroUses(hero, ctx);
  return heroView(hero, getDevice, ctx.t, { title: texts.fill(name, plain.title), line: texts.fill(line, plain.line) });
}

/** What a tile shows of its device now; only worked out for a text that asks. */
function shownBy(spec: DeviceTileSpec, { store, busy, smart, t }: UiContext): OwnFacts {
  const device = store.getDevice(spec.deviceId);
  return { spec, device, get view() { return limitView(tileView(spec, device, t, busy(spec.deviceId)), spec, device, smart?.tile(spec.id), t); } };
}

/** The text that somebody wrote for a point on a floor plan: about the device of its tile and the time. A flow has no values, so there it is only about the time. */
export function spotUse({ label }: Pick<PlanSpot, 'label'>, spec: TileSpec): TextUse | null {
  if (!label) return null;
  return { value: label, place: 'plan', ...(isDeviceTile(spec) ? { own: (ctx) => shownBy(spec, ctx) } : {}) };
}

type Host = ReactiveControllerHost & HTMLElement;
interface Options { ctx: () => UiContext | undefined; uses: () => readonly TextUse[]; clock?: false }
interface Needs { deviceIds: string[]; net: boolean; clock: boolean }

/**
 * Fills in the texts with values of a part of the page, and draws it again when a value in them changes or, for a text
 * that tells the time, on the whole minute. It hears of nothing that no text names, so of nothing without such a text.
 * `clock: false` is for a part that has a clock: it draws on the minute by itself, and says in `now` which one it is.
 */
export class FilledTexts implements ReactiveController {
  /** The moment the texts are of. */
  now = new Date();
  private readonly host: Host;
  private readonly options: Options;
  /** What is followed, and in which house; null is nothing. */
  private followed: { store: Store; key: string } | null = null;
  private stops: (() => void)[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(host: Host, options: Options) {
    this.host = host;
    this.options = options;
    host.addController(this);
  }

  hostConnected(): void {
    // what changed while it was off the page was not heard
    if (this.needs()) this.host.requestUpdate();
  }

  hostDisconnected(): void {
    this.stop();
  }

  hostUpdate(): void {
    if (this.options.clock !== false) this.now = new Date();
  }

  hostUpdated(): void {
    this.follow();
  }

  /** The text of a place now, or `fallback` where it has none, or one that cannot be read. */
  fill(use: TextUse, fallback: string): string {
    const ctx = this.options.ctx();
    if (!use.value || !ctx || ctx.widgets?.safe?.()) return fallback;
    const parsed = parseValueText(use.value.text);
    if (!parsed.ok) return fallback;
    const text = fillText(parsed, scopeFor(ctx, use, this.now));
    if (text.trim() !== '') return text;
    return MAY_BE_EMPTY.has(use.place) ? '' : fallback;
  }

  /** What all the texts need to stay right; null when that is nothing. */
  private needs(): Needs | null {
    const ctx = this.options.ctx();
    if (!ctx || ctx.widgets?.safe?.()) return null;
    const all = this.options.uses().flatMap(({ value, own }) => (value ? [needsOf(parseValueText(value.text), value.slots, own?.(ctx).spec.deviceId)] : []));
    const needs: Needs = {
      deviceIds: [...new Set(all.flatMap(({ deviceIds }) => deviceIds))].sort(),
      net: all.some(({ net }) => net),
      clock: this.options.clock !== false && all.some(({ clock }) => clock),
    };
    return needs.deviceIds.length > 0 || needs.net || needs.clock ? needs : null;
  }

  private stop(): void {
    for (const stop of this.stops) stop();
    this.stops = [];
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.followed = null;
  }

  private follow(): void {
    const ctx = this.options.ctx();
    const needs = this.host.isConnected ? this.needs() : null;
    if (!ctx || !needs) {
      this.stop();
      return;
    }
    const { store, t } = ctx;
    const key = JSON.stringify(needs);
    if (this.followed?.store === store && this.followed.key === key) return;
    this.stop();
    this.followed = { store, key };
    if (needs.clock) this.tick();
    if (needs.deviceIds.length === 0 && !needs.net) return;
    const net = needs.net ? netRefs(store, t.locale) : null;
    const ids = new Set([...needs.deviceIds, ...(net ? [net.solar.deviceId, net.consumption.deviceId] : [])]);
    const redraw = (): void => this.host.requestUpdate();
    this.stops = [
      // another panel or meter can be the one of the house now
      store.subscribeStructure(() => { this.followed = null; redraw(); }),
      ...[...ids].map((id) => store.subscribeDevice(id, redraw)),
    ];
  }

  /** Draws again on the next whole minute, and each one after it. */
  private tick(): void {
    this.timer = setTimeout(() => {
      this.tick();
      this.host.requestUpdate();
    }, 60_000 - (Date.now() % 60_000));
  }
}
