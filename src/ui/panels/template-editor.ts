import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { isDeviceTile } from '../../dashboard/types';
import { houseNet } from '../../dashboard/hero';
import type { HistoryRef } from '../../homey/client';
import type { Device } from '../../homey/types';
import type { MessageKey } from '../../i18n';
import { createTemplateEditor, type TemplateDraft, type TemplateEditor } from '../../templates/edit';
import { newTemplateId } from '../../templates/ids';
import { freeTemplateName, isSameName, works } from '../../templates/library';
import { createTemplateScope } from '../../templates/scope';
import type { TemplateLibrary } from '../../templates/source';
import { TEMPLATE_LIMITS, type ForKind, type TemplateEntry, type TemplateSlot } from '../../templates/types';
import type { Place } from '../../value-text/parse';
import type { ValueScope } from '../../value-text/scope';
import type { Slots } from '../../value-text/types';
import type { UiContext } from '../app/context';
import { PHONE_MAX_PX } from '../breakpoints';
import type { IconName } from '../icons/icons';
import { tileView } from '../model/tile-view';
import '../parts/button';
import '../parts/dialog';
import '../parts/icon';
import '../parts/note';
import { sharedStyles } from '../parts/shared-styles';
import '../parts/sheet';
import '../parts/text-field';
import { phoneMedia, watchPhone } from '../phone';
import type { MhTemplateBlocks } from './template-blocks';
import type { MhTemplateCss } from './template-css';
import { exampleFor, fillSlots, goesWith, sayPlain, valuesOf, type TemplateExample, type TemplateLook } from './template-preview';
import { kindWords } from './template-review';
import type { MhTemplateText, TextShownOn } from './template-text';
import { summaryOf } from '../model/template-summary';
import { sayRefusal, type OpenTemplate, type TemplateCssDetail } from './templates-library';

/** What is being written, for the tiles of this page: they are drawn with it until it is null, and nobody else sees it. */
export interface TemplateTry { id: string; text: string; pasted?: true }

type Tab = 'blocks' | 'text' | 'css';
/** Each is only fetched when somebody looks at it. */
const TABS: readonly { id: Tab; icon: IconName; label: MessageKey; load(): Promise<unknown> }[] = [
  { id: 'blocks', icon: 'view_agenda', label: 'template.tab.blocks', load: () => import('./template-blocks') },
  { id: 'text', icon: 'code', label: 'template.tab.text', load: () => import('./template-text') },
  { id: 'css', icon: 'palette', label: 'template.tab.css', load: () => import('./template-css') },
];
type View = MhTemplateBlocks | MhTemplateText | MhTemplateCss;

/** What is said at the bottom: it is kept, or why it is not. */
interface Told { text: string; tone: 'ok' | 'neutral' | 'error' }

/**
 * The window in which a template is written, beside the dashboard: how it looks on tiles, and under that its blocks, its text
 * or its own CSS, all three of the same template. Nothing of it is kept before somebody saves, whatever is done; then it goes
 * to `library`, and when that refuses everything stays as it is. Reports `template-draft` { draft } (`TemplateTry` or null)
 * for the tiles of this page, at most once for every picture, `template-css` (`TemplateCssDetail`) for a copy whose CSS this
 * device allows as it does that of the other one, and `close`. Whoever wants to close it or leaves the page asks `leave()`
 * first. Only for a device that may change something.
 */
export class MhTemplateEditor extends LitElement {
  static override properties = {
    ctx: { attribute: false }, library: { attribute: false }, open: { type: Boolean }, opened: { attribute: false }, tiles: { type: Number }, look: { attribute: false },
    cssAllowed: { attribute: false }, useOnly: { type: Boolean },
    tab: { state: true }, ready: { state: true }, naming: { state: true }, wrong: { state: true }, asking: { state: true }, busy: { state: true }, told: { state: true },
    history: { state: true },
  };

  declare ctx: UiContext;
  declare library: TemplateLibrary;
  declare open: boolean;
  /** The template it is about; another one begins anew. */
  declare opened: OpenTemplate | null;
  /** On how many tiles it is, of the tiles that are kept; null where nobody knows. */
  declare tiles: number | null;
  /** What the dashboard looks like. */
  declare look: TemplateLook | null;
  /** Whether the CSS of one of somebody else may do everything on this device. */
  declare cssAllowed: ((id: string, css: string) => boolean) | undefined;
  declare useOnly: boolean;
  private declare tab: Tab;
  /** The views that are here. */
  private declare ready: ReadonlySet<Tab>;
  /** What stands in the field for its name; null: there is no such field. */
  private declare naming: string | null;
  private declare wrong: 'nameTaken' | 'nameEmpty' | null;
  /** It is asked whether what was changed may go. */
  private declare asking: { answer(yes: boolean): void; given: Promise<boolean> } | null;
  private declare busy: boolean;
  private declare told: Told | null;
  /** The values that the hub keeps, once it is asked. */
  private declare history: readonly HistoryRef[] | null;

  private editor: TemplateEditor | null = null;
  /** What it began with. */
  private begun: OpenTemplate | null = null;
  /** The text the library had when this was last the same; null: it had none. */
  private kept: string | null = null;
  /** The text that was last to be kept: it can be, although that was never said. */
  private sent: string | null = null;
  /** The text is of somebody else, as far as the library does not say. */
  private fromOther = false;
  /** The one of somebody else, with a yes, that this is a copy of, and its CSS; null: it is no such copy, or has that yes itself. */
  private taken: { id: string; css: string } | null = null;
  /** It is a copy that nobody has yet. */
  private copied = false;
  private name = '';
  private kinds: readonly ForKind[] = [];
  private asked: readonly TemplateSlot[] = [];
  private example: TemplateExample | null = null;
  /** The devices somebody chose for what it asks for; null: nobody did. */
  private chosen: Slots | null = null;
  private filled: { key: string; slots: Slots; samples: readonly Device[] } = { key: '', slots: {}, samples: [] };
  private shownOn: { of: readonly unknown[]; device: TextShownOn; scope: ValueScope | null } = { of: [], device: null, scope: null };
  private stops: (() => void)[] = [];
  private readonly narrow = phoneMedia();
  private stopNarrow: (() => void) | null = null;
  private frame = 0;
  /** What the tiles were told last. */
  private tried = 'null';

  constructor() {
    super();
    this.open = false;
    this.opened = null;
    this.tiles = null;
    this.look = null;
    this.cssAllowed = undefined;
    this.useOnly = false;
    this.tab = 'blocks';
    this.ready = new Set();
    this.naming = null;
    this.wrong = null;
    this.asking = null;
    this.busy = false;
    this.told = null;
    this.history = null;
  }

  static override styles = [sharedStyles, css`
    :host { display: contents; }
    /* the last of it stands at the edge of the window, over what scrolls */
    .all { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-16); min-width: 0; margin-bottom: calc(-1 * var(--space-24)); }
    [role="tablist"] { display: flex; box-shadow: inset 0 calc(-1 * var(--field-outline-width) / 2) 0 var(--c-outline-variant); }
    [role="tab"] {
      all: unset; box-sizing: border-box; position: relative; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: var(--space-8); min-height: var(--target-min); padding: 0 var(--space-16);
      color: var(--c-on-surface-variant); font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong); --icon-size: var(--icon-m);
    }
    [role="tab"]:hover { background: color-mix(in srgb, currentColor var(--state-hover), transparent); }
    [role="tab"]:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: calc(var(--focus-width) * -1); }
    [role="tab"][aria-selected="true"] { color: var(--c-primary); }
    [role="tab"][aria-selected="true"]::after { content: ""; position: absolute; inset: auto 0 0; height: var(--sheet-grab-height); border-radius: var(--shape-full); background: currentColor; }
    [role="tabpanel"] { min-width: 0; min-height: calc(var(--target-min) * 4); }
    .small { margin: 0; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    /* right under the name */
    .title { display: flex; align-items: center; justify-content: space-between; gap: var(--space-8); margin: calc(-1 * var(--space-8)) 0 calc(-1 * var(--space-8)); }
    .title > .small { flex: 1; }
    .naming { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-8); }
    .naming > div { display: flex; flex-wrap: wrap; justify-content: end; gap: var(--space-8); }
    .foot {
      position: sticky; bottom: calc(-1 * var(--space-24)); z-index: var(--layer-box-top); display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-8); margin: 0 calc(-1 * var(--space-20)); padding: var(--space-12) var(--space-20) var(--space-16);
      background: var(--sheet-bg); box-shadow: 0 calc(-1 * var(--field-outline-width) / 2) 0 var(--c-outline-variant);
    }
    .told:empty { display: none; }
    .ways { display: flex; flex-wrap: wrap; align-items: center; justify-content: end; gap: var(--space-8); }
    .ways > :first-child { margin-inline-end: auto; }
    @media (width < ${PHONE_MAX_PX}px) {
      [role="tab"] { flex: 1 1 auto; padding: 0 var(--space-8); }
    }
  `];

  /** It was open the last time it was drawn. */
  private up = false;

  // ----- what it is about -----

  private get shown(): boolean {
    return this.open && !this.useOnly && this.opened !== null;
  }

  private get isPhone(): boolean {
    return this.narrow?.matches ?? false;
  }

  private get entry(): TemplateEntry | undefined {
    const { id } = this.editor!.draft();
    return this.library.list().items.find((entry) => entry.id === id);
  }

  /**
   * It is of somebody else and nobody said yes to it, so that saving it does not say yes either; also when it was changed
   * here. What this device wrote away from home waits too, and is its own.
   */
  private get pasted(): boolean {
    const { entry, library } = this;
    if (!entry) return this.fromOther;
    return !works(entry) && (this.fromOther || library.where() !== 'away' || !library.writtenHere(entry.id, entry.text));
  }

  /**
   * It is still a copy of one of somebody else that has a yes: kept, it is that too, with the same yes, for as long as the
   * CSS in it is not that of who writes here.
   */
  private get theirs(): boolean {
    const { taken, entry } = this;
    return taken !== null && this.has(taken.css) && !(entry && works(entry));
  }

  /** Whether this device allows the CSS of what it is a copy of. */
  private get freed(): boolean {
    const { taken } = this;
    return taken !== null && taken.css.trim() !== '' && this.cssAllowed?.(taken.id, taken.css) === true;
  }

  /** Whether this is the CSS in it; of what cannot be read nobody knows that it is another one. */
  private has(css: string): boolean {
    const editor = this.editor!;
    return !editor.readable() || (editor.draft().read.draft?.css ?? '') === css;
  }

  /** Its CSS is of somebody else and not allowed here, also when what it is a copy of is not there any more. */
  private get bound(): boolean {
    return this.pasted || (this.theirs && !this.freed);
  }

  /** Somebody else made it, as it is kept or would be kept as a copy. */
  private get ofOther(): boolean {
    const { entry } = this;
    return this.pasted || this.theirs || (entry?.from === 'other' && works(entry));
  }

  /** It is one of the house as a tile sees that; what is kept away from home never is. */
  private get ofHouse(): boolean {
    const { entry } = this;
    return entry ? entry.from === 'house' : !this.ofOther && this.library.where() !== 'away';
  }

  /**
   * What its CSS may do here, the same as on the tiles of this page. As it is kept: everything when it is of the house. While
   * it is written: everything, unless the CSS was made by somebody else and is not allowed on this device.
   */
  private listFor({ id, read }: TemplateDraft): 'wide' | 'narrow' {
    const own = read.draft?.css ?? '';
    if (this.cssAllowed?.(id, own)) return 'wide';
    if (!this.toTry()) return this.entry!.from === 'house' ? 'wide' : 'narrow';
    const copied = this.library.list().items.some((entry) => entry.from === 'other' && summaryOf(entry.text).css === own && !this.cssAllowed?.(entry.id, own));
    return this.bound || copied ? 'narrow' : 'wide';
  }

  /** On how many tiles it is: a copy is on none, whatever is known of what it is a copy of. */
  private get on(): number | null {
    return this.editor && this.editor.draft().id !== this.opened?.id ? 0 : this.tiles;
  }

  private begin({ id, text, pasted }: OpenTemplate): void {
    this.leaveIt();
    const editor = createTemplateEditor({ id, text });
    this.editor = editor;
    this.begun = this.opened;
    this.fromOther = pasted === true;
    [this.sent, this.taken] = [null, null];
    this.kept = this.entry ? text : null;
    this.copied = false;
    [this.example, this.chosen, this.name, this.kinds, this.asked] = [null, null, '', [], []];
    [this.naming, this.wrong, this.told, this.busy] = [null, null, null, false];
    this.follow();
    void this.show(editor.readable() ? 'blocks' : 'text');
    this.askHistory();
  }

  private follow(): void {
    for (const stop of this.stops.splice(0)) stop();
    if (!this.isConnected || !this.editor) return;
    this.stops = [
      this.editor.subscribe(() => { this.told = null; this.requestUpdate(); }),
      this.library.subscribe(() => this.requestUpdate()),
    ];
  }

  /** It goes: the tiles are what they were, and whoever waits for an answer has one. */
  private leaveIt(): void {
    for (const stop of this.stops.splice(0)) stop();
    this.asking?.answer(true);
    this.editor = null;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.send(null);
  }

  private askHistory(): void {
    this.history = null;
    const { history } = this.ctx;
    if (!history) return;
    const mine = this.editor;
    void (history.listed ? history.listed() : history.sources()).then((sources) => { if (this.editor === mine) this.history = sources; }, () => {});
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.stopNarrow = this.narrow && watchPhone(this.narrow, () => this.requestUpdate());
    this.follow();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stopNarrow?.();
    this.stopNarrow = null;
    for (const stop of this.stops.splice(0)) stop();
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (!this.shown) {
      if (this.editor) this.leaveIt();
      return;
    }
    const { opened, begun } = this;
    // the same one told once more is no reason to lose what was written
    if (!this.editor || opened!.id !== begun?.id || opened!.text !== begun.text) this.begin(opened!);
    else if (changed.has('library')) this.follow();
    this.meet();
    this.learn();
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed);
    if (this.editor && this.isConnected && this.frame === 0) this.frame = requestAnimationFrame(() => { this.frame = 0; if (this.editor) this.send(this.toTry()); });
    const sheet = this.renderRoot.querySelector('mh-sheet');
    // only then: what it was opened from has to be seen for as long as the focus is still there
    if (this.shown && !this.up) void sheet?.updateComplete.then(() => { if (this.shown) this.dispatchEvent(new CustomEvent('template-up', { bubbles: true, composed: true })); });
    this.up = this.shown;
    // a button that cannot be used any more lets go of the focus
    sheet?.keepFocus();
    // what gets the focus scrolls to where the buttons at the bottom are not over it
    const foot = this.renderRoot.querySelector<HTMLElement>('.foot');
    if (foot && sheet?.scroller) sheet.scroller.style.scrollPaddingBottom = `${foot.offsetHeight}px`;
  }

  /**
   * What the library has now can be just what is here, or what went there without an answer: then that is kept, and only
   * what was done since is a change.
   */
  private meet(): void {
    if (this.busy || this.library.why() !== null) return;
    const [editor, text, failed] = [this.editor!, this.entry?.text, this.told?.tone === 'error'];
    const draft = editor.draft();
    if (text === undefined || text === this.kept || (text !== this.sent && text !== draft.text)) return;
    this.keptNow(text);
    if (failed && text === this.sent) this.told = this.sayKept(draft, this.pasted);
  }

  /** What is known of it now; while its text cannot be read that is what was known before. */
  private learn(): void {
    const { ctx, opened } = this;
    const { read } = this.editor!.draft();
    if (read.draft) [this.name, this.kinds] = [read.draft.name, read.draft.kinds];
    if (read.template) this.asked = read.template.slots;
    const kinds = this.kinds.length > 0 ? this.kinds : (['any'] as const);
    if (!this.example || !goesWith(kinds, this.example.spec)) this.example = exampleFor(kinds, ctx, opened?.deviceId);

    const { example: { spec, device, own }, asked, chosen } = this;
    const key = JSON.stringify([asked.map(({ name, kinds: of, optional }) => [name, of, optional]), device?.id, chosen, ctx.store.getDevices().length]);
    if (this.filled.key !== key) this.filled = { key, ...fillSlots(asked, chosen, ctx, device?.id) };

    const { slots, samples } = this.filled;
    const now = own && device ? ctx.store.getDevice(device.id) ?? device : device;
    const of = [ctx, spec, now, slots, this.history];
    if (this.shownOn.of.length > 0 && this.shownOn.of.every((one, at) => one === of[at])) return;
    if (!now || !isDeviceTile(spec)) { this.shownOn = { of, device: null, scope: null }; return; }
    const snapshot = ctx.store.getSnapshot();
    this.shownOn = {
      // what only stands in as an example is not what somebody chose: there is nothing to say of what that lacks
      of, device: { spec, device: now, slots: Object.fromEntries(Object.entries(slots).filter(([name]) => chosen && Object.hasOwn(chosen, name))), ...(this.history ? { history: this.history } : {}) },
      scope: createTemplateScope({
        spec, device: now, view: tileView(spec, now, ctx.t), slots, now: new Date(), t: ctx.t, snapshot, net: snapshot && houseNet(snapshot, ctx.t.locale),
        getDevice: (id) => samples.find((one) => one.id === id) ?? (id === now.id ? now : ctx.store.getDevice(id)),
      }),
    };
  }

  // ----- the tiles of this page -----

  private toTry(): TemplateTry | null {
    const { id, text, changed } = this.editor!.draft();
    const { entry, bound } = this;
    if (entry && works(entry) && (entry.text === text || (!changed && entry.text === this.kept))) return null;
    return { id, text, ...(bound ? { pasted: true as const } : {}) };
  }

  private send(draft: TemplateTry | null): void {
    const now = JSON.stringify(draft);
    if (now === this.tried) return;
    this.tried = now;
    this.dispatchEvent(new CustomEvent('template-draft', { detail: { draft }, bubbles: true, composed: true }));
  }

  // ----- the views -----

  private get view(): View | null {
    return this.renderRoot.querySelector<View>('mh-template-blocks, mh-template-text, mh-template-css');
  }

  /** What was typed a moment ago is in the template too. */
  private flush(): void {
    const { view } = this;
    if (view && 'flush' in view) view.flush();
  }

  private async show(tab: Tab): Promise<void> {
    this.tab = tab;
    if (!this.ready.has(tab)) {
      // one that did not come is asked for again with another tap
      try { await TABS.find(({ id }) => id === tab)!.load(); } catch {
        if (this.tab === tab) this.told = { tone: 'error', text: this.ctx.t('template.loadFailed') };
        return;
      }
      this.ready = new Set(this.ready).add(tab);
    }
    await this.updateComplete;
  }

  /** Another view, with the text as it is kept. */
  private go(tab: Tab): Promise<void> {
    if (tab !== this.tab) {
      this.flush();
      this.editor!.tidy();
      this.told = null;
    }
    return this.show(tab);
  }

  private readonly onTabKey = (event: KeyboardEvent): void => {
    const at = TABS.findIndex(({ id }) => id === this.tab);
    const to = { ArrowRight: (at + 1) % TABS.length, ArrowLeft: (at + TABS.length - 1) % TABS.length, Home: 0, End: TABS.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const { id } = TABS[to]!;
    void this.go(id);
    void this.focusOn(`#tab-${id}`);
  };

  /** The text as it is, for the place is one in that. */
  private async showText(at: Place): Promise<void> {
    this.flush();
    await this.show('text');
    const { view } = this;
    if (view && 'showAt' in view) await view.showAt(at);
  }

  private async focusOn(selector: string): Promise<void> {
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>(selector)?.focus();
  }

  private step(way: 'undo' | 'redo'): void {
    this.flush();
    this.editor?.[way]();
  }

  private readonly onKey = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.altKey || !(event.ctrlKey || event.metaKey)) return;
    const typed = event.key.toLowerCase();
    const way = typed === 'y' || (typed === 'z' && event.shiftKey) ? 'redo' : typed === 'z' ? 'undo' : null;
    if (!way) return;
    event.preventDefault();
    this.step(way);
  };

  // ----- its name -----

  private nameIt(): void {
    this.flush();
    this.naming = this.name;
    this.wrong = null;
    void this.focusOn('.naming mh-text-field');
  }

  private named(name: string | null): void {
    const typed = name?.trim();
    if (typed !== undefined) {
      const { id } = this.editor!.draft();
      this.wrong = typed === '' ? 'nameEmpty' : this.library.list().items.some((entry) => entry.id !== id && isSameName(summaryOf(entry.text).name, typed)) ? 'nameTaken' : null;
      if (this.wrong) { void this.focusOn('.naming mh-text-field'); return; }
      this.editor!.rename(typed);
    }
    this.naming = null;
    this.wrong = null;
    void this.focusOn('.pencil');
  }

  // ----- closing -----

  /** Whether this may go away. With something that nobody kept it asks first; what was changed is gone after a yes. */
  leave(): Promise<boolean> {
    if (!this.editor) return Promise.resolve(true);
    if (this.asking) return this.asking.given;
    this.flush();
    if (!this.copied && !this.editor.draft().changed) return Promise.resolve(true);
    let settle = (_yes: boolean): void => {};
    const given = new Promise<boolean>((resolve) => { settle = resolve; });
    this.asking = { given, answer: (yes) => { this.asking = null; settle(yes); } };
    return given;
  }

  private async close(): Promise<void> {
    if (await this.leave()) this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
  }

  // ----- keeping it -----

  private async save(): Promise<void> {
    const { editor, library, ctx: { t }, pasted } = this;
    if (!editor || this.busy) return;
    this.flush();
    editor.tidy();
    const draft = editor.draft();
    const { id, text } = draft;
    const { theirs, taken, freed } = this;
    this.told = null;
    this.busy = true;
    this.sent = text;
    const done = await library.change([{ save: { id, text, ...(pasted || theirs ? { pasted: true as const } : {}) } }]);
    // what this device allows the other one it allows its copy, and nobody else does
    if (done.ok && theirs && freed) this.dispatchEvent(new CustomEvent<TemplateCssDetail>('template-css', { detail: { id, css: taken!.css, on: true }, bubbles: true, composed: true }));
    const yes = done.ok && theirs && await this.allow(id, text, library);
    // it was closed meanwhile, or is about another one
    if (this.editor !== editor) return;
    this.busy = false;
    if (!done.ok) {
      this.told = { tone: 'error', text: sayRefusal(done.error, t) };
      return;
    }
    if (yes) this.taken = null;
    this.keptNow(text);
    this.told = this.sayKept(draft, (pasted || theirs) && !yes);
  }

  /** Gives a copy the yes that somebody at home gave to what it is a copy of. */
  private async allow(id: string, text: string, library: TemplateLibrary): Promise<boolean> {
    const entry = library.list().items.find((one) => one.id === id);
    if (library.where() === 'away' || entry?.text !== text) return false;
    return works(entry) || (await library.change([{ consent: { id, rev: entry.rev } }])).ok;
  }

  /** This text of it is in the library. */
  private keptNow(text: string): void {
    this.kept = this.entry?.text ?? text;
    this.copied = false;
    this.editor!.saved(text);
  }

  private sayKept(draft: TemplateDraft, waits: boolean): Told {
    const { ctx: { t } } = this;
    const away = this.library.where() === 'away';
    const more = [away || !waits ? null : t('template.waits'), sayPlain(draft, t)].filter((one) => one !== null);
    return { tone: more.length > 0 ? 'neutral' : 'ok', text: [t(away ? 'template.savedAway' : 'template.saved', { name: this.name || t('templates.newName') }), ...more].join(' ') };
  }

  /** Goes on with a copy of what is there now; what it is a copy of stays as it was kept. */
  private copy(): void {
    const { ctx: { t }, pasted, name: own, entry } = this;
    this.flush();
    const { text } = this.editor!.draft();
    let taken = this.theirs ? this.taken : null;
    if (entry?.from === 'other' && works(entry)) {
      const { css } = summaryOf(entry.text);
      // CSS that was written here is of who did that, as it would be in the other one
      if (this.has(css)) taken = { id: entry.id, css };
    }
    const name = freeTemplateName(t('templates.copyName', { name: own || t('templates.newName') }), this.library.list().items.map((one) => summaryOf(one.text).name));
    const id = newTemplateId();
    const editor = createTemplateEditor({ id, text });
    // one that cannot be read keeps the name it has
    if (editor.readable()) editor.rename(name);
    // its name is no step: undone, it would be that of the other one
    this.editor = createTemplateEditor({ id, text: editor.draft().text });
    [this.fromOther, this.taken, this.kept, this.sent, this.copied, this.naming, this.wrong] = [pasted, taken, null, null, true, null, null];
    // the other one can still be on its way
    this.busy = false;
    this.follow();
    this.told = { tone: 'ok', text: t('template.copied', { name: editor.readable() ? name : own }) };
    this.requestUpdate();
  }

  /** What became of it in the library while it was open here; null: nothing. */
  private get elsewhere(): 'template.elsewhere' | 'template.gone' | null {
    if (this.busy || this.library.why() !== null) return null;
    const text = this.entry?.text ?? null;
    return text === this.kept ? null : text === null ? 'template.gone' : 'template.elsewhere';
  }

  // ----- drawing -----

  private renderTabs(): TemplateResult {
    const { t } = this.ctx;
    return html`<div role="tablist" aria-label=${t('template.tabs')} @keydown=${this.onTabKey}>${TABS.map(({ id, icon, label }) => html`<button type="button" role="tab" id="tab-${id}" aria-controls="view"
      aria-selected=${id === this.tab ? 'true' : 'false'} tabindex=${id === this.tab ? '0' : '-1'} @click=${() => { void this.go(id); }}><mh-icon name=${icon}></mh-icon>${t(label)}</button>`)}</div>`;
  }

  private renderView(draft: TemplateDraft): TemplateResult | typeof nothing {
    const { ctx, editor, tab, shownOn: { device, scope } } = this;
    if (!this.ready.has(tab)) return nothing;
    if (tab === 'blocks') return html`<mh-template-blocks .editor=${editor} .ctx=${ctx} .scope=${scope} .device=${device}></mh-template-blocks>`;
    if (tab === 'text') return html`<mh-template-text .editor=${editor} .ctx=${ctx} .scope=${scope} .device=${device} .tiles=${this.on ?? 0}></mh-template-text>`;
    const looks = this.look && { light: valuesOf(this.look, 'light'), dark: valuesOf(this.look, 'dark') };
    return html`<mh-template-css .editor=${editor} .ctx=${ctx} .list=${this.listFor(draft)} .looks=${looks}></mh-template-css>`;
  }

  /** In the head there is no room for it on a phone: there it stands right under that, beside what else is said of it. */
  private renderPencil(isPhone: boolean): TemplateResult {
    const { ctx: { t }, editor } = this;
    const [off, start] = [!editor!.readable(), () => this.nameIt()];
    return isPhone ? html`<mh-button class="pencil" variant="text" small ?disabled=${off} @click=${start}><mh-icon name="edit"></mh-icon>${t('templates.rename')}</mh-button>`
      : html`<mh-button class="pencil" slot="action" variant="icon" label=${t('templates.rename')} ?disabled=${off} @click=${start}><mh-icon name="edit"></mh-icon></mh-button>`;
  }

  private renderNaming(): TemplateResult | typeof nothing {
    const { ctx: { t }, naming, wrong } = this;
    if (naming === null) return nothing;
    return html`<div class="naming" role="group" aria-label=${t('templates.rename')} @keydown=${(event: KeyboardEvent) => { event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); this.named(null); } }}>
      <mh-text-field label=${t('templates.nameField')} .value=${naming} .maxlength=${TEMPLATE_LIMITS.name} words state=${wrong ? 'error' : 'idle'} help=${wrong ? t(`templates.${wrong}`) : ''}
        @input=${(event: CustomEvent<{ value: string }>) => { event.stopPropagation(); this.naming = event.detail.value; this.wrong = null; }} @submit=${(event: Event) => { event.stopPropagation(); this.named(this.naming); }}></mh-text-field>
      <div><mh-button variant="text" @click=${() => this.named(null)}>${t('section.dialog.cancel')}</mh-button><mh-button variant="tonal" @click=${() => this.named(this.naming)}>${t('templates.rename')}</mh-button></div>
    </div>`;
  }

  private renderBody(draft: TemplateDraft, of: string): TemplateResult {
    const { ctx, ctx: { t }, on, told, elsewhere, filled: { slots, samples }, isPhone } = this;
    return html`<div class="all">
      ${isPhone && this.naming === null ? html`<div class="title"><p class="small">${of}</p>${this.renderPencil(true)}</div>` : nothing}
      ${this.renderNaming()}
      ${this.renderTabs()}
      <mh-template-preview .ctx=${ctx} .draft=${draft} .example=${this.example} .slots=${slots} .samples=${samples} .scope=${this.shownOn.scope} .tiles=${on ?? 0} .list=${this.listFor(draft)} .house=${this.ofHouse} .look=${this.look}
        @example=${(event: CustomEvent<{ example: TemplateExample }>) => { event.stopPropagation(); this.example = event.detail.example; this.requestUpdate(); }}
        @slots=${(event: CustomEvent<{ slots: Slots }>) => { event.stopPropagation(); this.chosen = event.detail.slots; this.requestUpdate(); }}></mh-template-preview>
      ${on === null || on === 0 || !draft.read.template ? nothing : html`<p class="small live">${t('template.live')}</p>`}
      ${isPhone ? html`<p class="small phone">${t('template.phone')}</p>` : nothing}
      <div role="tabpanel" id="view" aria-labelledby="tab-${this.tab}" aria-busy=${this.ready.has(this.tab) ? 'false' : 'true'} @show-text=${(event: CustomEvent<{ at: Place }>) => { event.stopPropagation(); void this.showText(event.detail.at); }}>${this.renderView(draft)}</div>
      <div class="foot">
        ${elsewhere ? html`<mh-note class="elsewhere" icon="warning" role="status">${t(elsewhere)}</mh-note>` : nothing}
        <div class="told" aria-live="polite">${told ? html`<mh-note tone=${told.tone} icon=${told.tone === 'ok' ? 'check' : told.tone === 'neutral' ? 'warning' : 'error'} role=${told.tone === 'error' ? 'alert' : nothing}>${told.text}</mh-note>` : nothing}</div>
        <div class="ways"><mh-button variant="text" ?small=${isPhone} @click=${() => { void this.close(); }}>${t('template.discard')}</mh-button>
          <mh-button variant="tonal" ?small=${isPhone} @click=${() => this.copy()}>${t('template.copy')}</mh-button>
          <mh-button ?small=${isPhone} ?busy=${this.busy} @click=${() => { void this.save(); }}>${this.busy || isPhone ? nothing : html`<mh-icon name="check"></mh-icon>`}${t('template.save')}</mh-button></div>
      </div>
    </div>`;
  }

  override render() {
    const { ctx, on, editor } = this;
    if (!ctx || !this.library) return nothing;
    const { t } = ctx;
    const draft = editor?.draft();
    const about = !draft ? [] : [
      t(this.ofOther ? 'template.ofOther' : 'template.of'),
      ...(this.kinds.length === 0 ? [] : [this.kinds.includes('any') ? t('templates.forAny') : t('templates.for', { kinds: kindWords(this.kinds, t) })]),
      ...(on === null ? [] : [on === 0 ? t('templates.tiles.none') : on === 1 ? t('templates.tiles.one') : t('templates.tiles.many', { count: on })]),
    ];
    const of = about.length > 0 ? about.reduce((a, b) => t('tile.join', { a, b })) : '';
    return html`<mh-sheet .t=${t} ?open=${this.shown} wide ?long-heading=${this.isPhone} heading=${this.name || t('templates.newName')} subheading=${this.isPhone ? '' : of}
        @keydown=${this.onKey} @close=${(event: Event) => { event.stopPropagation(); void this.close(); }}>
      ${draft ? html`${this.isPhone ? nothing : this.renderPencil(false)}
        <mh-button slot="action" variant="icon" label=${t('values.undo')} ?disabled=${!draft.canUndo} @click=${() => this.step('undo')}><mh-icon name="undo"></mh-icon></mh-button>
        <mh-button slot="action" variant="icon" label=${t('values.redo')} ?disabled=${!draft.canRedo} @click=${() => this.step('redo')}><mh-icon name="redo"></mh-icon></mh-button>
        ${this.renderBody(draft, of)}` : nothing}
    </mh-sheet>
    <mh-dialog ?open=${this.asking !== null} heading=${t('template.discard')} @cancel=${(event: Event) => { event.stopPropagation(); this.asking?.answer(false); }}>
      <p>${t('template.discardAsk', { name: this.name || t('templates.newName') })}</p>
      <mh-button slot="actions" variant="text" data-autofocus @click=${() => this.asking?.answer(false)}>${t('section.dialog.cancel')}</mh-button>
      <mh-button slot="actions" variant="danger" @click=${() => this.asking?.answer(true)}>${t('template.discard')}</mh-button>
    </mh-dialog>`;
  }
}

if (!customElements.get('mh-template-editor')) customElements.define('mh-template-editor', MhTemplateEditor);

declare global {
  interface HTMLElementTagNameMap { 'mh-template-editor': MhTemplateEditor }
}
