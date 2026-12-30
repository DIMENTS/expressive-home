import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { t as dutch, type MessageKey, type Translate } from '../../i18n';
import { readTemplate } from '../../templates/check';
import { createTemplateEditor } from '../../templates/edit';
import { newTemplateId } from '../../templates/ids';
import { freeTemplateName, isSameName, works } from '../../templates/library';
import { sayProblem } from '../../templates/problems';
import type { TemplateLibrary, TemplatesRefusal } from '../../templates/source';
import { STARTERS, starterText } from '../../templates/starters';
import { TEMPLATE_LIMITS, type ForKind, type TemplateEntry, type TemplateOp } from '../../templates/types';
import type { FilesContext } from '../app/context';
import type { IconName } from '../icons/icons';
import { summaryOf, templateName } from '../model/template-summary';
import '../parts/button';
import '../parts/float-menu';
import type { MhFloatMenu } from '../parts/float-menu';
import '../parts/icon';
import type { MenuItem } from '../parts/menu';
import '../parts/note';
import { sharedStyles } from '../parts/shared-styles';
import '../parts/text-field';
import { fileOf, NO_TILE } from './block-props';
import { pickListStyles } from './device-list';
import { pickFile } from './pick-file';
import './template-review';
import { kindWords } from './template-review';

/** What `template-edit` opens in the editor. `pasted`: the text is of somebody else, and keeping it has to say so; `deviceId`: the example to begin with. */
export interface OpenTemplate { id: string; text: string; pasted?: true; deviceId?: string }
/** What this device may do with the CSS of a template that somebody allowed. */
export interface TemplateCssDetail { id: string; css: string; on: boolean }

/** A template that is looked over: the text as it was then, which is the one that a yes is for. */
interface LookPage {
  kind: 'look'; opener: string; id: string; text: string; rev: number; pasted: boolean;
  /** It waits for a yes. */
  asks: boolean;
  /** Another text than the one that was here before. */
  changed: boolean;
  /** A yes was too late: the text is another one by now, which this page may still have to hear of. */
  late?: true;
}
/** What lies over the list; `opener`: where the focus goes back to. */
type Page = { kind: 'add'; opener: string } | { kind: 'paste'; opener: string } | LookPage;
/** What is asked in the list, of the text as it was then. */
type Asking = { id: string; text: string; what: 'rename' | 'remove' | 'revoke' };
interface Told { text: string; about?: string; no?: true; undo?: { id: string; text: string } }

const STARTER_ICONS: Readonly<Record<string, IconName>> = {
  'tpl-start-dimmer': 'donut_large', 'tpl-start-chart': 'show_chart', 'tpl-start-ring': 'radio_button_checked',
  'tpl-start-chips': 'sell', 'tpl-start-photo': 'image', 'tpl-start-plain': 'text_fields',
};
const EMPTY = '<template name="-" for="any">\n  <face size="small"/>\n</template>';
const mainOf = (id: string): string => `[data-id="${id}"] .row-main`;
const dotsOf = (id: string): string => `[data-id="${id}"] .dots`;

export const sayRefusal = (error: TemplatesRefusal, t: Translate): string => (error === 'full' ? t('templates.full', { max: TEMPLATE_LIMITS.templates }) : t(`templates.no.${error}`));
const counted = (key: 'templates' | 'templates.waiting' | 'templates.tiles' | 'templates.tiles.least' | 'templates.removeTiles' | 'templates.removeTiles.least', count: number, t: Translate): string =>
  t(`${key}.${count === 1 ? 'one' : 'many'}`, { count });

/** The text under another name; null when it cannot be read well enough for that. */
function named(text: string, name: string): string | null {
  const editor = createTemplateEditor({ id: '', text });
  if (!editor.readable()) return null;
  editor.rename(name);
  return editor.draft().text;
}

/** The row that leads to the templates: how many there are, or what asks for somebody. Null: there is no such row here. */
export function templatesRow(library: TemplateLibrary | undefined, useOnly: boolean, t: Translate): string | null {
  const why = library?.why();
  if (!library || useOnly || why === 'none') return null;
  if (why) return t(`templates.why.${why}`);
  const { items } = library.list();
  const waiting = items.filter((entry) => !works(entry)).length;
  return waiting > 0 ? counted('templates.waiting', waiting, t) : items.length > 0 ? counted('templates', items.length, t) : t('templates.none');
}

/**
 * The templates of the house: what each is for, on how many tiles it is and whose it is, and where one is added, copied,
 * renamed, thrown away, allowed or no longer allowed. A text of somebody else gets nowhere before what is in it was shown
 * and somebody said yes. It changes the library itself. Reports `template-edit` (`OpenTemplate`) for the editor, and
 * `template-css` (`TemplateCssDetail`) for what this device allows the CSS of one of somebody else. What leads to the
 * choice for each kind of tile has its place in the slot `kinds`, over the list.
 */
export class MhTemplates extends LitElement {
  static override properties = {
    t: { attribute: false },
    library: { attribute: false },
    uses: { attribute: false },
    files: { attribute: false },
    cssAllowed: { attribute: false },
    editor: { type: Boolean },
    safe: { type: Boolean },
    useOnly: { type: Boolean },
    pages: { state: true },
    asking: { state: true },
    typed: { state: true },
    wrong: { state: true },
    pasted: { state: true },
    told: { state: true },
  };

  declare t: Translate;
  declare library: TemplateLibrary | undefined;
  /** On how many tiles each of them is, of the tiles that are kept; null where nobody knows, and then nothing is said about it. */
  declare uses: ReadonlyMap<string, number> | null;
  declare files: FilesContext | undefined;
  /** Whether the CSS of one of somebody else may do everything on this device; absent where nobody can say. */
  declare cssAllowed: ((id: string, css: string) => boolean) | undefined;
  /** There is an editor that `template-edit` opens. Without it nothing here leads to one. */
  declare editor: boolean;
  /** The page is in the safe look. */
  declare safe: boolean;
  /** This device only uses, and then there is nothing here. */
  declare useOnly: boolean;
  /** What lies over the list, the last of them in sight. */
  private declare pages: readonly Page[];
  private declare asking: Asking | null;
  private declare typed: string;
  private declare wrong: 'nameTaken' | 'nameEmpty' | null;
  private declare pasted: string;
  private declare told: Told | null;
  /** The number that what was pasted is kept under, the same one however often that is tried. */
  private pastedId = newTemplateId();
  private busy = false;
  private menu: MhFloatMenu | null = null;
  private stop: (() => void) | null = null;

  constructor() {
    super();
    this.t = dutch;
    this.library = undefined;
    this.uses = null;
    this.files = undefined;
    this.cssAllowed = undefined;
    this.editor = false;
    this.safe = false;
    this.useOnly = false;
    this.pages = [];
    this.asking = null;
    this.typed = '';
    this.wrong = null;
    this.pasted = '';
    this.told = null;
    this.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !this.back()) return;
      // one step back, and the window around it stays
      event.preventDefault();
      event.stopPropagation();
    });
  }

  static override styles = [sharedStyles, pickListStyles, css`
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-16); min-width: 0; color: var(--c-on-surface); }
    p { margin: 0 var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    h3 { margin: 0 0 var(--space-8) var(--space-4); }
    ul { margin: 0; padding: 0; list-style: none; }
    .head { display: flex; align-items: center; gap: var(--space-4); }
    .head h3 { margin: 0; min-width: 0; overflow-wrap: anywhere; font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); color: var(--c-on-surface); }
    .head h3:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); border-radius: var(--shape-sm); }
    .item { display: grid; gap: var(--space-8); }
    .row-main[aria-disabled="true"] { cursor: default; background: none; }
    .row-main[aria-disabled="true"] > * { opacity: var(--state-disabled-content); }
    .text small.wrong { color: var(--c-error); }
    .dots { all: unset; box-sizing: border-box; flex: none; width: var(--target-min); height: var(--target-min); display: grid; place-items: center; cursor: pointer; border-radius: var(--shape-full); --icon-size: var(--icon-m); }
    .dots:hover { background: color-mix(in srgb, currentColor var(--state-hover), transparent); }
    .dots:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
    .question, .naming, .page, .top { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-12); }
    .question, .naming { padding: var(--space-8) var(--space-4) var(--space-12); }
    .actions { display: flex; flex-wrap: wrap; gap: var(--space-8); }
    .wrong li { padding: var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); overflow-wrap: anywhere; }
    .begin { justify-self: start; }
    /* over a long list, whatever is in sight of it */
    .told { position: sticky; bottom: var(--space-4); }
    .told:empty { display: none; }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    this.menu = document.createElement('mh-float-menu');
    document.body.append(this.menu);
    this.listen();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stop?.();
    this.menu?.remove();
    this.stop = this.menu = null;
  }

  private listen(): void {
    this.stop?.();
    this.stop = this.library?.subscribe(() => { this.follow(); }) ?? null;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('library') && this.hasUpdated && this.isConnected) this.listen();
  }

  protected override firstUpdated(): void {
    this.listen();
  }

  private get items(): readonly TemplateEntry[] { return this.library?.list().items ?? []; }
  private get away(): boolean { return this.library?.where() === 'away'; }
  private get full(): boolean { return this.items.length >= TEMPLATE_LIMITS.templates; }
  private get page(): Page | undefined { return this.pages.at(-1); }
  private find(id: string): TemplateEntry | undefined { return this.items.find((entry) => entry.id === id); }
  private nameOf(text: string): string { return templateName(text, this.t); }
  private taken(but?: string): string[] { return this.items.filter(({ id }) => id !== but).map(({ text }) => this.nameOf(text)); }

  /** A text under a name that nothing here has yet; one that cannot be read stays as it is. */
  private freed(text: string): string {
    const name = this.nameOf(text);
    const free = freeTemplateName(name, this.taken());
    return free === name ? text : named(text, free) ?? text;
  }

  /** The library is another one: what is asked here goes with what it is about. */
  private follow(): void {
    this.requestUpdate();
    const { asking, page } = this;
    if (asking) {
      const entry = this.find(asking.id);
      if (!entry) this.asking = null;
      else if (!this.busy && asking.what === 'rename' && this.barred(entry, asking.text)) {
        const inside = this.shadowRoot?.activeElement != null;
        this.asking = null;
        if (inside) void this.focusOn(mainOf(asking.id));
      }
    }
    if (this.busy || !page) return;
    if (this.find(this.pastedId)) {
      // the editor kept what was pasted
      this.close();
    } else if (page.kind === 'look' && !page.pasted) {
      const entry = this.find(page.id);
      if (!entry) this.close();
      else if (page.late && entry.rev !== page.rev) this.renew(entry);
      // what somebody reads before a yes stays as it is until there is an answer
      else if (works(entry) || !page.asks) this.look(entry, !works(entry) && entry.text !== page.text);
    }
  }

  /**
   * Whether nobody at home may go on with a template, for it began to wait for a yes since somebody saw `text` of it: what
   * would be made of it now has never been looked over. It says so then.
   */
  private barred(entry: TemplateEntry, text: string): boolean {
    if (this.away || works(entry)) return false;
    this.say(entry.text === text ? this.t('templates.revoked', { name: this.nameOf(text) }) : this.t('templates.review.changed'), { no: true });
    return true;
  }

  /** The list again, with the focus somewhere on it when it was in here. */
  private close(): void {
    const inside = this.shadowRoot?.activeElement != null;
    this.pages = [];
    this.forget();
    if (inside) void this.focusOn('.begin', '.row-main', '.dots');
  }

  private forget(): void {
    this.pasted = '';
    this.pastedId = newTemplateId();
  }

  private look(entry: TemplateEntry, changed: boolean): void {
    const { page } = this;
    if (page?.kind !== 'look') return;
    const { id, text, rev } = entry;
    this.pages = [...this.pages.slice(0, -1), { kind: 'look', opener: page.opener, id, text, rev, pasted: false, changed, asks: !works(entry) }];
  }

  /** Another text than the one that somebody said yes to: it is asked again, from the top. */
  private renew(entry: TemplateEntry): void {
    const inside = this.shadowRoot?.activeElement != null;
    this.told = null;
    this.look(entry, true);
    if (inside) void this.focusOn('.head h3');
  }

  /** The first of these that is there gets the focus. */
  private async focusOn(...places: string[]): Promise<void> {
    await this.updateComplete;
    for (const place of places) {
      const found = this.shadowRoot?.querySelector<HTMLElement>(place);
      if (!found || (found as { disabled?: boolean }).disabled) continue;
      await (found as Partial<LitElement>).updateComplete;
      found.focus();
      return;
    }
  }

  private open(page: Page): void {
    this.told = null;
    this.asking = null;
    this.pages = [...this.pages, page];
    void this.focusOn('.head h3');
  }

  /** One step back, for the window around it; false when there is none. */
  back(): boolean {
    const { asking, page } = this;
    if (asking) {
      this.asking = null;
      void this.focusOn(dotsOf(asking.id), '.begin');
      return true;
    }
    if (!page) return false;
    this.told = null;
    this.pages = this.pages.slice(0, -1);
    void this.focusOn(page.opener, '.head h3', '.begin', '.row-main');
    return true;
  }

  private emit(type: 'template-edit', detail: OpenTemplate): void;
  private emit(type: 'template-css', detail: TemplateCssDetail): void;
  private emit(type: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  private say(text: string, more: Omit<Told, 'text'> = {}): void {
    this.told = { text, ...more };
  }

  /** One thing at a time: a second tap before the first was answered does nothing. */
  private async run(task: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.told = null;
    try {
      await task();
    } finally {
      this.busy = false;
      this.follow();
    }
  }

  private async change(...ops: TemplateOp[]): Promise<TemplatesRefusal | null> {
    const done = await this.library!.change(ops);
    return done.ok ? null : done.error;
  }

  /**
   * Keeps a text. One of somebody else stays that, whatever is done with it here, and has its yes at once when somebody said
   * it to this very text, now or before: `yes`.
   */
  private async keep(id: string, text: string, other: boolean, yes = true): Promise<{ kept: boolean; error: TemplatesRefusal | null }> {
    const refused = await this.change({ save: { id, text, ...(other ? { pasted: true as const } : {}) } });
    if (refused) return { kept: false, error: refused };
    const entry = this.find(id);
    if (!other || !yes || this.away || !entry || entry.text !== text || works(entry)) return { kept: true, error: null };
    return { kept: true, error: await this.change({ consent: { id, rev: entry.rev } }) };
  }

  /** What there is to say after something was kept, and the list again with that on it. */
  private kept(id: string, text: string, error: TemplatesRefusal | null): void {
    if (error) this.say(sayRefusal(error, this.t), { no: true });
    else this.say(this.t(this.away ? 'template.savedAway' : 'template.saved', { name: this.nameOf(text) }));
    this.pages = [];
    this.asking = null;
    void this.focusOn(mainOf(id), '.begin');
  }

  private addStarter(id: string): Promise<void> {
    return this.run(async () => {
      const { t } = this;
      let photo: string | undefined;
      if (id === 'tpl-start-photo') {
        photo = await pickFile(this, 'photo') ?? undefined;
        const file = photo === undefined ? undefined : fileOf(this.files, photo, 'photo');
        if (file?.noTile) { this.say(t(NO_TILE.photo), { about: file.name, no: true }); return; }
      }
      const own = this.freed(starterText(id, t, photo)!);
      const { kept, error } = await this.keep(id, own, false);
      if (kept) this.kept(id, own, error);
      else this.say(sayRefusal(error!, t), { no: true });
    });
  }

  private startEmpty(): void {
    this.emit('template-edit', { id: newTemplateId(), text: named(EMPTY, freeTemplateName(this.t('templates.newName'), this.taken()))! });
  }

  /** What was pasted as it is shown and kept. */
  private lookPasted(): void {
    this.open({ kind: 'look', opener: '#look', id: this.pastedId, text: this.freed(this.pasted.trim()), rev: 0, pasted: true, asks: true, changed: false });
  }

  private view({ id, text, rev }: TemplateEntry, opener: string): void {
    this.open({ kind: 'look', opener, id, text, rev, pasted: false, asks: !works(this.find(id)!), changed: false });
  }

  private edit(entry: TemplateEntry): void {
    // one that waits for a yes does not get in by way of the editor
    this.emit('template-edit', { id: entry.id, text: entry.text, ...(works(entry) || this.away ? {} : { pasted: true as const }) });
  }

  private allowCss(id: string, text: string, on: boolean): void {
    const own = summaryOf(text).css;
    if (own.trim() !== '') this.emit('template-css', { id, css: own, on });
  }

  private yes(page: LookPage, mayCss: boolean): Promise<void> {
    const { id, text, rev, pasted } = page;
    return this.run(async () => {
      if (pasted) {
        const { kept, error } = await this.keep(id, text, true);
        if (!kept) { this.say(sayRefusal(error!, this.t), { no: true }); return; }
        if (!error) this.allowCss(id, text, mayCss);
        this.forget();
        this.kept(id, text, error);
        return;
      }
      const error = await this.change({ consent: { id, rev } });
      const now = this.find(id);
      if (!now) this.close();
      else if (error && now.rev !== rev) this.renew(now);
      else if (error === 'bad') {
        this.pages = [...this.pages.slice(0, -1), { ...page, late: true }];
        this.say(this.t('templates.review.changed'), { no: true });
      } else if (error) this.say(sayRefusal(error, this.t), { no: true });
      else {
        this.allowCss(id, text, mayCss);
        this.pages = [];
        void this.focusOn(mainOf(id));
      }
    });
  }

  private async openMenu(event: Event, entry: TemplateEntry): Promise<void> {
    const { menu, t, full } = this;
    if (!menu) return;
    const { id, text, from } = entry;
    const [waits, away] = [!works(entry), this.away];
    const readable = createTemplateEditor({ id, text }).readable();
    // one that waits is not copied or changed into one that does not
    const own = !waits || away;
    const copying = !readable ? t('templates.broken') : full ? sayRefusal('full', t) : null;
    const item = (what: string, label: MessageKey, icon: IconName, reason: string | null = null): MenuItem => ({ id: what, label: t(label), checked: null, icon, ...(reason === null ? {} : { disabled: true, reason }) });
    const items = [
      ...(this.editor && own ? [item('edit', 'templates.edit', 'edit')] : []),
      item('view', 'templates.view', 'visibility'),
      ...(own ? [item('copy', 'templates.copy', 'content_copy', copying), item('rename', 'templates.rename', 'text_fields', readable ? null : t('templates.broken'))] : []),
      ...(from === 'other' && !waits && !away ? [item('revoke', 'templates.revoke', 'block')] : []),
      item('remove', 'templates.remove', 'delete'),
    ];
    menu.t = t;
    const what = await menu.ask(event.currentTarget as HTMLElement, t('templates.menuOf', { name: this.nameOf(text) }), [{ kind: 'items', id: 'template', title: '', items }]);
    const now = this.find(id);
    if (what === null || !now) return;
    if (what === 'view') this.view(now, dotsOf(id));
    // the menu was there before it began to wait
    else if ((what === 'edit' || what === 'copy' || what === 'rename') && this.barred(now, text)) return;
    else if (what === 'edit') this.edit(now);
    else if (what === 'copy') await this.copy(now);
    else this.ask(what as Asking['what'], now);
  }

  private ask(what: Asking['what'], { id, text }: TemplateEntry): void {
    this.told = null;
    this.wrong = null;
    this.typed = this.nameOf(text);
    this.asking = { id, text, what };
    void this.focusOn(what === 'rename' ? '.naming mh-text-field' : '.question .no');
  }

  private copy(entry: TemplateEntry): Promise<void> {
    const { text, from } = entry;
    return this.run(async () => {
      const id = newTemplateId();
      const own = named(text, freeTemplateName(this.t('templates.copyName', { name: this.nameOf(text) }), this.taken()))!;
      const { kept, error } = await this.keep(id, own, from === 'other', works(entry));
      if (kept) this.kept(id, own, error);
      else this.say(sayRefusal(error!, this.t), { no: true });
    });
  }

  private rename(entry: TemplateEntry): Promise<void> {
    const { id, text, from } = entry;
    const name = this.typed.trim();
    if (name === this.nameOf(text)) { this.back(); return Promise.resolve(); }
    this.wrong = name === '' ? 'nameEmpty' : this.taken(id).some((one) => isSameName(one, name)) ? 'nameTaken' : null;
    if (this.wrong) { void this.focusOn('.naming mh-text-field'); return Promise.resolve(); }
    return this.run(async () => {
      const own = named(text, name)!;
      const { kept, error } = await this.keep(id, own, from === 'other', works(entry));
      if (kept) this.kept(id, own, error);
      else this.say(sayRefusal(error!, this.t), { no: true });
    });
  }

  private throwAway({ id, text }: TemplateEntry): Promise<void> {
    return this.run(async () => {
      const at = this.sorted().findIndex((entry) => entry.id === id);
      const error = await this.change({ remove: id });
      if (error) { this.say(sayRefusal(error, this.t), { no: true }); return; }
      this.asking = null;
      this.say(this.t('templates.removed', { name: this.nameOf(text) }), { undo: { id, text } });
      const left = this.sorted();
      const next = left[Math.min(at, left.length - 1)];
      void this.focusOn(...(next ? [mainOf(next.id)] : []), '.begin', '[data-starter]');
    });
  }

  private undo(undo: { id: string; text: string }): Promise<void> {
    return this.run(async () => {
      const error = await this.change({ restore: undo });
      // it can be tried again
      if (error) this.say(sayRefusal(error, this.t), { no: true, undo });
      else void this.focusOn(mainOf(undo.id), '.begin');
    });
  }

  private revoke({ id, text }: TemplateEntry): Promise<void> {
    return this.run(async () => {
      const error = await this.change({ revoke: id });
      if (error) { this.say(sayRefusal(error, this.t), { no: true }); return; }
      this.allowCss(id, text, false);
      this.asking = null;
      this.say(this.t('templates.revoked', { name: this.nameOf(text) }));
      void this.focusOn(mainOf(id));
    });
  }

  private resume(): Promise<void> {
    return this.run(async () => {
      const error = await this.change({ resume: true });
      if (error) this.say(sayRefusal(error, this.t), { no: true });
      else void this.focusOn('.row-main', '.begin');
    });
  }

  /** As the list has them: what waits first, and then by name. */
  private sorted(): TemplateEntry[] {
    const { compare } = new Intl.Collator(this.t.locale, { numeric: true, sensitivity: 'base' });
    const names = new Map(this.items.map((entry) => [entry, this.nameOf(entry.text)]));
    return [...this.items].sort((one, other) => Number(works(one)) - Number(works(other)) || compare(names.get(one)!, names.get(other)!));
  }

  override render() {
    const { t, library, page, told } = this;
    const why = library?.why() ?? null;
    if (!library || this.useOnly || why === 'none') return nothing;
    if (why !== null) return why === 'wait' ? html`<p role="status">${t('templates.why.wait')}</p>` : html`<mh-note icon="info">${t(`templates.why.${why}`)}</mh-note>`;
    return html`${page ? this.renderPage(page) : this.renderList(library)}
      <div class="told" aria-live="polite">${told ? html`<mh-note icon=${told.no ? 'error' : 'check'} tone=${told.no ? 'error' : 'ok'} role=${told.no ? 'alert' : nothing}>${told.about ? html`<b>${told.about}</b> ` : nothing}${told.text}
        ${told.undo ? html`<mh-button variant="text" @click=${() => this.undo(told.undo!)}><mh-icon name="undo"></mh-icon>${t('edit.undo')}</mh-button>` : nothing}</mh-note>` : nothing}</div>`;
  }

  private renderPage(page: Page): TemplateResult {
    const { t } = this;
    const title = page.kind === 'add' ? t('templates.add') : page.kind === 'paste' ? t('templates.add.text') : this.nameOf(page.text);
    return html`<div class="page">
      <div class="head"><mh-button variant="icon" label=${t('picker.back')} @click=${() => { this.back(); }}><mh-icon name="arrow_back"></mh-icon></mh-button><h3 tabindex="-1">${title}</h3></div>
      ${page.kind === 'add' ? this.renderChoices() : page.kind === 'paste' ? this.renderPaste() : this.renderLook(page)}</div>`;
  }

  private renderLook(page: LookPage) {
    const { t } = this;
    const { id, text, pasted, asks, changed } = page;
    const entry = pasted ? undefined : this.find(id);
    // what is pasted can be kept away from home, and waits there
    const stand = !asks ? 'look' : this.away && !pasted ? 'away' : 'ask';
    const allowed = !asks && entry?.from === 'other' ? this.cssAllowed?.(id, summaryOf(text).css) ?? null : null;
    return html`<mh-template-review .t=${t} .text=${text} stand=${stand} ?here=${this.library!.writtenHere(id, text)} ?changed=${changed} .allowed=${allowed} ?editor=${this.editor}
      @template-yes=${(event: CustomEvent<{ css: boolean }>) => this.yes(page, event.detail.css)}
      @template-css=${(event: CustomEvent<{ on: boolean }>) => { event.stopPropagation(); this.allowCss(id, text, event.detail.on); this.requestUpdate(); }}
      @template-open=${() => { if (entry) this.edit(entry); else this.emit('template-edit', { id, text, pasted: true }); }}></mh-template-review>`;
  }

  private renderChoices() {
    const { t } = this;
    const row = (icon: IconName, name: string, about: unknown) => html`<span class="icon"><mh-icon name=${icon}></mh-icon></span><span class="text">${name} ${about ? html`<small>${about}</small>` : nothing}</span>`;
    return html`<section><h3>${t('templates.add.starter')}</h3>
        <ul class="list" role="list">${STARTERS.map(({ id, name, kinds }) => {
          const there = this.find(id) !== undefined;
          return html`<li class="row"><button class="row-main" data-starter=${id} aria-disabled=${there ? 'true' : nothing} @click=${() => { if (!there) void this.addStarter(id); }}>
            ${row(STARTER_ICONS[id] ?? 'view_quilt', t(name), there ? t('templates.add.there') : this.forKinds(kinds))}</button></li>`;
        })}</ul></section>
      <ul class="list" role="list">
        ${this.editor ? html`<li class="row"><button class="row-main" @click=${() => { this.startEmpty(); }}>${row('add', t('templates.add.empty'), null)}</button></li>` : nothing}
        <li class="row"><button class="row-main" id="paste" @click=${() => { this.open({ kind: 'paste', opener: '#paste' }); }}>${row('content_copy', t('templates.add.text'), null)}</button></li></ul>`;
  }

  private renderPaste() {
    const { t, pasted } = this;
    const text = pasted.trim();
    // so large is not a template, and reading it would only take time
    const large = text.length > TEMPLATE_LIMITS.textBytes;
    const { template = null, problems = [] } = text === '' || large ? {} : readTemplate(text);
    const wrong = problems.filter(({ level }) => level === 'error');
    return html`<mh-text-field multiline label=${t('templates.paste')} .value=${pasted} state=${large || wrong.length > 0 ? 'error' : 'idle'}
        .help=${large ? t('templates.no.too-big') : wrong.length > 0 ? t('template.problems') : ''}
        @input=${(event: CustomEvent<{ value: string }>) => { event.stopPropagation(); this.pasted = event.detail.value; }}></mh-text-field>
      ${wrong.length > 0 ? html`<ul class="wrong" role="list">${wrong.map((problem) => html`<li>${t('template.line', { line: problem.line, text: sayProblem(problem, t) })}</li>`)}</ul>` : nothing}
      <div class="actions"><mh-button id="look" ?disabled=${!template} @click=${() => { this.lookPasted(); }}><mh-icon name="visibility"></mh-icon>${t('templates.view')}</mh-button>
        ${this.editor ? html`<mh-button variant="text" ?disabled=${text === '' || large} @click=${() => { this.emit('template-edit', { id: this.pastedId, text: this.freed(text), pasted: true }); }}><mh-icon name="edit"></mh-icon>${t('templates.pasteOpen')}</mh-button>` : nothing}</div>`;
  }

  private renderList(library: TemplateLibrary) {
    const { t, away, full } = this;
    const where = library.where();
    const { paused, themes } = library.list();
    const all = this.sorted();
    const chosen = new Set(Object.values(themes).flatMap(({ kinds }) => Object.values(kinds)));
    const [waiting, own] = [all.filter((entry) => !works(entry)), all.filter(works)];
    const list = (entries: readonly TemplateEntry[]) => html`<ul class="list" role="list">${repeat(entries, ({ id }) => id, (entry) => this.renderEntry(entry, chosen.has(entry.id)))}</ul>`;
    return html`<div class="top"><p>${t('templates.lead')}${where === 'browser' ? html` ${t('templates.inBrowser')}` : where === 'demo' ? html` ${t('templates.inDemo')}` : nothing}</p>
        ${this.safe ? html`<mh-note icon="shield">${t('templates.safe')}</mh-note>` : nothing}
        ${paused ? html`<mh-note icon="pause">${t('templates.paused')} ${away ? t('templates.resumeAway') : html`<mh-button variant="text" @click=${() => this.resume()}>${t('templates.resume')}</mh-button>`}</mh-note>` : nothing}
        ${full ? html`<mh-note icon="info">${sayRefusal('full', t)}</mh-note>` : nothing}<slot name="kinds"></slot></div>
      ${waiting.length > 0 ? html`<section><h3>${counted('templates.waiting', waiting.length, t)}</h3>${away ? html`<p>${t('templates.waitingAway')}</p>` : nothing}${list(waiting)}</section>` : nothing}
      ${own.length > 0 ? html`<section><h3>${counted('templates', own.length, t)}</h3>${list(own)}</section>` : nothing}
      ${all.length === 0 ? html`<p>${t('templates.none')}</p>${this.renderChoices()}`
        : html`<mh-button class="begin" id="add" ?disabled=${full} @click=${() => { this.open({ kind: 'add', opener: '#add' }); }}><mh-icon name="add"></mh-icon>${t('templates.add')}</mh-button>`}`;
  }

  private forKinds(kinds: readonly ForKind[]): string {
    const words = kindWords(kinds, this.t);
    return words === '' ? this.t('templates.forAny') : this.t('templates.for', { kinds: words });
  }

  /** On how many tiles it is. A theme that chose it can have more of them than anybody counted. */
  private tiles(id: string, chosen: boolean, key: 'templates.tiles' | 'templates.removeTiles'): string {
    const { t, uses } = this;
    if (!uses) return '';
    const count = uses.get(id) ?? 0;
    if (count === 0) return t(chosen ? `${key}.theme` : `${key}.none`);
    return counted(chosen ? `${key}.least` : key, count, t);
  }

  private renderEntry(entry: TemplateEntry, chosen: boolean) {
    const { t, asking } = this;
    const { id, text, from } = entry;
    const { kinds, broken } = summaryOf(text);
    const waits = !works(entry);
    const name = this.nameOf(text);
    const about = [
      ...(kinds.length > 0 ? [this.forKinds(kinds)] : []), this.tiles(id, chosen, 'templates.tiles'),
      t(waits ? 'templates.from.waiting' : `templates.from.${from}`),
    ].filter(Boolean).reduce((a, b) => t('tile.join', { a, b }));
    const here = waits && this.library!.writtenHere(id, text);
    return html`<li class="item" data-id=${id}><div class="row"><button class="row-main" @click=${() => { if (this.editor && !waits) this.edit(entry); else this.view(entry, mainOf(id)); }}>
        <span class="icon"><mh-icon name=${waits ? 'hourglass_top' : 'view_quilt'}></mh-icon></span><span class="text">${name} <small>${about}</small>${broken ? html` <small class="wrong">${t('templates.broken')}</small>` : nothing}${here ? html` <small>${t('templates.here')}</small>` : nothing}</span></button>
        <button class="dots" aria-haspopup="menu" aria-label=${t('templates.menuOf', { name })} @click=${(event: Event) => { void this.openMenu(event, entry); }}><mh-icon name="more_vert"></mh-icon></button></div>
      ${asking?.id === id ? this.renderAsking(asking, entry, chosen, name) : nothing}</li>`;
  }

  private renderAsking({ what }: Asking, entry: TemplateEntry, chosen: boolean, name: string) {
    const { t, wrong } = this;
    const no = html`<mh-button class="no" variant="text" @click=${() => { this.back(); }}>${t('section.dialog.cancel')}</mh-button>`;
    if (what === 'rename') {
      return html`<div class="naming" role="group" aria-label=${t('templates.rename')}>
        <mh-text-field words label=${t('templates.nameField')} .value=${this.typed} maxlength=${TEMPLATE_LIMITS.name} state=${wrong ? 'error' : 'idle'} .help=${wrong ? t(`templates.${wrong}`) : ''}
          @input=${(event: CustomEvent<{ value: string }>) => { event.stopPropagation(); this.typed = event.detail.value; this.wrong = null; }} @submit=${() => this.rename(entry)}></mh-text-field>
        <div class="actions"><mh-button @click=${() => this.rename(entry)}>${t('templates.rename')}</mh-button>${no}</div></div>`;
    }
    const goes = what === 'remove';
    const text = goes ? `${t('templates.removeAsk', { name })} ${this.tiles(entry.id, chosen, 'templates.removeTiles')}`.trim() : t('templates.revokeAsk', { name });
    return html`<div class="question" role="group" aria-labelledby="question"><mh-note id="question" icon="warning" tone="error">${text}</mh-note>
      <div class="actions"><mh-button variant="danger" @click=${() => (goes ? this.throwAway(entry) : this.revoke(entry))}><mh-icon name=${goes ? 'delete' : 'block'}></mh-icon>${t(goes ? 'templates.remove' : 'templates.revoke')}</mh-button>${no}</div></div>`;
  }
}

if (!customElements.get('mh-templates')) customElements.define('mh-templates', MhTemplates);

declare global {
  interface HTMLElementTagNameMap { 'mh-templates': MhTemplates }
}
