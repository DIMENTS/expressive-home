import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { live } from 'lit/directives/live.js';
import { repeat } from 'lit/directives/repeat.js';
import { WIDGET_FORM_READY } from '../../app/links';
import { t as dutch, type Translate } from '../../i18n';
import { timeText } from '../../i18n/format';
import { entryOf } from '../../theme/values/catalogue';
import { fromWidgetCode, WIDGET_FILE_LIMIT, widgetText, type ParsedWidget, type WidgetFile } from '../../widgets/widget-file';
import { MAX_DRAFTS } from '../../widgets/workbench/drafts';
import { wrongWord, type Problem, type ProblemTone } from '../../widgets/workbench/problems';
import type { CodeKind } from '../../widgets/workbench/read-code';
import { claimWork, fileOf, parsedWork, readFile, setCode, setFile, setPermission, type RawWidget, type Work, type WorkTab } from '../../widgets/workbench/work';
import { COLUMNS_MIN_PX } from '../breakpoints';
import type { IconName } from '../icons/icons';
import { aboveKeyboard } from '../parts/above-keyboard';
import type { CodeMark, MhCodeArea } from '../parts/code-area';
import { deepActiveElement, trapFocus } from '../parts/focus-trap';
import { keptLetters, sharedStyles } from '../parts/shared-styles';
import { phoneMedia } from '../phone';
import { forgetsSoon } from '../tiles/list-face';
import { dayOf } from './stores-section';
import { textsIn, type MhWidgetForm } from './widget-form';
import '../parts/button';
import '../parts/choice-group';
import '../parts/code-area';
import '../parts/icon';
import '../parts/note';
import '../parts/text-field';

type CodePart = Exclude<WorkTab, 'settings'>;
type Refused = Extract<ParsedWidget, { ok: false }>['reason'];

/** A widget to begin with. */
export interface WorkbenchStarter { id: 'empty' | 'one-device' | 'room' | 'list' | 'full'; widget: WidgetFile }
/** What was made before on this device, and when it was kept last. */
export interface WorkbenchDraft { key: string; raw: RawWidget; changed: number }
/** What becomes of a picture that is pasted: a text for the code, or why there is none. */
export type PastedPicture = { ok: true; address: string } | { ok: false; why: 'none' | 'not-a-picture' | 'too-big' };
/** What `work` carries: the piece of work as it is now, and the text of the whole file as it stands in its tab, that the lines of its problems count in. */
export interface WorkDetail { work: Work; file: string }

/** What the workbench says itself. What is in it can use the same words for something else, and those stay in it. */
const SAYS = ['work', 'begin', 'open-draft', 'remove-draft', 'open-file', 'install', 'save-file', 'submit', 'close'] as const;
const TABS: readonly WorkTab[] = ['html', 'css', 'js', 'settings', 'file'];
const KINDS: Record<CodePart, CodeKind> = { html: 'html', css: 'css', js: 'js', file: 'json' };
const isCode = (tab: WorkTab): tab is CodePart => tab !== 'settings';

/** What is typed is told together, once in this time. */
const TELL_MS = 150;
/** The list of problems stays as it is until nobody typed for so long. */
const REST_MS = 500;
/** A thousand characters are a kB, as the limit of a file counts. */
const KILO = 1000;

const TONES: Record<ProblemTone, IconName> = { error: 'error', warning: 'warning', tip: 'lightbulb' };
const STARTER_ICONS: Record<WorkbenchStarter['id'], IconName> = { empty: 'add', 'one-device': 'lightbulb', room: 'chair', list: 'checklist', full: 'fullscreen' };
const REFUSED = { 'not-a-widget': 'ownWidgets.notWidget', 'too-new': 'ownWidgets.tooNew', 'too-big': 'ownWidgets.tooBig', 'bad-field': 'ownWidgets.badField', damaged: 'ownWidgets.damaged' } as const satisfies Record<Refused, string>;

const kiloOf = (length: number): number => Math.max(1, Math.ceil(length / KILO));
/** The values of the theme that a widget gets, by their names. */
const themeNames = (): string[] => Array.from(document.documentElement.style).filter((name) => name.startsWith('--') && entryOf(name.slice(2))?.kind.kind !== 'asset');

/** A problem as it stands in the list. `line`: where that line is by now; not `sure` when the line itself was changed. */
interface Placed { problem: Problem; line: number | null; sure: boolean }

/** Where the lines of a text are in what it became. */
function linesMoved(before: string, after: string): (one: Placed) => Placed {
  const [was, now] = [before.split('\n'), after.split('\n')];
  const most = Math.min(was.length, now.length);
  let start = 0;
  while (start < most && was[start] === now[start]) start += 1;
  let end = 0;
  while (end < most - start && was.at(-1 - end) === now.at(-1 - end)) end += 1;
  return (one) => {
    if (one.line === null || one.line <= start) return one;
    if (one.line > was.length - end) return { ...one, line: one.line + now.length - was.length };
    return { ...one, line: Math.max(1, Math.min(one.line, now.length - end)), sure: false };
  };
}

/**
 * Where a widget is made: its code, a form for its file, and what is wrong with it. What tries it out comes beside that, in
 * the slot `proof`. It fills the window. It only shows: keeping, installing and giving away is for whoever holds it, that
 * hears `work` { work, file }, `begin` { starter }, `open-draft` { key }, `remove-draft` { key }, `open-file` { text },
 * `install`, `save-file`, `submit` and `close`. From the trial it hears `go` { part, line }.
 */
export class MhWorkbench extends LitElement {
  static override properties = {
    work: { attribute: false }, drafts: { attribute: false }, starters: { attribute: false }, problems: { attribute: false }, readonly: { type: Boolean },
    atHome: { type: Boolean }, keyOnly: { type: Boolean }, can: { attribute: false }, kept: { attribute: false }, lasting: { attribute: false }, paste: { attribute: false }, t: { attribute: false },
    tab: { state: true }, typed: { state: true }, isStarting: { state: true }, shown: { state: true }, thrown: { state: true }, gone: { state: true }, refused: { state: true },
    pasted: { state: true }, isBlocked: { state: true }, picture: { state: true }, side: { state: true }, isNarrow: { state: true }, isPhone: { state: true },
  };

  /** The widget that is made; without one there is what to begin with. */
  declare work: Work | null;
  declare drafts: readonly WorkbenchDraft[];
  declare starters: readonly WorkbenchStarter[];
  declare problems: readonly Problem[];
  /** Everything can be read, and nothing changes. */
  declare readonly: boolean;
  /** The page reaches the house itself, where a widget can be installed. Whoever holds the workbench says so. */
  declare atHome: boolean;
  /** There is no app on the hub: a widget is installed on this device. */
  declare keyOnly: boolean;
  /** What the app on the hub can do; null when that does not matter. */
  declare can: readonly string[] | null;
  /** The last change was kept on this device. */
  declare kept: boolean;
  /** This browser keeps something at all. */
  declare lasting: boolean;
  /** Makes a pasted picture ready for the code. It is asked during the paste, the only time its data can be read. */
  declare paste: (data: DataTransfer | null) => Promise<PastedPicture>;
  /** The texts, in the language of the app; Dutch until the app sets it. */
  declare t: Translate;

  private declare tab: WorkTab;
  /** What was typed and is not told yet. */
  private declare typed: { part: CodePart; text: string } | null;
  /** What to begin with is shown, while there is a widget already. */
  private declare isStarting: boolean;
  /** The problems in the list. */
  private declare shown: readonly Placed[];
  /** What was thrown away last, that can still be had back, and what is gone. */
  private declare thrown: string | null;
  private declare gone: ReadonlySet<string>;
  /** Why what was given is no widget, and what stands in the field for it. */
  private declare refused: Refused | null;
  private declare pasted: string;
  /** It was not installed, because its file is not right. */
  private declare isBlocked: boolean;
  /** How it goes with a pasted picture. */
  private declare picture: { is: 'waits' } | { is: 'there'; kilo: number } | { is: 'refused' } | null;
  /** What is shown where there is no room for both. */
  private declare side: 'code' | 'proof';
  private declare isNarrow: boolean;
  private declare isPhone: boolean;

  /** The problems the list was made from. */
  private listed: readonly Problem[] = [];
  /** The widget it was drawn for last. */
  private key: string | null = null;
  /** The text of the whole file as it was typed, for as long as the file says the same. */
  private file: { text: string; raw: RawWidget; broken: string | null } | null = null;
  /** And as it is written from the widget. */
  private neat: { work: Work; text: string } | null = null;
  private marks: { of: readonly Placed[]; by: Record<CodePart, CodeMark[]> } = { of: [], by: { html: [], css: [], js: [], file: [] } };
  private tokens: string[] = [];
  private telling: ReturnType<typeof setTimeout> | null = null;
  private resting: ReturnType<typeof setTimeout> | null = null;
  /** The last picture that was asked for. */
  private asked = 0;
  private leave: AbortController | null = null;
  private release: (() => void) | null = null;
  private stopKeeping: (() => void) | null = null;

  constructor() {
    super();
    this.work = null;
    this.drafts = [];
    this.starters = [];
    this.problems = [];
    this.readonly = false;
    this.atHome = false;
    this.keyOnly = false;
    this.can = null;
    this.kept = true;
    this.lasting = true;
    this.paste = () => Promise.resolve({ ok: false, why: 'none' });
    this.t = dutch;
    this.tab = 'html';
    this.typed = null;
    this.isStarting = false;
    this.shown = [];
    this.thrown = null;
    this.gone = new Set();
    this.refused = null;
    this.pasted = '';
    this.isBlocked = false;
    this.picture = null;
    this.side = 'code';
    this.isNarrow = false;
    this.isPhone = false;
    // before anybody else hears it
    for (const name of SAYS) this.addEventListener(name, (event) => { if (event.composedPath()[0] !== this) event.stopImmediatePropagation(); });
    // a piece that somebody pointed at in the trial
    this.addEventListener('go', (event) => {
      event.stopPropagation();
      const { part, line } = (event as CustomEvent<{ part: WorkTab; line: number }>).detail;
      if (this.work && !this.isStarting) void this.goTo(part, line);
    });
    this.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      this.close();
    });
  }

  static override styles = [sharedStyles, css`
    :host { display: contents; }
    .window {
      position: fixed; inset: 0 0 var(--_keyboard, 0px); z-index: var(--layer-sheet); display: flex; flex-direction: column; gap: var(--space-12); overflow: auto; overscroll-behavior: contain; outline: none;
      padding: max(var(--space-16), env(safe-area-inset-top)) max(var(--space-24), env(safe-area-inset-right)) max(var(--space-12), env(safe-area-inset-bottom)) max(var(--space-24), env(safe-area-inset-left));
      background: var(--page-bg); color: var(--page-fg); ${keptLetters}
    }
    header { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-8) var(--space-12); min-height: var(--button-height); }
    .title { flex: 1 1 calc(var(--field-list-width) / 2); display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--space-2) var(--space-12); min-width: 0; }
    .title mh-icon { align-self: center; color: var(--c-primary); --icon-size: var(--icon-l); }
    h2 { margin: 0; font-size: var(--type-title-size); line-height: var(--type-title-line); font-weight: var(--weight-strong); }
    .about { min-width: 0; font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); color: var(--c-on-surface-variant); overflow-wrap: anywhere; }
    .actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-8); }
    /* also on a line of its own what closes the window is in its corner */
    header .actions { margin-inline-start: auto; }
    .notes { flex: none; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-8); }
    h3 { margin: 0; font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong); color: var(--c-on-surface-variant); }
    .foot { flex: none; display: flex; flex-wrap: wrap; gap: var(--space-2) var(--space-16); margin: 0; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }

    /* as high as the window; with little room, as under a keyboard, the window scrolls */
    .main { flex: 1 1 0; display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); gap: var(--space-16); min-height: calc(var(--code-line-height) * 22); }
    .main.two { grid-template-columns: var(--workbench-split); }
    .main:not(.two) > .side { grid-area: 1 / 1; }
    /* what is not shown keeps its place, its caret and what it was doing */
    [inert] { visibility: hidden; }
    .side { min-width: 0; min-height: 0; }
    .code { display: flex; flex-direction: column; gap: var(--space-8); padding: var(--space-8) var(--space-16) var(--space-16); border-radius: var(--section-radius); background: var(--section-bg); color: var(--section-fg); }
    .who { display: grid; gap: var(--space-4); margin-top: var(--space-8); padding: var(--space-12) var(--space-16); border-radius: var(--note-radius); background: var(--tile-warn-bg); color: var(--tile-warn-fg); }
    .who h3 { color: inherit; font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); }
    .who p { margin: 0; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); }

    .tabs { flex: none; display: flex; flex-wrap: wrap; gap: var(--space-4); }
    .tabs button {
      all: unset; box-sizing: border-box; cursor: pointer; position: relative; display: inline-flex; align-items: center; gap: var(--space-6); min-height: var(--target-min); padding: 0 var(--space-14);
      font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong); color: var(--c-on-surface-variant); border-radius: var(--shape-sm);
    }
    .tabs button:hover { background: color-mix(in srgb, currentColor var(--state-hover), transparent); }
    .tabs button:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: calc(var(--focus-width) * -1); }
    .tabs button[aria-selected="true"] { color: var(--c-primary); }
    .tabs button[aria-selected="true"]::after { content: ""; position: absolute; inset: auto var(--space-8) 0; height: var(--sheet-grab-height); border-radius: var(--shape-full); background: currentColor; }
    .count {
      display: grid; place-items: center; min-width: calc(var(--type-body-s-size) * 2); padding: 0 var(--space-6); border-radius: var(--shape-full); background: var(--c-warn-container); color: var(--c-on-warn-container);
      font-size: var(--type-body-s-size); line-height: var(--type-body-s-line);
    }
    .count.error { background: var(--c-error); color: var(--c-on-error); }

    .panels { flex: 1 1 0; display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); min-height: 0; }
    .panels > div { grid-area: 1 / 1; display: flex; flex-direction: column; gap: var(--space-8); min-width: 0; min-height: 0; }
    #panel-settings { overflow: auto; overscroll-behavior: contain; }
    mh-code-area { flex: 1 1 0; max-height: none; }
    .picture { flex: none; margin: 0 var(--space-4); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); color: var(--c-on-surface-variant); }
    .picture.refused { color: var(--c-error); }

    .problems { flex: 0 1 auto; display: flex; flex-direction: column; gap: var(--space-4); min-height: 0; max-height: 36%; }
    .problems h3 { flex: none; margin: 0 var(--space-4); }
    ul { list-style: none; margin: 0; padding: 0; }
    .problems ul { overflow: auto; overscroll-behavior: contain; }
    .problems li { display: flex; flex-wrap: wrap; align-items: center; gap: 0 var(--space-12); min-height: var(--target-min); padding: var(--space-4); --icon-size: var(--icon-m); }
    .problems li + li { border-top: var(--section-menu-divider) solid var(--c-outline-variant); }
    .problems li > mh-icon { flex: none; color: var(--c-warn); }
    .problems li.error > mh-icon { color: var(--c-error); }
    .what { flex: 1 1 calc(var(--field-list-width) / 2); min-width: 0; margin: var(--space-4) 0; font-size: var(--type-label-m-size); line-height: var(--type-body-l-line); overflow-wrap: anywhere; }
    .what b { font-weight: var(--weight-strong); }

    .start { flex: 1 1 auto; display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: var(--space-24); width: 100%; max-width: var(--dialog-wide-width); margin: 0 auto; }
    .start section { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-8); }
    .start h3 { font-size: var(--type-title-size); line-height: var(--type-title-line); color: inherit; }
    .start mh-button { justify-self: start; }
    .starters, .drafts { display: grid; gap: var(--space-8); }
    .card {
      all: unset; box-sizing: border-box; cursor: pointer; position: relative; flex: 1; display: flex; align-items: center; gap: var(--space-16); min-width: 0; min-height: var(--sheet-row-height);
      padding: var(--space-10) var(--space-16); border-radius: var(--sheet-row-radius); background: var(--section-bg); color: var(--section-fg); --icon-size: var(--icon-l);
    }
    .card:hover { background: color-mix(in srgb, currentColor var(--state-hover), var(--section-bg)); }
    .card:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
    .card mh-icon { flex: none; color: var(--c-primary); }
    .card span { min-width: 0; overflow-wrap: anywhere; font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong); }
    small { display: block; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); font-weight: var(--weight-regular); color: var(--c-on-surface-variant); }
    .drafts li { display: flex; align-items: center; gap: var(--space-8); min-height: var(--sheet-row-height); }
    .drafts p { flex: 1; min-width: 0; margin: 0 var(--space-16); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); overflow-wrap: anywhere; }
    .drafts mh-button { flex: none; }
  `];

  // ----- being there -----

  override connectedCallback(): void {
    super.connectedCallback();
    const leave = new AbortController();
    const { signal } = leave;
    this.leave = leave;
    const watch = (media: MediaQueryList | null, set: (matches: boolean) => void): void => {
      if (!media) return;
      set(media.matches);
      const heard = (): void => set(media.matches);
      media.addEventListener('change', heard);
      signal.addEventListener('abort', () => media.removeEventListener('change', heard));
    };
    watch(phoneMedia(), (matches) => { this.isPhone = matches; });
    watch(typeof matchMedia === 'function' ? matchMedia(`(width < ${COLUMNS_MIN_PX}px)`) : null, (matches) => { this.isNarrow = matches; });
    // what was typed a moment ago is told before the page can be gone
    window.addEventListener('pagehide', () => { this.tell(); this.letGo(); }, { signal });
    document.addEventListener('visibilitychange', () => this.tell(), { signal });
    this.tokens = themeNames();
    if (this.hasUpdated) this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.tell();
    this.letGo();
    if (this.resting !== null) clearTimeout(this.resting);
    this.resting = null;
    this.leave?.abort();
    this.leave = null;
    this.stopKeeping?.();
    this.stopKeeping = null;
    this.release?.();
    this.release = null;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    const { work } = this;
    const isOther = (work?.key ?? null) !== this.key;
    if (isOther) this.begin(work);
    if (isOther || (this.problems !== this.listed && this.resting === null)) {
      this.listed = this.problems;
      this.shown = this.problems.map((problem) => ({ problem, line: problem.line, sure: true }));
    }
    if (this.isBlocked && changed.has('work') && work && parsedWork(work).ok) this.isBlocked = false;
    if (this.shown !== this.marks.of) this.marks = { of: this.shown, by: { html: this.marksOf('html'), css: this.marksOf('css'), js: this.marksOf('js'), file: this.marksOf('file') } };
  }

  /** Another widget: nothing of the one before stays. */
  private begin(work: Work | null): void {
    this.key = work?.key ?? null;
    if (this.telling !== null) clearTimeout(this.telling);
    if (this.resting !== null) clearTimeout(this.resting);
    this.telling = this.resting = null;
    this.typed = null;
    this.file = null;
    this.asked += 1;
    this.picture = null;
    this.isBlocked = false;
    this.isStarting = false;
    this.refused = null;
    this.pasted = '';
    this.tab = 'html';
    this.side = 'code';
    if (this.hasUpdated) void this.takeFocus(work ? '#tab-html' : '#start');
  }

  /** The focus to what is new, when what had it went away. */
  private async takeFocus(selector: string): Promise<void> {
    await this.updateComplete;
    const active = deepActiveElement();
    if (!active?.isConnected || active === document.body || active === this) await this.focusOn(selector);
  }

  private async focusOn(selector: string): Promise<void> {
    await this.updateComplete;
    const element = this.shadowRoot?.querySelector<HTMLElement & { updateComplete?: Promise<unknown> }>(selector);
    await element?.updateComplete;
    element?.focus();
  }

  protected override updated(): void {
    if (!this.isConnected || this.release) return;
    const sheet = this.shadowRoot!.querySelector<HTMLElement>('.window')!;
    this.release = trapFocus(this.shadowRoot!, this);
    sheet.focus({ preventScroll: true });
    const field = (): HTMLElement | null => {
      const active = deepActiveElement();
      return active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement ? active : null;
    };
    this.stopKeeping = aboveKeyboard({ field, sheet });
  }

  private emit(type: (typeof SAYS)[number], detail: unknown = null): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  /** Whether nothing can be changed here. */
  private get isReading(): boolean {
    return this.readonly || this.isPhone;
  }

  // ----- what is typed -----

  /** The text of the whole file, as it stands in its tab. */
  private get fileText(): string {
    const { work, file } = this;
    if (!work) return '';
    if (file && file.raw === work.raw && file.broken === work.broken) return file.text;
    if (this.neat?.work !== work) this.neat = { work, text: fileOf(work) };
    return this.neat.text;
  }

  private textOf(part: CodePart): string {
    const { typed, work } = this;
    if (typed?.part === part) return typed.text;
    return part === 'file' ? this.fileText : work?.raw[part] ?? '';
  }

  private onType(part: CodePart, text: string): void {
    if (this.typed && this.typed.part !== part) this.tell();
    const before = this.textOf(part);
    if (text === before) return;
    if (this.shown.some(({ problem }) => problem.part === part)) {
      const moved = linesMoved(before, text);
      this.shown = this.shown.map((one) => (one.problem.part === part ? moved(one) : one));
    }
    this.typed = { part, text };
    if (this.picture?.is !== 'waits') this.picture = null;
    this.telling ??= setTimeout(() => this.tell(), TELL_MS);
    this.rest();
  }

  /** The list of problems waits until nobody types. */
  private rest(): void {
    if (this.resting !== null) clearTimeout(this.resting);
    this.resting = setTimeout(() => {
      this.resting = null;
      this.requestUpdate();
    }, REST_MS);
  }

  /** Tells what was typed, if that is not told yet. */
  private tell(): void {
    if (this.telling !== null) clearTimeout(this.telling);
    this.telling = null;
    const { typed, work } = this;
    if (!typed || !work) return;
    this.typed = null;
    if (typed.part !== 'file') {
      this.change(setCode(work, typed.part, typed.text));
      return;
    }
    const before = this.fileText;
    const next = setFile(work, typed.text);
    this.file = { text: typed.text, raw: next.raw, broken: next.broken };
    this.change(next, typed.text !== before);
  }

  /** `isNew`: also when it is the same widget as before, as when only the way its file is written changed. */
  private change(next: Work, isNew = next !== this.work): void {
    if (!isNew) return;
    this.work = next;
    this.emit('work', { work: next, file: this.fileText } satisfies WorkDetail);
  }

  // ----- the parts -----

  private marksOf(part: CodePart): CodeMark[] {
    const lines = this.shown.some(({ problem }) => problem.part === part) ? this.textOf(part).split('\n') : [];
    return this.shown.flatMap(({ problem, line, sure }) => {
      if (problem.part !== part || !sure) return [];
      const word = line === null ? null : wrongWord(problem, lines[line - 1] ?? '');
      return [{ line, tone: problem.tone, ...(word ? { word } : {}) }];
    });
  }

  private open(tab: WorkTab): void {
    if (tab === this.tab) return;
    this.tell();
    this.tab = tab;
    if (this.picture?.is !== 'waits') this.picture = null;
  }

  private onTabKey(event: KeyboardEvent): void {
    const at = TABS.indexOf(this.tab);
    const to = { ArrowRight: (at + 1) % TABS.length, ArrowLeft: (at + TABS.length - 1) % TABS.length, Home: 0, End: TABS.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    this.open(TABS[to]!);
    void this.focusOn(`#tab-${TABS[to]}`);
  }

  /** Goes to a line of a part; of the settings a line is the number of the setting. */
  private async goTo(part: WorkTab, line: number, column = 1): Promise<void> {
    this.side = 'code';
    this.open(part);
    await this.updateComplete;
    if (isCode(part)) await this.shadowRoot!.querySelector<MhCodeArea>(`#panel-${part} mh-code-area`)?.goTo(line, column);
    else await this.shadowRoot!.querySelector<MhWidgetForm>('mh-widget-form')?.goTo(line - 1);
  }

  /** A whole widget that is pasted or dropped as the file is another widget, of somebody else; the same one, or a piece of one, is a text. */
  private onWholeFile(event: Event, data: DataTransfer | null): void {
    const text = data?.getData('text/plain') ?? '';
    if (this.isReading || !this.work || text.trim() === '') return;
    this.tell();
    if (setFile(this.work, text) === this.work || !readFile(text)) return;
    event.preventDefault();
    this.letGo();
    this.emit('open-file', { text });
  }

  private async onPicture(event: CustomEvent<{ data: DataTransfer | null }>): Promise<void> {
    event.stopPropagation();
    const area = event.currentTarget as MhCodeArea;
    const asked = this.asked += 1;
    const { key } = this;
    const answer = this.paste(event.detail.data).catch((): PastedPicture => ({ ok: false, why: 'not-a-picture' }));
    this.picture = { is: 'waits' };
    const got = await answer;
    // another widget by now
    if (key !== this.key) return;
    // what was typed elsewhere can have closed the part it was pasted in: then it comes nowhere, and nothing says that it did
    this.tell();
    await this.updateComplete;
    const isThere = got.ok && area.insert(got.address);
    if (asked !== this.asked) return;
    this.picture = !got.ok ? got.why === 'none' ? null : { is: 'refused' } : isThere ? { is: 'there', kilo: kiloOf(got.address.length) } : null;
  }

  // ----- the ways out -----

  private close(): void {
    this.tell();
    this.letGo();
    this.emit('close');
  }

  private install(): void {
    this.tell();
    this.isBlocked = !this.work || !parsedWork(this.work).ok;
    if (!this.isBlocked) this.emit('install');
  }

  private claim(mine: boolean): void {
    this.tell();
    if (this.work) this.change(claimWork(this.work, mine));
    void this.focusOn(`#tab-${this.tab}`);
  }

  private another(isStarting: boolean): void {
    this.tell();
    this.letGo();
    this.isStarting = isStarting;
    this.refused = null;
    this.pasted = '';
    void this.focusOn(isStarting ? '#start' : '.another');
  }

  /** What was thrown away cannot be had back any more. */
  private letGo(): void {
    const { thrown } = this;
    if (thrown === null) return;
    this.thrown = null;
    this.gone = new Set([...this.gone, thrown]);
    this.emit('remove-draft', { key: thrown });
  }

  private throwAway(key: string): void {
    this.letGo();
    this.thrown = key;
    void this.focusOn('.drafts .back');
  }

  private bringBack(): void {
    const { thrown } = this;
    this.thrown = null;
    void this.focusOn(`.drafts [data-key="${CSS.escape(thrown ?? '')}"] mh-button`);
  }

  /** A code, or the text of a file: a widget opens, and what is none says why. */
  private read(text: string): void {
    this.refused = null;
    if (text.trim() === '') return;
    if (readFile(text)) {
      this.letGo();
      this.emit('open-file', { text });
      return;
    }
    const parsed = fromWidgetCode(text);
    this.refused = parsed.ok ? 'damaged' : parsed.reason;
  }

  private onFile(event: Event): void {
    event.stopPropagation();
    const input = event.target as HTMLInputElement;
    const chosen = input.files?.[0];
    input.value = '';
    if (!chosen) return;
    if (chosen.size > WIDGET_FILE_LIMIT * 2) { this.refused = 'too-big'; return; }
    const reader = new FileReader();
    reader.onload = () => this.read(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => { this.refused = 'damaged'; };
    reader.readAsText(chosen);
  }

  // ----- drawing: the head and what there is to say -----

  private nameOf(raw: RawWidget): string {
    return widgetText(textsIn(raw['name']), this.t.language).trim() || this.t('workbench.noName');
  }

  private renderAbout(work: Work): TemplateResult {
    const { t } = this;
    const version = work.raw['widgetVersion'];
    const about = this.isReading ? 'workbench.aboutRead' : this.kept && this.lasting ? 'workbench.about' : 'workbench.aboutUnsaved';
    return html`<span class="about">${t(about, { name: this.nameOf(work.raw), version: typeof version === 'string' && version.trim() !== '' ? version : '–' })}</span>`;
  }

  /** Why this widget cannot be installed from here; null when it can. */
  private installNot(work: Work): 'workbench.installHome' | 'ownWidgets.oldApp' | null {
    if (this.keyOnly) return null;
    if (!this.atHome) return 'workbench.installHome';
    return work.raw['version'] === 2 && this.can !== null && !this.can.includes('widgets-2') ? 'ownWidgets.oldApp' : null;
  }

  private renderHead(work: Work | null): TemplateResult {
    const { t } = this;
    const can = work !== null && !this.isReading;
    return html`<header>
      <div class="title"><mh-icon name="handyman"></mh-icon><h2 id="title">${t('workbench.title')}</h2> ${work ? this.renderAbout(work) : nothing}</div>
      <div class="actions">${can ? html`
        <mh-button class="another" variant="text" @click=${() => this.another(true)}>${t('workbench.another')}</mh-button>
        <mh-button variant="tonal" label=${t('workbench.saveFileSay')} @click=${() => { this.tell(); this.emit('save-file'); }}><mh-icon name="download"></mh-icon>${t('workbench.saveFile')}</mh-button>
        ${WIDGET_FORM_READY && work.from === 'house' && !work.ask ? html`<mh-button variant="tonal" label=${t('tile.join', { a: t('workbench.submit'), b: t('workbench.submitSay') })}
          @click=${() => { this.tell(); this.emit('submit'); }}><mh-icon name="share"></mh-icon>${t('workbench.submit')}</mh-button>` : nothing}
        <mh-button ?disabled=${this.installNot(work) !== null} @click=${() => this.install()}><mh-icon name=${this.keyOnly ? 'computer' : 'home'}></mh-icon>${t(this.keyOnly ? 'workbench.installHere' : 'workbench.install')}</mh-button>`
        : !work && this.isStarting ? html`<mh-button variant="tonal" @click=${() => this.another(false)}><mh-icon name="arrow_back"></mh-icon>${t('picker.back')}</mh-button>` : nothing}
        <mh-button variant="icon" label=${t('workbench.close')} @click=${() => this.close()}><mh-icon name="close"></mh-icon></mh-button>
      </div>
    </header>`;
  }

  private renderNotes(work: Work | null): unknown {
    const { t } = this;
    const not = work && !this.isReading ? this.installNot(work) : null;
    const notes = [
      ...(this.isPhone ? [html`<mh-note icon="computer">${t('ownWidgets.bigger')}</mh-note>`] : []),
      ...(!this.lasting && !this.isReading ? [html`<mh-note icon="warning" tone="error">${t('workbench.notKept')}</mh-note>`] : []),
      ...(work && !this.kept && this.lasting && !this.isReading ? [html`<mh-note icon="warning" tone="error">${t('workbench.noRoom', { n: MAX_DRAFTS })}</mh-note>`] : []),
      ...(work && this.isBlocked ? [html`<mh-note icon="error" tone="error" role="alert">${t('workbench.installFirst')}</mh-note>`] : []),
      ...(not ? [html`<mh-note icon=${not === 'workbench.installHome' ? 'home' : 'info'}>${t(not)}</mh-note>`] : []),
      ...(work && !this.isReading && work.from === 'other' && !work.ask ? [html`<mh-note icon="person">${t('workbench.fromOther')}</mh-note>`] : []),
    ];
    return notes.length === 0 ? nothing : html`<div class="notes">${notes}</div>`;
  }

  // ----- drawing: what to begin with -----

  private renderDraft(draft: WorkbenchDraft): TemplateResult {
    const { t } = this;
    const name = this.nameOf(draft.raw);
    if (draft.key === this.thrown) {
      return html`<li><p>${t('workbench.draftRemoved', { name })}</p><mh-button class="back" variant="tonal" @click=${() => this.bringBack()}><mh-icon name="undo"></mh-icon>${t('edit.undo')}</mh-button></li>`;
    }
    const when = `${dayOf(draft.changed, t)} ${timeText(new Date(draft.changed), t)}`;
    return html`<li data-key=${draft.key}><button type="button" class="card" @click=${() => { this.letGo(); this.emit('open-draft', { key: draft.key }); }}><mh-icon name="widgets"></mh-icon><span>${name}
        <small>${t('workbench.draftAt', { when })}</small></span></button>
      <mh-button variant="icon" label=${t('workbench.draftRemove', { name })} @click=${() => this.throwAway(draft.key)}><mh-icon name="delete"></mh-icon></mh-button></li>`;
  }

  private renderStart(): TemplateResult {
    const { t, thrown, refused } = this;
    const drafts = this.drafts.filter(({ key }) => !this.gone.has(key) && key !== this.key);
    const lost = drafts.find(({ key }) => key === thrown);
    return html`<div class="start">
      <section><h3 id="start" tabindex="-1">${t('workbench.start')}</h3>
        <div class="starters">${this.starters.map((starter) => html`<button type="button" class="card" @click=${() => { this.letGo(); this.emit('begin', { starter }); }}><mh-icon name=${STARTER_ICONS[starter.id]}></mh-icon>
          <span>${t(`workbench.starter.${starter.id}`)} <small>${t(`workbench.starter.${starter.id}About`)}</small></span></button>`)}</div></section>
      ${drafts.length === 0 ? nothing : html`<section><h3>${t('workbench.drafts')}</h3><ul class="drafts">${repeat(drafts, ({ key }) => key, (draft) => this.renderDraft(draft))}</ul></section>`}
      <span class="thrown unseen" role="status">${lost ? t('workbench.draftRemoved', { name: this.nameOf(lost.raw) }) : ''}</span>
      <section><h3>${t('workbench.openFile')}</h3>
        <mh-text-field label=${t('ownWidgets.paste')} multiline .value=${this.pasted} @input=${(event: CustomEvent<{ value: string }>) => { event.stopPropagation(); this.pasted = event.detail.value; this.read(this.pasted); }}></mh-text-field>
        <mh-button variant="tonal" @click=${() => this.shadowRoot?.querySelector<HTMLInputElement>('input[type="file"]')?.click()}><mh-icon name="upload"></mh-icon>${t('ownWidgets.file')}</mh-button>
        <input type="file" accept=".json,application/json" hidden tabindex="-1" aria-hidden="true" @change=${(event: Event) => this.onFile(event)}>
        ${refused === null ? nothing : html`<mh-note icon="error" tone="error" role="alert">${t(REFUSED[refused])}</mh-note>`}</section>
    </div>`;
  }

  // ----- drawing: the code -----

  private renderWho(): TemplateResult {
    const { t } = this;
    return html`<div class="who" role="group" aria-labelledby="who"><h3 id="who">${t('workbench.whoMade')}</h3><p>${t('workbench.whoMadeHelp')}</p>
      <div class="actions"><mh-button small @click=${() => this.claim(true)}>${t('workbench.whoMadeMe')}</mh-button>
        <mh-button small variant="tonal" @click=${() => this.claim(false)}>${t('workbench.whoMadeOther')}</mh-button></div></div>`;
  }

  private renderTab(tab: WorkTab): TemplateResult {
    const { t } = this;
    const name = t(`workbench.tab.${tab}`);
    const wrong = this.shown.filter(({ problem }) => problem.part === tab);
    const n = wrong.length;
    const label = n === 0 ? nothing : n === 1 ? t('workbench.tabProblems.one', { tab: name }) : t('workbench.tabProblems.other', { tab: name, n });
    const isOpen = tab === this.tab;
    return html` <button type="button" role="tab" id="tab-${tab}" aria-controls="panel-${tab}" aria-selected=${isOpen ? 'true' : 'false'} tabindex=${isOpen ? '0' : '-1'} aria-label=${label} @click=${() => this.open(tab)}>${name}${
      n === 0 ? nothing : html` <span class="count ${wrong.some(({ problem }) => problem.tone === 'error') ? 'error' : ''}">${n}</span>`}</button> `;
  }

  private renderCode(part: CodePart, work: Work): TemplateResult {
    const { t } = this;
    const isBroken = part !== 'file' && work.broken !== null;
    return html`${isBroken && part === this.tab ? html`<mh-note icon="info">${t('workbench.codeBroken')}</mh-note>` : nothing}
      <mh-code-area kind=${KINDS[part]} label=${t('workbench.code', { part: t(`workbench.tab.${part}`) })} .value=${live(this.textOf(part))} .tokens=${this.tokens} .marks=${this.marks.by[part]} ?readonly=${this.isReading || isBroken} .t=${t}
        @change=${(event: CustomEvent<{ value: string }>) => { event.stopPropagation(); this.onType(part, event.detail.value); }} @paste-image=${(event: CustomEvent<{ data: DataTransfer | null }>) => void this.onPicture(event)}></mh-code-area>`;
  }

  private renderPanel(tab: WorkTab, work: Work): TemplateResult {
    const { t } = this;
    return html`<div role="tabpanel" id="panel-${tab}" aria-labelledby="tab-${tab}" ?inert=${tab !== this.tab} @paste=${tab === 'file' ? (event: ClipboardEvent) => this.onWholeFile(event, event.clipboardData) : nothing}
      @drop=${tab === 'file' ? (event: DragEvent) => this.onWholeFile(event, event.dataTransfer) : nothing}>${isCode(tab) ? this.renderCode(tab, work)
      : html`<mh-widget-form .work=${live(work)} ?readonly=${this.isReading} .t=${t} @work=${(event: CustomEvent<{ work: Work }>) => { event.stopPropagation(); this.rest(); this.change(event.detail.work); }}></mh-widget-form>`}</div>`;
  }

  private renderPicture(): TemplateResult {
    const { t, picture } = this;
    const text = picture === null ? '' : picture.is === 'waits' ? t('workbench.pasting') : picture.is === 'there' ? t('workbench.pasted', { size: picture.kilo }) : t('workbench.pasteNot');
    return html`<p class="picture ${picture?.is ?? ''}" role="status">${text}</p>`;
  }

  // ----- drawing: what is wrong -----

  /** What a problem says. */
  private says(problem: Problem): string {
    const { t } = this;
    switch (problem.what) {
      case 'syntax': return t(problem.line === null ? 'workbench.problem.syntaxNoLine' : 'workbench.problem.syntax', { message: problem.message });
      case 'run': case 'json': return t(`workbench.problem.${problem.what}`, { message: problem.message });
      case 'unclosed': case 'extra': return t(`workbench.problem.${problem.what}`, { mark: problem.mark });
      case 'text': case 'comment': return t(`workbench.problem.${problem.what}`);
      case 'field': return t('workbench.problem.field', { field: problem.field });
      case 'too-big': return t('workbench.problem.tooBig', { size: kiloOf(problem.size) });
      case 'flag': return t(`workbench.flag.${problem.flag}`);
      case 'permission': return t('workbench.problem.permission', { call: problem.call, right: t(`workbench.form.right.${problem.permission}`) });
      case 'format': return t('workbench.problem.format', { call: problem.call });
      case 'unknown': return problem.near === null ? t('workbench.problem.unknown', { name: `Homey.${problem.name}` }) : t('workbench.problem.unknownNear', { name: `Homey.${problem.name}`, near: `Homey.${problem.near}` });
      case 'colour': {
        const names = { colour: problem.colour, token: `var(${problem.token})` };
        return problem.on === undefined ? t('workbench.problem.colour', names) : t('workbench.problem.colourOn', { ...names, on: `var(${problem.on})` });
      }
      case 'not-ready': return t('workbench.problem.notReady');
      case 'no-tile': return t('workbench.noTile');
      case 'tile-unused': return t('workbench.tileUnused');
    }
  }

  private renderProblem({ problem, line, sure }: Placed): TemplateResult {
    const { t, work } = this;
    const { tone, part } = problem;
    const name = t(`workbench.tab.${part}`);
    const place = problem.line === null ? name : t('workbench.at', { part: name, line: problem.line });
    const right = problem.what === 'permission' && work?.broken === null && !this.isReading ? problem.permission : null;
    return html`<li class=${tone}><mh-icon name=${TONES[tone]} filled></mh-icon><p class="what"><b>${t('tile.join', { a: t(`workbench.tone.${tone}`), b: place })}</b> ${this.says(problem)}</p>
      ${right === null ? nothing : html`<mh-button small variant="tonal" @click=${() => { this.tell(); this.change(setPermission(this.work!, right, true)); void this.focusOn('#problems'); }}>${t('workbench.problem.permissionAdd')}</mh-button>`}
      ${problem.line === null || line === null ? nothing : html`<mh-button small variant="tonal" label=${t('workbench.toLineSay', { part: name, line: problem.line })}
        @click=${() => void this.goTo(part, line, sure ? problem.column : undefined)}>${t('workbench.toLine')}</mh-button>`}</li>`;
  }

  private renderProblems(): TemplateResult {
    const { t, shown } = this;
    const text = shown.length === 0 ? t('workbench.problemsNone') : t('workbench.problems', { n: shown.length });
    // a screen reader hears how many there are, and not the whole list every time
    return html`<section class="problems"><h3 id="problems" tabindex="-1">${text}</h3><span class="counted unseen" role="status">${text}</span>
      ${shown.length === 0 ? nothing : html`<ul>${shown.map((one) => this.renderProblem(one))}</ul>`}</section>`;
  }

  // ----- drawing: the whole -----

  private renderWork(work: Work): TemplateResult {
    const { t, isNarrow, isReading, side } = this;
    const isOne = isNarrow || isReading;
    return html`${isNarrow && !isReading ? html`<mh-choice-group label=${t('workbench.view')} .options=${[{ id: 'code', label: t('workbench.viewCode') }, { id: 'proof', label: t('workbench.proof') }]} .value=${live(side)}
        @change=${(event: CustomEvent<{ value: 'code' | 'proof' }>) => { event.stopPropagation(); this.tell(); this.side = event.detail.value; }}></mh-choice-group>` : nothing}
      <div class="main ${isOne ? '' : 'two'}">
        <div class="side code" ?inert=${isNarrow && !isReading && side !== 'code'}>
          ${work.ask && !isReading ? this.renderWho() : nothing}
          <div class="tabs" role="tablist" aria-label=${t('workbench.parts')} @keydown=${(event: KeyboardEvent) => this.onTabKey(event)}>${TABS.map((tab) => this.renderTab(tab))}</div>
          ${keyed(work.key, html`<div class="panels">${TABS.map((tab) => this.renderPanel(tab, work))}</div>`)}
          ${this.renderPicture()}
          ${this.renderProblems()}
        </div>
        ${isReading ? nothing : html`<div class="side" ?inert=${isNarrow && side !== 'proof'}><slot name="proof"></slot></div>`}
      </div>`;
  }

  override render() {
    const { t } = this;
    const work = this.isStarting && !this.isReading ? null : this.work;
    const start = !work && !this.isReading;
    return html`<div class="window" role="dialog" aria-modal="true" aria-labelledby="title" tabindex="-1">
      ${this.renderHead(work)}
      ${this.renderNotes(work)}
      ${work ? this.renderWork(work) : start ? this.renderStart() : nothing}
      <p class="foot"><span>${t('workbench.secret')}</span>${!this.isReading && this.lasting && forgetsSoon() ? html` <span>${t('workbench.safari')}</span>` : nothing}</p>
    </div>`;
  }
}

if (!customElements.get('mh-workbench')) customElements.define('mh-workbench', MhWorkbench);

declare global {
  interface HTMLElementTagNameMap { 'mh-workbench': MhWorkbench }
}
