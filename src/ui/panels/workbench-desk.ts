import { html, nothing, type TemplateResult } from 'lit';
import { WIDGET_FORM_READY, widgetForm } from '../../app/links';
import { copyText } from '../parts/copy-text';
import type { MessageKey } from '../../i18n';
import { NOT_YET, permissionsOf } from '../../widgets/permissions';
import type { StoreInfo } from '../../widgets/stores';
import { toWidgetCode, toWidgetFileText, widgetText, type WidgetFile } from '../../widgets/widget-file';
import { MAX_WIDGETS } from '../../widgets/widget-library';
import { openDrafts, workOf, type Drafts, type WidgetDraft } from '../../widgets/workbench/drafts';
import { pasteImage } from '../../widgets/workbench/paste-image';
import { problemsOf, type FrameFault, type Problem } from '../../widgets/workbench/problems';
import { STARTERS } from '../../widgets/workbench/starters';
import { fileOf, newWork, openWork, parsedWork, readFile, type Work } from '../../widgets/workbench/work';
import type { OpenWorkbench } from './own-widgets';
import { storeName } from './stores-section';
import './widget-proof';
import './workbench';
import type { WorkbenchStarter, WorkDetail } from './workbench';
import { phoneMedia, watchPhone } from '../phone';
import { saveAs } from '../save-as';
import type { MhWorkbenchHost } from './workbench-host';

/** What is typed is kept when nothing changed for so long. */
const KEEP_MS = 500;
const KILO = 1024;
/** What can be the name of a widget, and so of its file. */
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** What this device did not take, for as long as the page is there: also after the workbench closed. */
const onlyHere = new Map<string, WidgetDraft>();

/** A widget that waits for a yes. `isNew`: the house does not have it; `stores`: what becomes of what is kept under its name, once somebody can choose that. */
interface Asked { widget: WidgetFile; isNew: boolean; isMine: boolean; stores: 'keep' | 'new' }

/**
 * What stands behind the workbench from the moment it opens until it closes: the piece of work in it, what is kept of that on
 * this device, what is wrong with it, and every way out. The workbench and the trial beside it only show and tell.
 */
export class Desk {
  private work: Work | null = null;
  /** The text of the whole file as it was typed; without it, as it is written of itself. */
  private file: string | undefined;
  /** What the trial of this work said, since it started last. */
  private faults: readonly FrameFault[] = [];
  private ready: boolean | null = null;
  /** What there is on this device, the newest first. */
  private drafts: readonly WidgetDraft[] = [];
  private kept = true;
  private lasting = true;
  /** The work as it has to be kept still, and what does that. */
  private unkept: Work | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private disk: Promise<Drafts> | null = null;
  /** What is asked now, and what was asked last: that stays to be read while the window goes. */
  private asked: Asked | null = null;
  private question: Asked | null = null;
  private isInstalling = false;
  private readonly over = new AbortController();
  /** The page is going: what is told now cannot wait. */
  private isLeaving = false;
  /** On a phone the workbench is only to read, and what runs in a trial would run unseen. */
  private readonly phone = phoneMedia();
  private readonly reads: boolean;
  /** What was made of the work, as long as it is that work. */
  private widget: { of: Work; is: WidgetFile | null } | null = null;
  private problems: { of: readonly unknown[]; are: Problem[] } = { of: [], are: [] };

  constructor(private readonly host: MhWorkbenchHost, ask: OpenWorkbench) {
    this.reads = 'read' in ask && ask.read === true;
    const { signal } = this.over;
    // a turn later, as opening is a part of drawing
    if (!('new' in ask) && !this.begin(ask)) queueMicrotask(() => { if (!signal.aborted) host.close(); });
    const stop = host.ctx.widgets?.stores?.infos.listen(() => host.requestUpdate());
    if (stop) signal.addEventListener('abort', stop);
    if (this.phone) signal.addEventListener('abort', watchPhone(this.phone, () => host.requestUpdate()));
    if (this.isReading) return;
    document.addEventListener('visibilitychange', () => this.keep(), { signal });
    window.addEventListener('pagehide', () => { this.isLeaving = true; this.keep(); }, { signal });
    window.addEventListener('pageshow', () => { this.isLeaving = false; }, { signal });
    void this.readDrafts();
  }

  /** The workbench goes. What it still tells on its way out is kept too. */
  leave(): void {
    this.keep();
    this.over.abort();
    this.work = null;
  }

  /** Nothing can be changed, and nothing goes out. */
  private get isReading(): boolean { return this.reads || this.host.readonly; }

  private get t() { return this.host.ctx.t; }

  private get own(): readonly WidgetFile[] { return this.host.ctx.widgets?.own?.() ?? []; }

  /** Puts the widget that was asked for in the workbench; false when there is none to read. */
  private begin(ask: Exclude<OpenWorkbench, { new: true }>): boolean {
    const widget = 'widget' in ask ? ask.widget : this.own.find(({ id }) => id === ask.id);
    if (!widget) return !this.isReading;
    const work = openWork(widget, 'widget' in ask ? 'other' : this.host.from(widget.id));
    // who only reads sees it as it is, and has nothing to say of who made it
    this.work = this.isReading ? { key: work.key, raw: { ...widget }, broken: null, from: work.from } : work;
    return true;
  }

  /** Another piece of work takes the place of what was there. */
  private put(work: Work | null): void {
    if (!work) return;
    this.keep();
    this.work = work;
    this.file = undefined;
    this.faults = [];
    this.ready = null;
    this.kept = true;
    this.host.requestUpdate();
  }

  // ----- keeping -----

  private async readDrafts(): Promise<void> {
    const drafts = await (this.disk ??= openDrafts());
    this.lasting = drafts.lasting;
    const list = await drafts.list();
    const there = [...[...onlyHere.values()].reverse(), ...list.filter(({ key }) => !onlyHere.has(key))];
    // what was kept meanwhile is newer
    this.drafts = [...this.drafts, ...there.filter(({ key }) => !this.drafts.some((one) => one.key === key))];
    this.host.requestUpdate();
  }

  private onWork({ work, file }: WorkDetail): void {
    if (this.isReading) return;
    this.unkept = work;
    if (this.work?.key === work.key) [this.work, this.file] = [work, file];
    // it can be told when it is over already, or the page is: then there is no later
    if (this.work?.key !== work.key || this.isLeaving || document.visibilityState === 'hidden') this.keep();
    else {
      if (this.timer !== null) clearTimeout(this.timer);
      this.timer = setTimeout(() => this.keep(), KEEP_MS);
    }
    this.host.requestUpdate();
  }

  /** Keeps what was not kept yet, now. */
  private keep(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    const { unkept } = this;
    this.unkept = null;
    if (unkept) void this.write(unkept);
  }

  private async write(work: Work): Promise<void> {
    const disk = await (this.disk ??= openDrafts());
    const isKept = await disk.keep(work);
    if (isKept) void disk.persist();
    const { key, raw, broken, from, ask } = work;
    const draft: WidgetDraft = { version: 1, key, raw, ...(broken === null ? {} : { broken }), from, ...(ask ? { ask } : {}), changed: Date.now() };
    this.drafts = [draft, ...this.drafts.filter((one) => one.key !== key)];
    onlyHere.delete(key);
    if (!isKept) onlyHere.set(key, draft);
    this.lasting = disk.lasting;
    if (this.work?.key === work.key) this.kept = isKept;
    this.host.requestUpdate();
  }

  private async throwAway(key: string): Promise<void> {
    this.drafts = this.drafts.filter((one) => one.key !== key);
    onlyHere.delete(key);
    this.host.requestUpdate();
    await (await (this.disk ??= openDrafts())).remove(key);
    // there can be room now for what there was none for, the newest first
    for (const draft of [...onlyHere.values()].reverse()) await this.write(workOf(draft));
  }

  // ----- what the trial says -----

  private onReady(ready: boolean | null): void {
    // a widget can hang the page when it starts: its code is kept before that
    if (ready === null) {
      this.keep();
      this.faults = [];
    }
    this.ready = ready;
    this.host.requestUpdate();
  }

  private onFault(fault: FrameFault): void {
    this.faults = [...this.faults, fault];
    this.host.requestUpdate();
  }

  private widgetOf(work: Work): WidgetFile | null {
    if (this.widget?.of !== work) {
      const parsed = parsedWork(work);
      this.widget = { of: work, is: parsed.ok ? parsed.widget : null };
    }
    return this.widget.is;
  }

  private problemsIn(work: Work | null): Problem[] {
    const { file, faults, ready } = this;
    const of = [work, file, faults, ready];
    if (of.some((one, at) => one !== this.problems.of[at])) {
      this.problems = { of, are: work ? problemsOf({ work, faults, ready, ...(file === undefined ? {} : { file }) }) : [] };
    }
    return this.problems.are;
  }

  // ----- the ways out -----

  private tell(key: MessageKey, values: Record<string, string> = {}, isGood = false): void {
    this.host.tell({ text: this.t(key, values), icon: isGood ? 'check_circle' : 'error' });
  }

  /** The widget as it can go out, with an answer when it cannot. */
  private outgoing(): WidgetFile | null {
    if (!this.work || this.isReading) return null;
    const widget = this.widgetOf(this.work);
    if (!widget) this.tell('workbench.installFirst');
    return widget;
  }

  private nameOf(widget: WidgetFile): string {
    return widgetText(widget.name, this.t.language);
  }

  /** Why the house cannot take it now; null when it can. */
  private refusal(widget: WidgetFile, isNew: boolean): MessageKey | null {
    const { can, keyOnly, ctx } = this.host;
    const may = permissionsOf(widget);
    if ([...may].some((one) => NOT_YET.has(one))) return 'ownWidgets.tooNew';
    if (!keyOnly && widget.version === 2 && can !== null && !can.includes('widgets-2')) return 'ownWidgets.oldApp';
    if (may.has('storage') && (ctx.widgets?.stores?.offered() ?? 'no') === 'no') return 'ownWidgets.noStores';
    return isNew && this.own.length >= MAX_WIDGETS ? 'ownWidgets.full' : null;
  }

  /**
   * What is kept under the name of a widget and that it would read once it is in the house, where somebody has to say whether
   * it may. Null while nobody knows. A new version of what was made here goes on with what is its own.
   */
  private storesFor({ widget, isNew, isMine }: Omit<Asked, 'stores'>): readonly StoreInfo[] | null {
    if (!permissionsOf(widget).has('storage') || (!isNew && isMine)) return [];
    return this.host.ctx.widgets?.stores?.infos.get()?.filter((one) => one.widget === `own:${widget.id}` && !one.closed) ?? null;
  }

  private install(): void {
    const { work, host } = this;
    if (this.isInstalling || (!host.atHome && !host.keyOnly)) return;
    const widget = this.outgoing();
    if (!work || !widget) return;
    if (work.from === 'other') {
      // it comes in as from anybody else: first what it wants, and it gets no mark
      const code = toWidgetCode(widget);
      this.keep();
      host.close();
      host.dispatchEvent(new CustomEvent('take-in', { detail: { code }, bubbles: true, composed: true }));
      return;
    }
    const isNew = !this.own.some(({ id }) => id === widget.id);
    const refusal = this.refusal(widget, isNew);
    if (refusal) { this.tell(refusal); return; }
    const from = host.from(widget.id);
    const asked: Asked = { widget, isNew, isMine: from === 'house', stores: isNew || from === 'other' ? 'new' : 'keep' };
    if (isNew && this.storesFor(asked)?.length === 0) void this.take(asked);
    else {
      this.asked = this.question = asked;
      host.ctx.widgets?.stores?.infos.refresh();
      host.requestUpdate();
    }
  }

  /** Takes the widget into the house. Whatever goes wrong, the work stays as it is. */
  private async take(asked: Asked): Promise<void> {
    const { widget, isNew, stores } = asked;
    const found = this.storesFor(asked);
    if (found === null) return;
    this.asked = null;
    this.isInstalling = true;
    this.host.requestUpdate();
    const isIn = await this.host.install({ widget, made: true, ...(found.length > 0 ? { stores } : {}) }).catch(() => false);
    this.isInstalling = false;
    if (isIn) this.tell(isNew ? 'workbench.installedNew' : 'workbench.installedAgain', { name: this.nameOf(widget) }, true);
  }

  private saveFile(): void {
    const { work } = this;
    if (!work || this.isReading) return;
    const widget = this.widgetOf(work);
    const id = work.raw['id'];
    const name = `${widget?.id ?? (typeof id === 'string' && ID.test(id) ? id : 'widget')}.widget.json`;
    saveAs(name, new Blob([widget ? toWidgetFileText(widget) : this.file ?? fileOf(work)], { type: 'application/json' }));
    this.tell('ownWidgets.saved', { file: name }, true);
  }

  /** The code on the clipboard and the form of the gallery beside this page: sending it is done there, by hand. */
  private submit(): void {
    const { work } = this;
    // nobody sends in what somebody else made
    if (!WIDGET_FORM_READY || !work || work.from !== 'house' || work.ask) return;
    const widget = this.outgoing();
    if (!widget) return;
    const code = toWidgetCode(widget);
    const form = widgetForm(this.nameOf(widget), code);
    if (form.kind === 'too-big') { this.tell('workbench.submitBig'); return; }
    const copied = copyText(code, this.host.shadowRoot!);
    // at once: a browser opens a tab only right after a press
    window.open(form.url, '_blank', 'noopener');
    void copied.then((isCopied) => {
      if (isCopied) this.tell('ownWidgets.copied', {}, true);
      // a short code is in the form already
      else if (form.kind === 'name-only') this.tell('workbench.submitNotCopied');
    });
  }

  // ----- drawing -----

  private renderStores(asked: Asked, found: readonly StoreInfo[] | null): TemplateResult | typeof nothing {
    const { t } = this;
    if (found === null) return html`<p role="status">${t('widget.reading')}</p>`;
    const [first] = found;
    if (!first) return nothing;
    const bytes = found.reduce((all, one) => all + one.bytes, 0);
    const old = this.own.find(({ id }) => id === asked.widget.id);
    const name = storeName(first, t, () => old && this.nameOf(old));
    const question = t(asked.isNew ? 'ownWidgets.update.storeLeft' : 'ownWidgets.update.store', {
      name: found.length > 1 ? t('files.andMore', { first: name, count: found.length - 1 }) : name, size: bytes === 0 ? 0 : Math.max(1, Math.round(bytes / KILO)),
    });
    return html`<p aria-hidden="true">${question}</p>
      <mh-radio-list label=${question} .value=${asked.stores} .options=${[{ id: 'keep', label: t('ownWidgets.update.keep') }, { id: 'new', label: t('ownWidgets.update.fresh') }]}
        @change=${(event: CustomEvent<{ value: 'keep' | 'new' }>) => { event.stopPropagation(); this.asked = this.question = { ...asked, stores: event.detail.value }; this.host.requestUpdate(); }}></mh-radio-list>
      ${asked.stores === 'new' ? html`<p role="status">${t('ownWidgets.update.freshHelp')}</p>` : nothing}`;
  }

  /** Whether a widget may come in. It is always there: a browser gives the focus only to a button that was drawn before it opened. */
  private renderQuestion(): TemplateResult {
    const { t, asked, question } = this;
    const found = question ? this.storesFor(question) : [];
    const stop = (event: Event): void => {
      event.stopPropagation();
      this.asked = null;
      this.host.requestUpdate();
    };
    return html`<mh-dialog ?open=${asked !== null} heading=${question ? t(question.isNew ? 'add.add' : 'workbench.replaceTitle', { name: this.nameOf(question.widget) }) : ''} @cancel=${stop}>
      <div class="ask">${question && !question.isNew ? html`<p>${t('ownWidgets.replaces')}</p>` : nothing}${question ? this.renderStores(question, found) : nothing}</div>
      <mh-button slot="actions" variant="text" data-autofocus @click=${stop}>${t('section.dialog.cancel')}</mh-button>
      <mh-button slot="actions" ?disabled=${found === null} @click=${() => { if (asked) void this.take(asked); }}>${t(question?.isNew ? 'ownWidgets.install' : 'ownWidgets.replace')}</mh-button>
    </mh-dialog>`;
  }

  render(): TemplateResult {
    const { host, work, t, isReading } = this;
    const hear = <Detail>(act: (detail: Detail) => void) => (event: CustomEvent<Detail>): void => {
      event.stopPropagation();
      act(event.detail);
    };
    const taken = (): string[] => [...this.own.map(({ id }) => id), ...this.drafts.flatMap(({ raw }) => (typeof raw['id'] === 'string' ? [raw['id']] : []))];
    // what is open and was not kept is no draft to go back to yet
    const drafts = this.drafts.filter(({ key }) => key !== work?.key || !onlyHere.has(key));
    const tries = work !== null && !isReading && !this.phone?.matches;
    return html`<mh-workbench .t=${t} .work=${work} .drafts=${drafts} .starters=${STARTERS} .problems=${this.problemsIn(work)} ?readonly=${isReading} ?atHome=${host.atHome} ?keyOnly=${host.keyOnly} .can=${host.can}
      .kept=${this.kept} .lasting=${this.lasting} .paste=${pasteImage}
      @work=${hear((detail: WorkDetail) => this.onWork(detail))} @begin=${hear(({ starter }: { starter: WorkbenchStarter }) => this.put(newWork(starter.widget, taken(), t.language)))}
      @open-draft=${hear(({ key }: { key: string }) => { const draft = this.drafts.find((one) => one.key === key); this.put(draft ? workOf(draft) : null); })}
      @remove-draft=${hear(({ key }: { key: string }) => void this.throwAway(key))} @open-file=${hear(({ text }: { text: string }) => this.put(readFile(text)))}
      @install=${hear(() => this.install())} @save-file=${hear(() => this.saveFile())} @submit=${hear(() => this.submit())} @close=${hear(() => { this.keep(); host.close(); })}>
      ${tries ? html`<mh-widget-proof slot="proof" .widget=${this.widgetOf(work)} .from=${work.from} .real=${host.ctx} .look=${host.look} language=${t.language}
        @fault=${hear(({ fault }: { fault: FrameFault }) => this.onFault(fault))} @ready=${hear(({ ready }: { ready: boolean | null }) => this.onReady(ready))}></mh-widget-proof>` : nothing}
    </mh-workbench>${this.renderQuestion()}`;
  }
}
