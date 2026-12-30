import { isDeviceTile, type DeviceTileSpec, type FlowTileSpec, type TileSpec } from '../dashboard/types';
import type { Device, Flow } from '../homey/types';
import type { MessageKey, Translate } from '../i18n/index';
import { flowView, type TileView } from '../ui/model/tile-view';
import { isTrue } from '../value-text/evaluate';
import { createScope, type ScopeFacts, type ScopeName, type ScopeValue, type ValueScope } from '../value-text/scope';
import { slotNameProblem, type Slots, type ValuePlace } from '../value-text/types';
import { capOf, isTileName, mainOf, SAY_OFF, split, tellsLevel, TILE_NAMES, WITH_LEVEL, type TileName } from './values';

/** What there is to know where a template stands: its tile, what that shows now, and the devices it was given. */
export interface TemplateFacts extends Omit<ScopeFacts, 'place' | 'slots'> { spec: TileSpec; device?: Device; view: TileView; slots: Slots; place?: ValuePlace }

const UNKNOWN: ScopeValue = { kind: 'unknown' };
const EMPTY: ScopeValue = { kind: 'empty' };
/** What is said of nobody knows what: neither yes nor no. */
const NEITHER: ScopeValue = { kind: 'unknown', is: null };

const truth = (value: boolean): ScopeValue => ({ kind: 'truth', value });

/** What a flow button shows, as any other tile does. */
export function flowTile(spec: FlowTileSpec, flow: Flow | undefined, busy: boolean, t: Translate): TileView {
  return {
    ...flowView(spec, flow, t), icon: 'play_arrow', state: busy ? 'on' : 'neutral', stateText: t(busy ? 'appliance.running' : 'smart.tap.start'),
    warn: false, value: null, subText: '', cells: [], level: null, tap: 'press',
  };
}

/** The one value a tile was made for, when it is not about all of its device. */
const pickedBy = (spec: DeviceTileSpec): string | null => (spec.kind === 'sensor' || spec.kind === 'generic' || spec.kind === 'button' ? spec.capabilityId : null);

/** What is behind the words of a tile: when it changed, whether it is a yes, and the values that say so. */
interface Behind { since: string | null; is: boolean | null; by: readonly string[] }

/** What only says yes or no; a text of somebody's own on a floor plan asks for it in a condition. */
const YES_OR_NO: readonly TileName[] = ['active', 'alarm', 'warn', 'unavailable'];

const ABOUT: Readonly<Record<TileName, MessageKey>> = {
  value: 'valueText.about.main', state: 'valueText.about.state', level: 'valueText.about.level', name: 'valueText.about.name', room: 'valueText.about.room',
  active: 'valueText.about.active', alarm: 'valueText.about.ownAlarm', warn: 'valueText.about.warn', unavailable: 'valueText.about.unavailable',
};

/** What the tile itself says, as its own drawing does. */
class TileItself {
  private readonly facts: TemplateFacts;
  private readonly spec: DeviceTileSpec | null;
  /** The device of the tile read as one that a text was given, so that there is one way to read a device. */
  private readonly asGiven: ValueScope | null;
  private known: Behind | null = null;

  constructor(facts: TemplateFacts) {
    this.facts = facts;
    const { spec, device } = facts;
    this.spec = isDeviceTile(spec) ? spec : null;
    this.asGiven = device ? createScope({ ...facts, place: 'note', slots: { own: { deviceId: device.id } }, getDevice: () => device }) : null;
  }

  private get reached(): boolean {
    return this.facts.view.state !== 'unavailable';
  }

  /** Worked out once, for a template asks for it more than once. */
  private get behind(): Behind {
    this.known ??= this.findBehind();
    return this.known;
  }

  private findBehind(): Behind {
    const { spec, asGiven, facts: { device } } = this;
    const picked = spec && device ? capOf(device, pickedBy(spec)) : null;
    if (picked) return { since: picked.lastUpdated, is: isTrue({ kind: 'cap', cap: picked }), by: picked.type === 'number' ? [] : [picked.id] };
    const read = asGiven?.read('own.state');
    if (!read || read.kind === 'missing' || read.kind === 'truth' || read.kind === 'empty') return { since: null, is: null, by: [] };
    const since = read.kind === 'cap' ? read.cap.lastUpdated : 'since' in read ? read.since ?? null : null;
    return { since, is: read.is ?? null, by: 'by' in read ? (read.by ?? []).map((name) => name.slice(name.indexOf('.') + 1)) : [] };
  }

  /** Whether it is on or busy, as far as the tile looks like it; null when it does not. */
  private active(): boolean | null {
    const { view: { state } } = this.facts;
    if (this.spec === null) return state === 'on';
    if (state === 'on') return true;
    // an alarm or a limit takes the place of on and off
    if (state === 'danger' || state === 'warn') return this.behind.is;
    return this.behind.is === false ? false : null;
  }

  private state(): ScopeValue {
    const { view: { stateText }, t } = this.facts;
    if (!stateText) return EMPTY;
    if (this.spec === null) return { kind: 'words', text: stateText, is: this.active() };
    // a low battery is told on the line of a tile that says nothing else
    return { kind: 'words', text: stateText, ...(stateText === t('tile.lowBattery') ? { is: true } : this.behind) };
  }

  private value(): ScopeValue {
    const { spec, facts: { device, view } } = this;
    if (!spec || !device || spec.kind === 'button') return UNKNOWN;
    const main = mainOf(spec, device);
    if (!main) return this.state().kind === 'empty' ? UNKNOWN : this.state();
    if (spec.kind === 'sensor' || spec.kind === 'generic' || spec.kind === 'multi') return { kind: 'cap', cap: main };

    const { since, is, by } = this.behind;
    const level = (value: number): ScopeValue & { kind: 'number' } => ({ kind: 'number', value, shown: { text: String(value), unit: '%' }, since });
    if (!SAY_OFF.includes(spec.kind)) return view.level === null ? UNKNOWN : level(view.level);
    // what is off or shut says so in words, and counts as nothing
    if (is === false) return { ...level(0), said: view.stateText, by };
    return view.level === null || is === null ? this.state() : { ...level(view.level), by };
  }

  read(name: TileName): ScopeValue {
    const { view, t } = this.facts;
    switch (name) {
      case 'name': return { kind: 'words', text: view.name, ...(view.name === t('tile.unnamed') ? {} : { anyLanguage: true }) };
      case 'room': return this.asGiven?.read('own.room') ?? EMPTY;
      case 'unavailable': return truth(!this.reached);
      default:
    }
    if (!this.reached) return NEITHER;
    switch (name) {
      case 'value': return this.value();
      case 'state': return this.state();
      case 'level': return view.level === null ? UNKNOWN : { kind: 'number', value: view.level, shown: { text: String(view.level), unit: '' } };
      case 'active': { const active = this.active(); return active === null ? NEITHER : truth(active); }
      case 'alarm': return truth(view.state === 'danger');
      case 'warn': return truth(view.state === 'warn');
    }
  }

  names(): ScopeName[] {
    const { spec, facts: { device, place, t } } = this;
    const own = TILE_NAMES.filter((name) => {
      if (spec === null) return ['state', 'name', 'active'].includes(name);
      // a button has nothing to say but what it does
      return name === 'level' ? (device ? tellsLevel(spec, device) : WITH_LEVEL.includes(spec.kind)) : name !== 'value' || spec.kind !== 'button';
    });
    const values = device ? device.capabilityOrder.flatMap((id) => capOf(device, id) ?? []).filter((cap) => cap.getable) : [];
    return [
      ...own.map((name): ScopeName => ({ name, about: t(ABOUT[name]), group: 'tile', ...(place === 'plan' && YES_OR_NO.includes(name) ? { onlyIf: true } : {}) })),
      ...values.map(({ id, title }): ScopeName => ({ name: id, about: title.trim() || id, group: 'tile' })),
    ];
  }
}

/**
 * What a template knows: first what its own tile says and every value of the device of that tile, by its own name; then
 * the devices it was given, the clock and the net power of the house, as in any other text. A text on a floor plan
 * is read the same way, and has no devices but its own.
 */
export function createTemplateScope(facts: TemplateFacts): ValueScope {
  const { t, now, device, view } = facts;
  const tile = new TileItself(facts);
  const rest = createScope({ ...facts, place: facts.place ?? 'note' });
  return {
    t, now, ...(rest.noDevices ? { noDevices: true } : {}),
    read(name) {
      if (isTileName(name)) return tile.read(name);
      const cap = device ? capOf(device, name) : null;
      if (cap) return view.state === 'unavailable' ? UNKNOWN : { kind: 'cap', cap };
      // nobody knows any more what a device that is gone had, so it is no mistake to ask for it
      return rest.noDevices && !device && slotNameProblem(split(name).base) === 'capability' ? UNKNOWN : rest.read(name);
    },
    names() {
      const own = tile.names();
      const besides = rest.names().filter(({ name }) => !own.some((one) => one.name === name));
      return [...own, ...besides.filter(({ group }) => group === 'slot'), ...besides.filter(({ group }) => group !== 'slot')];
    },
  };
}
