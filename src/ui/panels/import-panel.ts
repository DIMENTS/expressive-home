import '../../i18n/english';
import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import type { Incoming } from '../../files/incoming';
import type { PrepareTools } from '../../files/prepare';
import { createNoFiles } from '../../files/source';
import type { FileKind } from '../../files/types';
import { templateFileUses, themeUses, usesOf } from '../../files/uses';
import { baseIdOf } from '../../homey/map';
import type { Capability } from '../../homey/types';
import { t as dutch, type MessageKey, type Translate } from '../../i18n';
import { fileSize } from '../../i18n/format';
import { allowCss } from '../../storage/looks-store';
import { readTemplate } from '../../templates/check';
import { partsOf, templateCss } from '../../templates/css';
import { isStarterId } from '../../templates/ids';
import { templatesBytes, works } from '../../templates/library';
import type { ForKind, TemplateEntry, TemplatesDoc } from '../../templates/types';
import { shownSeed } from '../../theme/choose';
import { cssLines } from '../../theme/css/lines';
import { lettersInCss } from '../../theme/letters';
import { liveCount, type LiveTheme } from '../../theme/live-file';
import { BUILT_IN, VALUE_LAYERS, type ThemeFile } from '../../theme/look';
import { themesBytes } from '../../theme/looks-doc';
import type { StylePack } from '../../theme/package-file';
import { livingAlarm, onlyColours, planPack, type AskedSlot as PlanSlot, type HouseNow, type InPlan, type PackOver } from '../../theme/package-in';
import { picturesOf } from '../../theme/theme-assets';
import { LIMITS_LOOKS, valueCount } from '../../theme/theme-file';
import type { Mode } from '../../theme/types';
import type { Slots } from '../../value-text/types';
import type { FilesContext } from '../app/context';
import { safeStorage } from '../app/safe-storage';
import type { PackAnswers, TakePackDeps, TakeResult } from '../app/take-pack';
import type { IconName } from '../icons/icons';
import { poorPlaces } from '../model/look-view';
import { inSpareTime } from '../model/spare-time';
import { PHONE_MAX_PX } from '../breakpoints';
import '../parts/button';
import '../parts/icon';
import '../parts/note';
import { previewTile, type PackWaiting, type PreviewTile } from '../parts/pack-preview';
import { sharedStyles } from '../parts/shared-styles';
import { placesOf, within } from './files-list';
import './incoming-files';
import type { MhIncomingFiles } from './incoming-files';
import { panelStyles, stackStyles, tickRowStyles } from './panel-styles';
import './slot-list';
import { askedSlot } from './template-kinds';
import { listed, saysState } from './template-review';
import type { PanelLook } from './theme-panel';
import type { PanelTemplates } from './theme-templates';
import type { AskedSlot } from './value-slots';

/**
 * `pack-take`: all of the package comes in, for as far as the answers go. `files`: its files, that wait on this page for this
 * yes; null when none come in. `done` tells the window what came of it, and has to be called once: without a result when it was
 * decided after all not to.
 */
export interface PackTake { plan: InPlan; answers: PackAnswers; files: TakePackDeps['files']; done(result: TakeResult | null): void }
/** `pack-colours`: only the theme comes in, without anything that asks for a yes. `poor`: in how many places it is hard to read. */
export interface PackColours { file: ThemeFile; poor: number }

/** Whether more came along than a theme by itself. */
export const isPack = ({ files, templates, live }: StylePack): boolean =>
  files.length > 0 || live !== undefined || (templates !== undefined && (templates.items.length > 0 || Object.keys(templates.kinds).length > 0));

type Mark = 'safe' | 'ask' | 'device';
/** `ok`: null as long as nobody knows. */
interface Check { ok: boolean | null; said: string }
/** All that is said of a package here, drawn up once for the same package in the same house. */
interface Drawn {
  plan: InPlan;
  /** The house it was drawn up for, and what of that an alarm depends on. */
  house: HouseNow;
  alarmBy: readonly unknown[];
  bare: ThemeFile;
  /** Why not even the theme by itself fits here. */
  bareOver: PackOver | null;
  own: { bytes: number; lines: number; letters: boolean };
  doc: TemplatesDoc;
  example: PreviewTile;
  missing: readonly string[];
}

const NOWHERE = createNoFiles();
const NO_SLOTS: Slots = {};
const FILE_KINDS: readonly FileKind[] = ['icon', 'font', 'photo'];
const lengthOf = (text: string): number => new TextEncoder().encode(text).length;
const same = (one: readonly unknown[], other: readonly unknown[]): boolean => one.length === other.length && one.every((value, at) => Object.is(value, other[at]));
const sourcesOf = (live: LiveTheme): string[] => [...new Set([...(live.seed ? [live.seed] : []), ...VALUE_LAYERS.flatMap((layer) => Object.values(live[layer] ?? {}))].map(({ source }) => source))];
const isNumber = ({ type, getable }: Capability): boolean => type === 'number' && getable;

/**
 * A package of somebody else in the theme panel, before anybody says yes to it: how it looks on a tile of this house, with
 * and without a yes, what is in it and what each part of that asks for, what was checked, and the devices it wants. Nothing
 * of it is anywhere but on this page. It reports one thing: `pack-take` or `pack-colours`. The panel around it alone hears
 * `pack-leave` when it is over, and `pack-told` when it did not come in after a yes, so that it can be tried again.
 */
export class MhImportPanel extends LitElement {
  static override properties = {
    t: { attribute: false }, pack: { attribute: false }, dropped: { attribute: false }, look: { attribute: false }, files: { attribute: false }, templates: { attribute: false }, seed: { type: String }, mode: { type: String },
    away: { type: Boolean }, safe: { type: Boolean },
    allowed: { state: true }, cssToo: { state: true }, chosen: { state: true }, showTexts: { state: true }, waiting: { state: true }, ready: { state: true }, taking: { state: true }, failed: { state: true }, alarm: { state: true },
  };

  declare t: Translate;
  declare pack: StylePack;
  /** What fell away as it was read, by where it stood in it. */
  declare dropped: readonly string[];
  declare look: PanelLook;
  /** The files of the house. */
  declare files: FilesContext | undefined;
  declare templates: PanelTemplates;
  /** The base colour that this theme shows here, and whether it is light or dark now. */
  declare seed: string;
  declare mode: Mode;
  /** This page is away from home: files come in at home alone, and templates are allowed for this device. */
  declare away: boolean;
  /** Opened with `#veilig`: nothing of its own is drawn. */
  declare safe: boolean;
  private declare allowed: boolean;
  private declare cssToo: boolean;
  /** The devices that were chosen here; null as long as none was. */
  private declare chosen: Slots | null;
  private declare showTexts: boolean;
  /** Its files, once all of them were looked at. */
  private declare waiting: readonly PackWaiting[];
  /** They can come in now. */
  private declare ready: boolean;
  private declare taking: boolean;
  private declare failed: MessageKey | null;
  /** Whether something looks like an alarm at some moment of what the theme follows; null until all of that was looked at. */
  private declare alarm: boolean | null;
  /** For its files, other than what the browser has. */
  tools: PrepareTools | undefined = undefined;
  private drawn: Drawn | null = null;
  private from: readonly unknown[] = [];
  private offered: readonly Incoming[] = [];
  /** What was looked at for `alarm`, or still is; `stopLooking` ends that. */
  private lookedAt: readonly unknown[] = [];
  private stopLooking = (): void => {};
  private heard: MhIncomingFiles | null = null;

  constructor() {
    super();
    this.t = dutch;
    this.pack = undefined as unknown as StylePack;
    this.dropped = [];
    this.look = undefined as unknown as PanelLook;
    this.files = undefined;
    this.templates = undefined as unknown as PanelTemplates;
    this.seed = '';
    this.mode = 'light';
    this.away = false;
    this.safe = false;
    this.anew();
  }

  static override styles = [sharedStyles, panelStyles, tickRowStyles, stackStyles, css`
    :host { display: block; min-width: 0; }
    /* side by side: the titles end on one line, whatever room each takes, and the tiles begin on one */
    .looks { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-8) var(--space-12); }
    .look { display: contents; }
    .look > h3 { grid-row: 1; align-self: end; }
    .look > mh-pack-preview { grid-row: 2; }
    .look > p { grid-row: 3; }
    .look:first-child > * { grid-column: 1; }
    .look:last-child > * { grid-column: 2; }
    @media (width < ${PHONE_MAX_PX}px) {
      .looks { grid-template-columns: minmax(0, 1fr); gap: var(--space-14); }
      .look { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-8); }
      .look:nth-child(n) > * { grid-area: auto; }
    }
    .look h3 { display: flex; align-items: center; gap: var(--space-8); margin: 0 var(--space-4); --icon-size: var(--icon-m); }
    .look p { margin: 0 var(--space-4); }
    .line { margin: 0 var(--space-4); }
    .parts { display: grid; gap: var(--space-8); margin: 0; padding: 0; list-style: none; }
    .part {
      display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-10); padding: var(--space-12) var(--space-16);
      border-radius: var(--sheet-row-radius); background: var(--sheet-row-bg);
    }
    .head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-8) var(--space-12); }
    .head > .label { flex: 1 1 calc(3 * var(--target-min)); }
    .thumb {
      flex: none; display: grid; place-items: center; width: var(--icon-button-size); height: var(--icon-button-size); border-radius: var(--shape-full);
      background: var(--pack-mark-safe-bg); color: var(--pack-mark-safe-fg); --icon-size: var(--icon-m);
    }
    .mark {
      flex: none; padding: var(--space-4) var(--space-12); border-radius: var(--shape-full); background: var(--pack-mark-safe-bg); color: var(--pack-mark-safe-fg);
      font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong);
    }
    .mark.ask { background: var(--pack-mark-ask-bg); color: var(--pack-mark-ask-fg); }
    .texts { display: grid; gap: var(--space-4); margin: 0; padding: var(--space-10) var(--space-14) var(--space-10) var(--space-32); border-radius: var(--sheet-cell-radius); background: var(--sheet-bg); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); overflow-wrap: anywhere; }
    .toggle { justify-self: start; }
    .warn { --note-bg: var(--pack-mark-ask-bg); --note-fg: var(--pack-mark-ask-fg); }
    .checks { display: flex; flex-wrap: wrap; gap: var(--space-8) var(--space-20); margin: 0 var(--space-4); padding: 0; list-style: none; }
    .check-line { display: flex; align-items: flex-start; gap: var(--space-8); min-width: 0; font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); --icon-size: var(--icon-m); }
    .check-line mh-icon { flex: none; color: var(--c-primary); }
    .check-line.no mh-icon { color: var(--c-warn); }
    .check-line.wait, .check-line.wait mh-icon { color: var(--c-on-surface-variant); }
    .said { min-width: 0; overflow-wrap: anywhere; }
    .answers { display: flex; flex-wrap: wrap; gap: var(--space-8); }
    .answers mh-button { flex: 1 1 auto; }
  `];

  /** Another package begins without any yes. */
  private anew(): void {
    this.allowed = false;
    this.cssToo = false;
    this.chosen = null;
    this.showTexts = false;
    this.waiting = [];
    this.ready = false;
    this.taking = false;
    this.failed = null;
    this.forgetAlarm();
    this.drawn = null;
    this.from = [];
    this.offered = [];
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.drawn) this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.alarm === null) this.forgetAlarm();
  }

  private forgetAlarm(): void {
    this.stopLooking();
    this.alarm = null;
    this.lookedAt = [];
  }

  /** It is coming in now: until that is over, its files have to stay on this page. */
  get busy(): boolean {
    return this.taking;
  }

  private emit(type: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  // ----- what comes in, and what the house has -----

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('pack')) {
      if (changed.get('pack')) this.anew();
      this.offered = this.incoming();
    }
    // what is being taken in stays as it was said yes to, though the house has more of it by the moment
    if (!this.taking || !this.drawn) this.draw();
    this.lookForAlarm();
  }

  /** What only shows at some moment of what the theme follows takes long to find: that goes on beside the window, once for the same package. */
  private lookForAlarm(): void {
    const { plan, house, alarmBy } = this.drawn!;
    if (plan.fakesAlarm !== null || !this.isConnected || same(alarmBy, this.lookedAt)) return;
    this.forgetAlarm();
    this.lookedAt = alarmBy;
    this.stopLooking = inSpareTime(livingAlarm(this.pack, house), (found) => { this.alarm = found; });
  }

  protected override updated(): void {
    const element = this.shadowRoot!.querySelector('mh-incoming-files');
    if (element === this.heard) return;
    this.heard = element;
    element?.addController({ hostUpdated: () => { if (this.heard === element) this.hear(element); } });
  }

  /** What its files are by now, and under which names. */
  private hear(element: MhIncomingFiles): void {
    const stand = (files: readonly PackWaiting[]): string => JSON.stringify(files.map(({ asked, name, why, there }) => [asked, name, why, there]));
    const now = element.waiting().map((file): PackWaiting => (file.kind === 'font' && file.why === null ? { ...file, contents: this.pack.bytes.get(file.asked) } : file));
    if (!this.taking && stand(now) !== stand(this.waiting)) this.waiting = now;
  }

  private incoming(): Incoming[] {
    const { pack: { theme, templates, files, bytes }, t } = this;
    const { byName } = usesOf(files.map(({ name, kind, type, bytes: size }) => ({ id: name, name, aliases: [], kind, type, bytes: size, small: 0, light: false, added: '' })),
      [...themeUses([theme]), ...templateFileUses(templates?.items ?? [], (text) => this.nameOf(text), t)]);
    return files.flatMap(({ name, kind }) => (bytes.has(name) ? [{ name, kind, bytes: bytes.get(name)!, for: placesOf(byName.get(name) ?? [], t) }] : []));
  }

  private nameOf(text: string): string {
    return readTemplate(text).draft?.name.trim() || this.t('pack.in.noName');
  }

  private draw(): void {
    const { pack, look: { themes, takenIn = [] }, files, templates: { library, ctx }, seed, t, away, waiting } = this;
    const [doc, view] = [library.list(), files?.source.view()];
    const devices = ctx.store.getDevices();
    const values = [...new Set(devices.flatMap(({ capabilityOrder }) => capabilityOrder))].sort().join(' ');
    const from = [pack, doc, view, seed, t.language, away, waiting, values, ...takenIn, ...themes];
    if (this.drawn && same(from, this.from)) return;
    this.from = from;
    const house = this.house(doc, values.split(' '));
    const plan = planPack(pack, house);
    const bare = onlyColours(pack, plan.theme.id);
    const items = [...plan.add, ...plan.update].map(({ id, text }): TemplateEntry => ({ id, text, rev: 1, from: 'other', consent: 1 }));
    this.drawn = {
      plan, house, alarmBy: [pack, seed, view, waiting], bare, bareOver: planPack({ theme: bare, files: [], bytes: new Map() }, house).room.over, own: this.ownCss(plan),
      doc: { revision: 0, items: [...items, ...doc.items.filter(({ id }) => !items.some((one) => one.id === id))], themes: { [plan.theme.id]: { kinds: plan.kinds, items: items.map(({ id }) => id), files: [] } } },
      example: this.drawn && JSON.stringify(this.drawn.plan.kinds) === JSON.stringify(plan.kinds) ? this.drawn.example : previewTile(plan.kinds, ctx),
      missing: this.missing(),
    };
  }

  private house(doc: TemplatesDoc, values: readonly string[]): HouseNow {
    const { look, files, seed, t, away, waiting } = this;
    const source = files?.source ?? NOWHERE;
    const { files: known, used, limit } = source.view();
    const own = look.themes.filter(({ id }) => !BUILT_IN.some((built) => built.id === id));
    const pictures = picturesOf(known);
    return {
      themes: own, themesBytes: themesBytes(own),
      // whoever makes a theme here is nobody to it, and what came from somebody else is marked
      own: new Set(own.filter(({ id, maker }) => maker === '' && !(look.takenIn ?? []).includes(id)).map(({ id }) => id)),
      templates: doc.items.map((entry) => ({ id: entry.id, text: entry.text, from: entry.from, ...(works(entry) ? {} : { waiting: true as const }) })),
      templatesBytes: templatesBytes(doc), packs: doc.themes,
      capabilities: new Set(values.flatMap((id) => [id, baseIdOf(id)])),
      files: { free: limit.bytes - used.bytes, count: limit.files - used.files, there: new Set(waiting.filter(({ there }) => there).map(({ asked }) => asked)) },
      names: this.heard?.renamed() ?? new Map(),
      colours: (name) => {
        const file = waiting.find(({ asked }) => asked === name);
        return file ? [...file.colours ?? [], ...(file.average === undefined ? [] : [file.average])] : pictures(name);
      },
      seed, language: t.language, away,
    };
  }

  /** The CSS that comes along, of the theme and in its templates, and on how many lines of it something waits for a yes or never works. */
  private ownCss({ theme, add, update }: InPlan): Drawn['own'] {
    const texts = [...theme.css?.text.trim() ? [theme.css.text] : []];
    let lines = 0;
    if (texts.length > 0) {
      const { never, notYet } = cssLines(texts[0]!, theme.css!.version);
      lines += never.size + notYet.size;
    }
    for (const { template } of [...add, ...update].map(({ text }) => readTemplate(text))) {
      if (!template || template.css.trim() === '') continue;
      texts.push(template.css);
      lines += new Set(templateCss(template.css, partsOf(template), { list: 'narrow', prefix: 'k', looks: [] }).problems.filter(({ kind }) => kind !== 'important').map(({ line }) => line)).size;
    }
    return { bytes: texts.reduce((sum, text) => sum + lengthOf(text), 0), lines, letters: lettersInCss(theme).length > 0 };
  }

  /** What it names that neither came along nor is here, once it is known what is; of one that is lost only the name is. */
  private missing(): readonly string[] {
    const { pack: { theme, templates, bytes }, files, t } = this;
    if (!files || files.source.why() === 'wait') return [];
    const here = files.source.view().files.filter(({ lost }) => !lost);
    return usesOf(here, [...themeUses([theme]), ...templateFileUses(templates?.items ?? [], () => '', t)]).missing.filter((name) => !bytes.has(name));
  }

  // ----- the answers -----

  /** What comes in of it that only works once somebody of the house said yes to it. */
  private get comes(): { templates: number; files: number } {
    const { plan: { add, update } } = this.drawn!;
    return { templates: add.length + update.length, files: this.away ? 0 : this.offered.length };
  }

  private get mayGo(): boolean {
    const { templates, files } = this.comes;
    return !this.taking && !this.drawn!.plan.room.over && (this.allowed || templates + files === 0) && (files === 0 || this.ready);
  }

  /** The devices that this very theme has here already. */
  private get slotsBefore(): Slots {
    return this.templates.slots?.[this.drawn!.plan.theme.id] ?? NO_SLOTS;
  }

  private get slots(): Slots {
    return this.chosen ?? this.slotsBefore;
  }

  private take(): void {
    if (!this.mayGo) return;
    const { drawn, cssToo: css, slots, slotsBefore } = this;
    const letGo = Object.keys(slots).length === 0 && Object.keys(slotsBefore).length > 0;
    this.taking = true;
    this.failed = null;
    let told = false;
    this.emit('pack-take', {
      plan: drawn!.plan, answers: { allow: true, allowCss: css, slots, ...(letGo ? { letGo } : {}) }, files: this.comes.files > 0 ? this.heard : null,
      done: (result) => {
        if (told) return;
        told = true;
        this.taking = false;
        if (result?.ok) { this.leave(); return; }
        this.failed = result ? (result.left ? 'pack.in.failed.left' : `pack.in.failed.${result.at}`) : null;
        this.dispatchEvent(new CustomEvent('pack-told'));
        void this.updateComplete.then(() => { this.closest('mh-sheet')?.keepFocus(); });
      },
    } satisfies PackTake);
  }

  private takeColours(): void {
    const { bare, bareOver } = this.drawn!;
    if (this.taking || bareOver) return;
    if (bare.css?.text) allowCss(safeStorage(() => window.localStorage), bare.id, bare.css.text, this.cssToo, bare.css.version);
    this.emit('pack-colours', { file: bare, poor: poorPlaces(bare, shownSeed(bare, this.seed) ?? this.seed) } satisfies PackColours);
    this.leave();
  }

  private leave(): void {
    this.dispatchEvent(new CustomEvent('pack-leave'));
  }

  // ----- the page -----

  override render() {
    const { t, drawn, taking, failed } = this;
    if (!drawn) return nothing;
    const { bareOver, missing } = drawn;
    return html`<div class="stack">
      ${this.renderLooks()}
      <section><h3 id="inside">${t('pack.in.inside')}</h3>
        <ul class="parts" role="list" aria-labelledby="inside">${this.renderColours()}${this.renderCss()}${this.renderTemplates()}${this.renderFiles()}${this.renderAsks()}</ul></section>
      ${missing.length > 0 ? html`<mh-note icon="info">${t('import.filesMissing', { names: missing.join(', ') })}</mh-note>` : nothing}
      <ul class="checks" role="list">${this.checks().map(({ ok, said }) => html`<li class=${ok === null ? 'check-line wait' : ok ? 'check-line' : 'check-line no'}><mh-icon name=${ok === null ? 'schedule' : ok ? 'check' : 'warning'} ?filled=${ok === false}></mh-icon><span class="said">${said}</span></li>`)}</ul>
      <p class="found unseen" role="status">${drawn.plan.fakesAlarm === null && this.alarm ? t('pack.in.no.alarm') : nothing}</p>
      ${bareOver ? html`<mh-note icon="warning" tone="error">${t(bareOver.what === 'themes' ? 'import.full' : 'import.tooBig')}</mh-note>` : nothing}
      ${this.renderTicks()}
      ${failed ? html`<mh-note role="alert" icon="error" tone="error">${t(failed)}</mh-note>` : nothing}
      <div class="answers">
        <mh-button variant="text" block ?disabled=${taking} @click=${() => { this.leave(); }}>${t('section.dialog.cancel')}</mh-button>
        <mh-button variant="tonal" block ?disabled=${taking || bareOver !== null} @click=${() => { this.takeColours(); }}>${t('pack.in.only')}</mh-button>
        <mh-button block ?busy=${taking} ?disabled=${!taking && !this.mayGo} @click=${() => { this.take(); }}>${taking ? nothing : html`<mh-icon name="check"></mh-icon>`}${t('pack.in.go')}</mh-button>
      </div>
    </div>`;
  }

  /** One tile of this house, twice: as it would be drawn without a yes, and with one. */
  private renderLooks() {
    const { t, drawn, safe, seed, mode, cssToo, files, waiting, templates: { ctx } } = this;
    const { plan, bare, doc, example, own } = drawn!;
    const { templates, files: count } = this.comes;
    const after = templates > 0 || Object.keys(plan.kinds).length > 0 ? 'pack.in.with' : count > 0 ? 'pack.in.withFiles' : null;
    const narrow = !cssToo && (own.lines > 0 || own.letters);
    return html`<div class="looks">
      <div class="look"><h3><mh-icon name="shield"></mh-icon>${t('pack.in.without')}</h3>
        <mh-pack-preview .ctx=${ctx} .file=${bare} seed=${seed} mode=${mode} .example=${example} ?off=${safe}></mh-pack-preview></div>
      <div class="look">${after ? html`<h3><mh-icon name="check"></mh-icon>${t(after)}</h3>` : nothing}
        <mh-pack-preview .ctx=${ctx} .file=${plan.theme} seed=${seed} mode=${mode} .example=${example} .doc=${doc} .slots=${this.slots} .files=${files} .waiting=${waiting} ?allowed=${cssToo} ?off=${safe}></mh-pack-preview>
        ${narrow ? html`<p class="line">${t(own.letters ? 'pack.in.narrow' : 'pack.in.narrowCss')}</p>` : nothing}</div>
    </div>`;
  }

  private renderPart(icon: IconName, title: string, about: string, mark: Mark | null, inside: unknown = nothing) {
    return html`<li class="part"><div class="head"><span class="thumb"><mh-icon name=${icon}></mh-icon></span>
        <span class="label">${title}${about ? html` <small>${about}</small>` : nothing}</span>
        ${mark ? html`<span class="mark ${mark}">${this.t(`pack.in.${mark}`)}</span>` : nothing}</div>${inside}</li>`;
  }

  private renderColours() {
    const { t, pack: { theme: { css: _css, ...values }, live } } = this;
    // its CSS is a part of its own
    const count = valueCount(values);
    const follows = live ? liveCount(live) : 0;
    const about = [
      t(count === 1 ? 'pack.in.lookCountOne' : 'pack.in.lookCount', { count }),
      ...(live ? [t(follows === 1 ? 'pack.in.liveOne' : 'pack.in.live', { count: follows, sources: listed(sourcesOf(live).map((source) => within(t(`live.source.${source}` as MessageKey))), t) })] : []),
    ];
    return this.renderPart('palette', t('pack.in.look'), about.join(' · '), 'safe');
  }

  private renderCss() {
    const { t } = this;
    const { bytes, lines } = this.drawn!.own;
    if (bytes === 0) return nothing;
    return this.renderPart('code', t('pack.in.css', { size: fileSize(bytes, t) }), lines === 0 ? t('pack.in.cssSafe') : t(lines === 1 ? 'pack.in.cssLinesOne' : 'pack.in.cssLines', { count: lines }), 'device');
  }

  private kindsOf(kinds: readonly ForKind[]): string {
    const { t } = this;
    return listed(kinds.includes('any') ? [within(t('templateKinds.all'))] : kinds.map((kind) => t(`pack.kinds.${kind as Exclude<ForKind, 'any'>}`)), t);
  }

  private renderTemplates() {
    const { t, showTexts } = this;
    const { add, update, texts, falls } = this.drawn!.plan;
    const all = [...add, ...update];
    if (all.length === 0) return nothing;
    const names = all.map(({ text }) => {
      const kinds = readTemplate(text).draft?.kinds ?? [];
      return kinds.length > 0 ? `${this.nameOf(text)} (${this.kindsOf(kinds)})` : this.nameOf(text);
    });
    const warnings = new Set([
      ...all.filter(({ id }) => !isStarterId(id)).flatMap(({ text }) => saysState(this.nameOf(text), readTemplate(text), t) ?? []),
      ...falls.map(({ template, block, capability }) => t('pack.in.falls', { name: template, what: `${within(t(`template.block.${block}` as MessageKey))} ‘${capability}’` })),
    ]);
    return this.renderPart('view_quilt', all.length === 1 ? t('pack.in.template') : t('pack.in.templates', { count: all.length }), listed(names, t), 'ask', html`
      ${texts.length > 0 ? html`<mh-button class="toggle" variant="text" expanded=${showTexts ? 'true' : 'false'} @click=${() => { this.showTexts = !showTexts; }}>${t(showTexts ? 'pack.in.textsHide' : 'pack.in.texts')}</mh-button>` : nothing}
      ${showTexts && texts.length > 0 ? html`<ul class="texts" aria-label=${t('pack.in.texts')}>${texts.map(({ text }) => html`<li>${text}</li>`)}</ul>` : nothing}
      ${[...warnings].map((said) => html`<mh-note class="warn" icon="warning">${said}</mh-note>`)}`);
  }

  private renderFiles() {
    const { t, offered, away } = this;
    const count = offered.length;
    if (count === 0) return nothing;
    const size = fileSize(offered.reduce((sum, { bytes }) => sum + bytes.length, 0), t);
    const title = t(count === 1 ? 'pack.in.filesOne' : 'pack.in.files', { count, size });
    if (away) return this.renderPart('image', title, t(count === 1 ? 'pack.in.filesAwayOne' : 'pack.in.filesAway', { count }), null);
    const what = listed(FILE_KINDS.flatMap((kind) => {
      const own = offered.filter((file) => file.kind === kind).length;
      return own === 0 ? [] : [`${own} ${within(t(own === 1 ? `files.kind.${kind}` : `files.kinds.${kind}`))}`];
    }), t);
    return this.renderPart('image', title, t(count === 1 ? 'pack.in.filesWaitOne' : 'pack.in.filesWait', { what }), 'ask', html`
      <mh-incoming-files bare .t=${t} .files=${this.files} .offered=${offered} .tools=${this.tools}
        @incoming-ready=${(e: CustomEvent<{ can: boolean }>) => { e.stopPropagation(); this.ready = e.detail.can; }}></mh-incoming-files>`);
  }

  // ----- the devices it asks for -----

  private asked(slot: PlanSlot): AskedSlot {
    const { t } = this;
    const { name, label, for: kinds, optional } = slot;
    const said = slot.in.length > 0 ? t('pack.in.slotIn', { label, name: listed(slot.in, t) }) : label;
    const none = { optional, none: t('pack.in.slotNone') };
    if (slot.live && slot.in.length === 0) {
      return kinds.includes('lamp')
        ? { name, label: said, value: 'device', ...none, fits: ({ capabilities }) => Object.values(capabilities).some(({ baseId }) => baseId === 'light_hue') }
        : { name, label: said, value: 'value', ...none, fits: ({ capabilities }) => Object.values(capabilities).some(isNumber) };
    }
    return { ...askedSlot({ name, label, kinds: kinds.filter((kind) => kind !== 'lamp' && kind !== 'number') as ForKind[], optional }), label: said, ...none };
  }

  private renderAsks() {
    const { t, slots, templates: { ctx } } = this;
    const { slots: asked } = this.drawn!.plan;
    if (asked.length === 0) return nothing;
    const needed = asked.filter(({ name, optional }) => !optional && !Object.hasOwn(slots, name)).map(({ label }) => label);
    const names = asked.map(({ name }) => `‘${name}’`);
    return this.renderPart('devices', t(asked.length === 1 ? 'pack.in.asks' : 'pack.in.asksMany', { count: asked.length, names: listed(names, t) }), '', null, html`
      <mh-slot-list .ctx=${ctx} .asked=${asked.map((slot) => this.asked(slot))} .slots=${slots} ?inert=${this.taking}
        @slots=${(e: CustomEvent<{ slots: Slots }>) => { e.stopPropagation(); this.chosen = e.detail.slots; }}></mh-slot-list>
      ${needed.length > 0 ? html`<mh-note icon="info">${t('pack.in.slotNeed', { names: listed(needed, t) })}</mh-note>` : nothing}`);
  }

  // ----- what was checked -----

  private checks(): Check[] {
    const { t } = this;
    const { plan, bareOver } = this.drawn!;
    const { poor, unmeasured, room, renamed, broken } = plan;
    const alarm = plan.fakesAlarm ?? this.alarm;
    const no = (said: string): Check => ({ ok: false, said });
    const yes = (said: string): Check => ({ ok: true, said });
    const newer = this.newer(plan);
    const fell = this.fell();
    return [
      ...(fell.length > 0 ? [no(t('pack.in.dropped', { what: listed(fell, t) }))] : []),
      ...(poor > 0 ? [no(t(poor === 1 ? 'pack.in.no.legibleOne' : 'pack.in.no.legible', { count: poor }))] : []),
      ...(unmeasured.length > 0 ? [no(t('pack.in.unmeasured', { names: listed([...new Set(unmeasured)], t) }))] : []),
      ...(poor === 0 && unmeasured.length === 0 ? [yes(t('pack.in.ok.legible'))] : []),
      alarm === null ? { ok: null, said: t('pack.in.wait.alarm') } : alarm ? no(t('pack.in.no.alarm')) : yes(t('pack.in.ok.alarm')),
      yes(t('pack.in.ok.net')),
      ...(room.over ? (bareOver ? [] : [no(t('pack.in.no.fits', { what: this.overWords(room.over) }))]) : this.comes.templates > 0 ? [yes(t('pack.in.ok.fits', { count: room.templates, limit: room.limit }))] : []),
      ...renamed.map(({ from, to }) => no(t('pack.in.renamed', { from, to }))),
      ...(newer.length > 0 ? [yes(t('pack.in.update', { names: listed(newer, t) }))] : []),
      ...[...new Set(broken)].map((name) => no(t('pack.in.broken', { name }))),
    ];
  }

  /** What fell away as it was read, by what it was: of what stays in part, that something of it did. */
  private fell(): string[] {
    const { t, pack: { templates }, dropped } = this;
    const all: Record<'templates' | 'kinds' | 'values' | 'other', number> = { templates: 0, kinds: 0, values: 0, other: 0 };
    const [live, files] = [new Set<string>(), new Set<string>()];
    let css = false;
    for (const at of dropped) {
      const [part, group, name] = at.split('.');
      const inside = at.slice(`${part}.${group}.`.length);
      if (at === 'css') css = true;
      else if (at === 'templates.items' || at === 'templates.kinds') all.other += 1;
      // a field of one that did come in
      else if (part === 'templates' && group === 'items') all[templates?.items.some(({ id }) => inside.startsWith(`${id}.`)) ? 'other' : 'templates'] += 1;
      else if (part === 'templates' && group === 'kinds') all.kinds += 1;
      else if (part === 'live' && (group === 'seed' || name !== undefined)) live.add(group === 'seed' ? group : `${group}.${name}`);
      else if ((part === 'files' && group !== undefined && name === undefined) || (part === 'embedded' && group !== undefined)) files.add(at.slice(part.length + 1));
      else if ((part === 'values' && name !== undefined) || (part === 'knobs' && group !== undefined)) all.values += 1;
      else all.other += 1;
    }
    const some = (count: number, one: MessageKey, many: MessageKey): string[] => (count === 0 ? [] : [t(count === 1 ? one : many, { count })]);
    return [
      ...some(all.templates, 'pack.in.template', 'pack.in.templates'), ...some(all.kinds, 'pack.in.dropped.kindsOne', 'pack.in.dropped.kinds'), ...some(live.size, 'pack.out.liveCountOne', 'pack.out.liveCount'),
      ...some(files.size, 'pack.in.dropped.filesOne', 'pack.in.dropped.files'), ...some(all.values, 'pack.in.dropped.valuesOne', 'pack.in.dropped.values'),
      ...(css ? [t('pack.in.dropped.css')] : []), ...some(all.other, 'pack.in.dropped.otherOne', 'pack.in.dropped.other'),
    ];
  }

  /** What is here already and is brought up to date; one of the app itself only waited for a yes. */
  private newer({ replaces, update }: InPlan): string[] {
    return [...new Set([...(replaces === null ? [] : [replaces || this.t('files.use.noName')]), ...update.filter(({ id }) => !isStarterId(id)).map(({ text }) => this.nameOf(text))])];
  }

  private overWords(over: PackOver): string {
    const { t } = this;
    switch (over.what) {
      case 'templates': return t(over.count === 1 ? 'pack.in.over.templatesOne' : 'pack.in.over.templates', { count: over.count });
      case 'size': return t('pack.in.over.size', { size: fileSize(over.bytes, t) });
      case 'files': return over.bytes > 0 ? t('pack.in.over.files', { size: fileSize(over.bytes, t) }) : t(over.count === 1 ? 'pack.in.over.fileCountOne' : 'pack.in.over.fileCount', { count: over.count });
      case 'themes': return t('pack.in.over.themes', { limit: LIMITS_LOOKS.themes });
      case 'look': return t('pack.in.over.look');
    }
  }

  // ----- the yes -----

  private renderTicks() {
    const { t, away, allowed, cssToo } = this;
    const { templates, files } = this.comes;
    const css = this.drawn!.own.bytes > 0;
    const where = this.templates.library.where();
    // a library that only this page has goes for no other screen
    const help = away ? 'pack.in.allowAwayHelp' : where === 'browser' || where === 'demo' ? 'pack.in.allowBrowserHelp' : 'pack.in.allowHelp';
    if (!css && templates + files === 0) return nothing;
    return html`<div class="rows">
      ${templates + files > 0 ? this.renderTick(t(away ? 'pack.in.allowAway' : 'pack.in.allow'), t(help), allowed, () => { this.allowed = !allowed; }) : nothing}
      ${css ? this.renderTick(t('pack.in.allowCss'), t('pack.in.allowCssHelp'), cssToo, () => { this.cssToo = !cssToo; }) : nothing}</div>`;
  }

  private renderTick(label: string, help: string, on: boolean, toggle: () => void) {
    return html`<button class="row check" role="checkbox" aria-checked=${on ? 'true' : 'false'} ?disabled=${this.taking} @click=${toggle}>
      <mh-icon name=${on ? 'check_box' : 'check_box_outline_blank'} ?filled=${on}></mh-icon><span class="label">${label} <small>${help}</small></span></button>`;
  }
}

if (!customElements.get('mh-import-panel')) customElements.define('mh-import-panel', MhImportPanel);

declare global {
  interface HTMLElementTagNameMap { 'mh-import-panel': MhImportPanel }
}
