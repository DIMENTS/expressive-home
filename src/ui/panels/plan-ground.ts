import { LitElement, css, html, nothing } from 'lit';
import { live } from 'lit/directives/live.js';
import type { Section } from '../../dashboard/types';
import { darkCopy, darkCopyThere, madeName, photoOfDrawing } from '../../files/ground';
import { nameFrom } from '../../files/names';
import { assetName } from '../../files/resolve';
import type { NewFile } from '../../files/types';
import type { Translate } from '../../i18n';
import type { PlanFloor, PlanGround } from '../../plan/types';
import type { FilesContext, UiContext } from '../app/context';
import { throwAway, whyNot } from '../model/file-changes';
import { photoFile } from '../model/photo-file';
import { deepActiveElement } from '../parts/focus-trap';
import { sharedStyles } from '../parts/shared-styles';
import { panelStyles } from './panel-styles';
import { pickFile, type PickKind } from './pick-file';
import { shownFloor, type PlanEditDetail, type PlanWhere } from './plan-floors';
import '../parts/button';
import '../parts/choice-group';
import '../parts/icon';
import '../parts/note';
import '../parts/radio-list';
import '../parts/slider';

type Dark = PlanGround['dark'];
const DARK: readonly Dark[] = ['other', 'invert', 'dim', 'keep'];
/** So much of the floor shows through it at most, in percent. */
const CLEAREST = 90;
/** One key step of that. */
const STEP = 5 / CLEAREST;

/**
 * A file that was asked for. `before`: the names there were when it was; `kept`: those of what was made of it and was not
 * there yet, or was lost; `stale`: nobody waits for it any more.
 */
interface Job { files: FilesContext; t: Translate; before: ReadonlySet<string>; kept: string[]; stale(): boolean }
/** One the house has ("asset:name"), or one that was made and is not kept yet. */
type Photo = string | NewFile;

/** What the name of a copy for the dark ends with, in the language of now. */
const darkEnding = (t: Translate): string => nameFrom(t('plan.ground.over', { name: '' }), 'x');

/**
 * What lies under the rooms of a floor: a photo of the house, or a drawing made into one; how it fits, how much of the floor
 * shows through it, and what becomes of it in the dark. It asks for files and keeps what it makes of them itself, and reports
 * `plan-edit` { edit, group? }. Only what is in the window: whoever shows it says what it is.
 */
export class MhPlanGround extends LitElement {
  static override properties = {
    section: { attribute: false }, floor: { type: String }, where: { attribute: false }, ctx: { attribute: false }, busy: { state: true }, said: { state: true },
  };

  /** The section whose plan it is. */
  declare section: Section | null;
  /** The floor it lies under, by its id. */
  declare floor: string;
  declare where: PlanWhere | null;
  declare ctx: UiContext | null;
  /** A file is being made. */
  private declare busy: boolean;
  /** What came of the last file that was asked for. */
  private declare said: { tone: 'neutral' | 'error'; text: string } | null;
  /** Counts what was asked for: what comes in after something else was, or after it was taken away, changes nothing. */
  private turn = 0;
  /** The floor that is shown, by its id. */
  private shown: string | undefined;

  constructor() {
    super();
    this.section = null;
    this.floor = '';
    this.where = null;
    this.ctx = null;
    this.busy = false;
    this.said = null;
  }

  static override styles = [sharedStyles, panelStyles, css`
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-20); }
    .none, .rows { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-8); }
    .ways { display: flex; flex-wrap: wrap; gap: var(--space-8); }
    p { margin: 0 var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    .row > mh-icon { flex: none; color: var(--c-on-surface-variant); --icon-size: var(--icon-l); }
    .called { overflow-wrap: anywhere; }
    /* it is always there, as only then what comes in it is read out; empty it takes no room, nor a gap of the grid */
    [role="status"]:empty { position: absolute; }
    .remove { justify-self: start; }
  `];

  protected override willUpdate(): void {
    const id = this.under?.id;
    if (id !== this.shown) this.stop();
    this.shown = id;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stop();
  }

  /** Whatever still comes in is of no use any more. */
  private stop(): void {
    this.turn += 1;
    [this.busy, this.said] = [false, null];
  }

  private get under(): PlanFloor | undefined {
    return shownFloor(this.section?.plan?.view, this.floor);
  }

  /** What lies under the floor from now on; null: nothing. */
  private put(ground: PlanGround | null, group?: string): void {
    const { under, where, section } = this;
    if (!under || !where || !section?.plan) return;
    const { view } = section.plan;
    const { ground: _was, ...rest } = under;
    const floors = view.floors.map((floor) => (floor === under ? { ...rest, ...(ground ? { ground } : {}) } : floor));
    const detail: PlanEditDetail = { edit: { type: 'set-plan', ...where, plan: { ...view, floors } }, ...(group ? { group } : {}) };
    this.dispatchEvent(new CustomEvent('plan-edit', { detail, bubbles: true, composed: true }));
    // what was chosen and is not taken goes back to what it was
    this.requestUpdate();
  }

  /** Something else of what lies there; what still comes in once it is gone changes nothing. */
  private set(change: Partial<PlanGround>, group?: string): void {
    const ground = this.under?.ground;
    if (ground) this.put({ ...ground, ...change }, group);
  }

  /** Whether a file that is made can be kept. */
  private get mayKeep(): boolean {
    const source = this.ctx?.files?.source;
    return source !== undefined && source.why() === null && source.mayChange();
  }

  /** What is asked for now, in the place of whatever was before. */
  private begin({ files, t }: { files: FilesContext; t: Translate }): Job {
    this.stop();
    const { turn } = this;
    const id = this.under?.id;
    return { files, t, before: new Set(files.source.view().files.map(({ name }) => name)), kept: [], stale: () => turn !== this.turn || id !== this.under?.id };
  }

  private end({ kept, t }: Job): void {
    this.busy = false;
    if (kept.length > 0) {
      const made = t('plan.ground.made', { name: kept.join(', ') });
      this.said = this.said ? { ...this.said, text: `${this.said.text} ${made}` } : { tone: 'neutral', text: made };
    }
    // what was chosen in the list and did not come goes back to what it was
    this.requestUpdate();
  }

  private fail(text: string): null {
    this.said = { tone: 'error', text };
    return null;
  }

  /** Asks for a file and does something with it, and gives the focus back to what asked for it, or to what is in its place. */
  private async ask(kind: PickKind, back: string, use: (ref: string, job: Job) => Promise<void>): Promise<void> {
    const { files, t } = this.ctx ?? {};
    if (this.busy || !files || !t) return;
    const job = this.begin({ files, t });
    const ref = await pickFile(this, kind, 'ground');
    if (job.stale()) return;
    if (ref !== null) await use(ref, job);
    if (job.stale()) return;
    const { busy: long } = this;
    this.end(job);
    await this.updateComplete;
    // once the other window is closed, which gives the focus back too
    requestAnimationFrame(() => {
      const now = deepActiveElement(document);
      // while a file was made somebody can have gone on to something else
      if (!job.stale() && !(long && now && now !== document.body && now.getRootNode() !== this.shadowRoot)) void this.focusOn(back);
    });
  }

  private async focusOn(part: string): Promise<void> {
    const there = this.shadowRoot?.querySelector<LitElement>(part) ?? this.shadowRoot?.querySelector<LitElement>('.pick');
    // one that is new has to be drawn first
    await there?.updateComplete;
    there?.focus();
  }

  /** What is made of a file; null when that did not work, and then it says so. */
  private async make(making: Promise<NewFile | null>, { t, stale }: Job): Promise<NewFile | null> {
    this.busy = true;
    const file = await making;
    return stale() ? null : file ?? this.fail(t('plan.ground.failed'));
  }

  /** Keeps what was made with the files of the house; null when that did not work, and then it says why and nothing of the job is kept. */
  private async keep(photo: Photo, job: Job): Promise<string | null> {
    if (typeof photo === 'string') return photo;
    const { files, t, kept, stale } = job;
    const added = await files.source.add(photo).catch(() => ({ no: 'bad' as const }));
    if (!('no' in added) && !added.same) kept.push(added.file.name);
    if (!stale() && !('no' in added)) return `asset:${added.file.name}`;
    await this.takeBack(job);
    return stale() || !('no' in added) ? null : this.fail(whyNot(added.no, files.source, t));
  }

  /** Throws away for good what was kept of a job that came to nothing; not what was there before, and was only made whole. */
  private async takeBack({ files: { source }, before, kept }: Job): Promise<void> {
    const mine = kept.filter((name) => !before.has(name));
    if (mine.length === 0) return;
    const thrown = await throwAway(source, mine).catch(() => ({ no: 'bad' as const }));
    if ('no' in thrown) return;
    kept.splice(0, kept.length, ...kept.filter((name) => before.has(name)));
    await source.change(thrown.back.map((key) => ({ do: 'forget', key }))).catch(() => null);
  }

  /** A photo as it is, and a drawing as the photo that is made of it. */
  private async photoOf(ref: string, job: Job): Promise<Photo | null> {
    const { files, t } = job;
    if (photoFile(files, ref)) return ref;
    const drawing = files.find(ref, 'icon');
    return drawing ? this.make(photoOfDrawing(drawing, nameFrom(t('plan.ground'), 'x')), job) : this.fail(t('plan.ground.failed'));
  }

  /** The copy of a photo for the dark: the one there is, or else a new one. */
  private async turned(photo: Photo, ending: string, job: Job): Promise<Photo | null> {
    const { files, t } = job;
    if (typeof photo !== 'string') return this.make(darkCopy(photo, ending), job);
    const found = files.find(photo, 'photo');
    if (!found) return this.fail(t('plan.ground.failed'));
    const there = darkCopyThere(found.info, ending, files.source.view().files);
    return there ? `asset:${there.name}` : this.make(darkCopy(found, ending), job);
  }

  private pick(kind: PickKind, back: string): void {
    void this.ask(kind, back, async (ref, job) => {
      const photo = await this.photoOf(ref, job);
      const before = this.under?.ground;
      if (photo === null || photo === before?.file) return;
      // the copy for the dark was of the one before; both are made before either is kept
      const ending = darkEnding(job.t);
      const copy = before?.dark === 'invert' && this.mayKeep ? await this.turned(photo, ending, job) : undefined;
      if (copy === null) return;
      const file = await this.keep(photo, job);
      if (file === null || file === before?.file) return;
      const darkFile = copy && await this.keep(typeof copy === 'string' ? copy : { ...copy, name: madeName(assetName(file)!, ending) }, job);
      if (darkFile === null) return;
      // while it was made something else of it can have been changed
      const was = this.under?.ground;
      if (was?.dark === 'invert') {
        const { darkFile: _old, ...rest } = was;
        this.put(darkFile ? { ...rest, file, darkFile } : { ...rest, file, dark: 'keep' });
      } else {
        this.put(was ? { ...was, file } : { file, fit: 'contain', opacity: 1, dark: 'keep' });
      }
    });
  }

  private pickDark(back: string): void {
    void this.ask(this.mayKeep ? 'picture' : 'photo', back, async (ref, job) => {
      const photo = await this.photoOf(ref, job);
      const darkFile = photo && await this.keep(photo, job);
      if (darkFile) this.set({ dark: 'other', darkFile });
    });
  }

  private async setDark(dark: Dark): Promise<void> {
    const ground = this.under?.ground;
    const { files, t } = this.ctx ?? {};
    if (!ground || !files || !t || this.busy || dark === ground.dark) return;
    if (dark === 'other') {
      this.pickDark('mh-radio-list');
      return;
    }
    const job = this.begin({ files, t });
    if (dark === 'invert') {
      // a copy of what does not lie there any more is of no use
      const lies = (): boolean => !job.stale() && this.under?.ground?.file === ground.file;
      const copy = await this.turned(ground.file, darkEnding(t), job);
      const darkFile = copy && lies() ? await this.keep(copy, job) : null;
      if (job.stale()) return;
      if (darkFile !== null && lies()) this.set({ dark, darkFile });
    } else {
      const { darkFile: _old, ...rest } = ground;
      this.put({ ...rest, dark });
    }
    this.end(job);
  }

  private takeAway(): void {
    this.stop();
    this.put(null);
    void this.updateComplete.then(() => this.focusOn('.pick'));
  }

  private slid(event: CustomEvent<{ fraction: number }>): void {
    event.stopPropagation();
    const opacity = (100 - Math.round(event.detail.fraction * CLEAREST)) / 100;
    if (opacity !== this.under?.ground?.opacity) this.set({ opacity }, `plan:ground:${this.shown}`);
  }

  // ----- what is shown -----

  /** Why a drawing cannot be chosen, nor a copy made; nothing while it is not known what there is. */
  private renderLimit(t: Translate) {
    const source = this.ctx?.files?.source;
    const why = source?.why() ?? null;
    if (!source || this.mayKeep || why === 'wait') return nothing;
    return html`<mh-note icon="info">${t(why === 'update' ? 'files.no.update' : why === 'none' ? 'files.noneHere' : source.where === 'door' ? 'files.no.away' : 'files.no.role')}</mh-note>`;
  }

  /** What has to be said of a photo that is not to be seen. */
  private renderMissing(ref: string, files: FilesContext | undefined, t: Translate) {
    if (!files || files.find(ref, 'photo')) return nothing;
    const file = photoFile(files, ref);
    if (!file && files.source.why() !== null) return nothing;
    return html`<mh-note icon="info">${!file ? t('plan.groundMissing') : file.lost ? t(`files.lost.${file.lost}`) : t('backdrop.safe')}</mh-note>`;
  }

  private renderFile(ref: string, files: FilesContext | undefined, t: Translate, name: string, pick: () => void) {
    return html`<div class="row"><mh-icon name="photo_library"></mh-icon><span class="label called">${photoFile(files, ref)?.name ?? assetName(ref)}</span>
      <mh-button class=${name} variant="tonal" small ?disabled=${this.busy} @click=${pick}>${t('backdrop.other')}</mh-button></div>`;
  }

  private renderNone(t: Translate) {
    return html`<div class="none"><p>${t('plan.ground.text')}</p>
      <div class="ways"><mh-button class="pick" variant="tonal" ?disabled=${this.busy} @click=${() => { this.pick('photo', '.pick'); }}><mh-icon name="photo_library"></mh-icon>${t('plan.ground.photo')}</mh-button>
        <mh-button class="drawing" variant="tonal" ?disabled=${this.busy || !this.mayKeep} @click=${() => { this.pick('icon', '.drawing'); }}><mh-icon name="add_photo_alternate"></mh-icon>${t('plan.ground.drawing')}</mh-button></div>
      <p>${t('plan.ground.drawingText')}</p></div>
      ${this.renderLimit(t)}`;
  }

  private renderGround(ground: PlanGround, files: FilesContext | undefined, t: Translate) {
    const n = 100 - Math.round(ground.opacity * 100);
    const slid = (event: CustomEvent<{ fraction: number }>) => { this.slid(event); };
    return html`<div class="rows">${this.renderMissing(ground.file, files, t)}${this.renderFile(ground.file, files, t, 'pick', () => { this.pick(this.mayKeep ? 'picture' : 'photo', '.pick'); })}</div>
      <section><h3>${t('plan.ground.fit')}</h3><mh-choice-group label=${t('plan.ground.fit')} .value=${live(ground.fit)}
        .options=${[{ id: 'contain', label: t('plan.ground.contain') }, { id: 'cover', label: t('plan.ground.cover') }]}
        @change=${(event: CustomEvent<{ value: PlanGround['fit'] }>) => { event.stopPropagation(); this.set({ fit: event.detail.value }); }}></mh-choice-group></section>
      <div class="row stack"><div class="top"><span class="label">${t('plan.ground.opacity')}</span><span class="value">${n}%</span></div>
        <mh-slider label=${t('plan.ground.opacity')} .fraction=${n / CLEAREST} .step=${STEP} valueText=${t('plan.said.percent', { n })} @slide=${slid} @commit=${slid}></mh-slider></div>
      <section><h3>${t('plan.ground.dark')}</h3><div class="rows"><mh-radio-list label=${t('plan.ground.dark')} .value=${live(ground.dark)} ?disabled=${this.busy}
          .options=${DARK.map((id) => ({ id, label: t(`plan.ground.dark.${id}`), ...(id === 'invert' && !this.mayKeep ? { disabled: true } : {}) }))}
          @change=${(event: CustomEvent<{ value: Dark }>) => { event.stopPropagation(); void this.setDark(event.detail.value); }}></mh-radio-list>
        ${ground.darkFile ? html`${this.renderMissing(ground.darkFile, files, t)}${ground.dark === 'other' ? this.renderFile(ground.darkFile, files, t, 'dark', () => { this.pickDark('.dark'); }) : nothing}` : nothing}</div></section>
      ${this.renderLimit(t)}
      <mh-button class="remove" variant="danger" @click=${() => { this.takeAway(); }}><mh-icon name="delete"></mh-icon>${t('plan.ground.remove')}</mh-button>`;
  }

  override render() {
    const { under, ctx, busy, said } = this;
    if (!under || !ctx) return nothing;
    const { t, files } = ctx;
    return html`${under.ground ? this.renderGround(under.ground, files, t) : this.renderNone(t)}
      <div role="status">${busy ? html`<mh-note icon="hourglass_top">${t('plan.ground.busy')}</mh-note>` : said ? html`<mh-note icon=${said.tone === 'error' ? 'info' : 'check'} tone=${said.tone}>${said.text}</mh-note>` : nothing}</div>`;
  }
}

if (!customElements.get('mh-plan-ground')) customElements.define('mh-plan-ground', MhPlanGround);

declare global {
  interface HTMLElementTagNameMap { 'mh-plan-ground': MhPlanGround }
}
