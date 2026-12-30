import '../../i18n/english';
import { LitElement, css, html, nothing, type TemplateResult } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { galleryForm } from '../../app/links';
import { createNoFiles } from '../../files/source';
import type { SeenFile } from '../../files/types';
import { templateFileUses, usesOf, type FileUse, type FoundUse } from '../../files/uses';
import { t as dutch, type MessageKey, type Translate } from '../../i18n';
import { fileSize } from '../../i18n/format';
import { isStarterId } from '../../templates/ids';
import { packageOf } from '../../templates/library';
import { STARTERS } from '../../templates/starters';
import type { ForKind, TemplatesDoc, ThemeTemplates } from '../../templates/types';
import { shownSeed } from '../../theme/choose';
import { cssFakesAlarm } from '../../theme/css/fake-alarm';
import type { LooksLive } from '../../theme/live-doc';
import { liveCount, type LiveTheme } from '../../theme/live-file';
import { BUILT_IN, type ThemeFile } from '../../theme/look';
import type { HouseNames } from '../../theme/pack-words';
import { PACK_LIMITS, packText } from '../../theme/package-file';
import { isOfApp } from '../../theme/package-ids';
import { packOf, partsOf, type FoundAt, type OutPack, type OutPart, type OutSource } from '../../theme/package-out';
import { looksOnPage } from '../../theme/page-photo';
import { rustigExpressive } from '../../theme/rustig-expressive';
import { toFileText, toPackCode, toShareCode } from '../../theme/share-code';
import { computeLook, styleOf } from '../../theme/styles';
import { picturesOf, themeAssetPlaces, withoutAssets } from '../../theme/theme-assets';
import type { FilesContext } from '../app/context';
import type { IconName } from '../icons/icons';
import { isOfOther, themeFollows, themeName } from '../model/look-view';
import '../parts/button';
import '../parts/choice-group';
import '../parts/file-thumb';
import '../parts/icon';
import '../parts/note';
import '../parts/photo';
import { sharedStyles } from '../parts/shared-styles';
import { saveAs } from '../save-as';
import { within } from './files-list';
import { galleryStyles, panelStyles, stackStyles, tickRowStyles } from './panel-styles';
import { listed } from './template-review';
import type { PanelLook } from './theme-panel';
import type { PanelTemplates } from './theme-templates';

/** What the app gives for sharing a theme with all that belongs to it, and for taking a package away. Asked once a page of a theme opens. */
export interface PanelPacks {
  /** What this house calls its rooms, its devices and its zones, to warn for in what goes along. */
  names(): HouseNames;
  /** How often a tile has each template itself, whatever the themes draw with; null where nobody knows. */
  tiles(): ReadonlyMap<string, number> | null;
}

/** `pack-remove`: a theme that came as a package goes, with its templates that nothing else has; and with these files of it. */
export interface PackRemove { id: string; files: string[] }
/** `share-more`: whether more goes along than the theme by itself. */
export interface ShareMore { more: boolean }

type As = 'code' | 'file';
/** What there is to share, and what of it is chosen. */
interface Choice { source: OutSource; parts: OutPart[]; starters: string[]; more: boolean; onTiles: boolean; ofOther: ReadonlySet<string> }
interface Made { out: OutPack; as: As; code: string }

const NOWHERE = createNoFiles();
const PART_ICONS: Readonly<Record<OutPart['kind'], IconName>> = { look: 'palette', live: 'wb_twilight', template: 'view_quilt', icons: 'interests', font: 'text_fields', photo: 'image' };
const noteOf = (warning: string) => html`<mh-note class="warn" icon="warning">${warning}</mh-note>`;
const isOfFiles = ({ kind }: OutPart): boolean => kind === 'icons' || kind === 'font' || kind === 'photo';
const own = <T>(record: Readonly<Record<string, T>> | undefined, key: string): T | undefined => (record && Object.hasOwn(record, key) ? record[key] : undefined);
const same = (one: readonly unknown[], other: readonly unknown[]): boolean => one.length === other.length && one.every((value, at) => Object.is(value, other[at]));
/** The file name of a shared theme: its name in plain letters. */
const fileNameOf = (name: string): string => `${name.normalize('NFKD').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'thema'}.expressive-theme.json`;

/** A link to the gallery: a real link, opened in a new tab, that takes nothing along to it. */
export const galleryLink = (url: string, label: string, t: Translate, onClick: (() => void) | null = null): TemplateResult =>
  html`<a class="link" href=${url} target="_blank" rel="noopener noreferrer" @click=${() => onClick?.()}>${label}<span class="unseen">${t('gallery.newTab')}</span><mh-icon name="open_in_new"></mh-icon></a>`;

/**
 * The page of one theme in the theme panel: sharing it, keeping its CSS as that of the house, sending it in to the gallery,
 * and taking it away. A theme with nothing beside it goes out as a code or a file at once. Of one with templates, live
 * colours, icons, letters or photos every part has a tick, its text can be read as it goes out, and a name of this house in
 * it is marked and said. Reports `look-remove`, `pack-remove` and `look-house-css`; what is shared is made only when
 * something of it changes.
 */
export class MhSharePanel extends LitElement {
  static override properties = {
    t: { attribute: false }, file: { attribute: false }, look: { attribute: false }, live: { attribute: false }, files: { attribute: false }, used: { attribute: false },
    templates: { attribute: false }, packs: { attribute: false }, away: { type: Boolean }, safe: { type: Boolean },
    as: { state: true }, chosen: { state: true }, opened: { state: true }, tilesToo: { state: true }, bare: { state: true }, made: { state: true }, busy: { state: true },
    told: { state: true }, asking: { state: true }, withFiles: { state: true },
  };

  declare t: Translate;
  declare file: ThemeFile;
  declare look: PanelLook;
  declare live: LooksLive | undefined;
  declare files: FilesContext | undefined;
  /** Gives where the files of the house are used, for as far as this page knows; null where nobody does. */
  declare used: (() => readonly FoundUse[]) | null;
  declare templates: PanelTemplates | undefined;
  /** Absent where the app cannot share more than a theme by itself. */
  declare packs: PanelPacks | undefined;
  /** This page is away from home: what only the house may decide is not offered. */
  declare away: boolean;
  /** Opened with `#veilig`: no picture is shown. */
  declare safe: boolean;
  private declare as: As | null;
  /** The parts that somebody ticked or unticked, by their id. */
  private declare chosen: ReadonlyMap<string, boolean>;
  /** The parts of which the text or the picture is shown. */
  private declare opened: ReadonlySet<string>;
  /** The templates of single tiles go along too. */
  private declare tilesToo: boolean;
  /** The templates go along without their comments. */
  private declare bare: boolean;
  private declare made: Made | null;
  private declare busy: boolean;
  /** A short line of what just happened; `out`: what was made last went out, and that is over once something else is made. */
  private declare told: { said: string; out: boolean } | null;
  /** What is being asked: to remove the theme, or to keep its CSS as the house's. */
  private declare asking: 'remove' | 'css' | null;
  /** Its files go with it. */
  private declare withFiles: boolean;
  private choice: Choice | null = null;
  /** What the choice was drawn up from, and what was made of it last: nothing is done again for the same. */
  private from: readonly unknown[] = [];
  private asked: readonly unknown[] = [];
  private turn = 0;
  /** The contents of the files, that are asked for once: what is behind an id never changes. */
  private readonly contents = new Map<string, Promise<Uint8Array | null>>();
  private house: { names: HouseNames; tiles: readonly string[] } | null = null;
  private more: boolean | null = null;

  constructor() {
    super();
    this.t = dutch;
    this.file = undefined as unknown as ThemeFile;
    this.look = undefined as unknown as PanelLook;
    this.live = undefined;
    this.files = undefined;
    this.used = null;
    this.templates = undefined;
    this.packs = undefined;
    this.away = false;
    this.safe = false;
    this.as = null;
    this.chosen = new Map();
    this.opened = new Set();
    this.tilesToo = false;
    this.bare = false;
    this.made = null;
    this.busy = false;
    this.told = null;
    this.asking = null;
    this.withFiles = false;
  }

  static override styles = [sharedStyles, panelStyles, tickRowStyles, stackStyles, galleryStyles, css`
    :host { display: block; min-width: 0; }
    .code, pre {
      margin: 0; padding: var(--space-12) var(--space-14); border-radius: var(--sheet-cell-radius); background: var(--sheet-row-bg);
      font-family: var(--share-code-font); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); overflow-wrap: anywhere;
    }
    .code { -webkit-user-select: all; user-select: all; color: var(--c-on-surface-variant); }
    /* what can be this long has a place of its own to scroll in, so that what comes after it stays within reach */
    .code.long, pre { max-height: var(--icon-scroll-height); overflow: auto; }
    .parts { display: grid; gap: var(--space-8); margin: 0; padding: 0; list-style: none; }
    .part {
      display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-10); padding: var(--space-8) var(--space-16);
      border-radius: var(--sheet-row-radius); background: var(--sheet-row-bg);
    }
    .head { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; column-gap: var(--space-8); }
    .tick {
      display: flex; flex: 1 1 calc(4 * var(--target-min)); align-items: center; gap: var(--space-12); min-width: 0; min-height: var(--target-min); padding: 0; border: 0;
      background: none; text-align: start; cursor: pointer; border-radius: var(--shape-sm);
    }
    .tick:disabled { cursor: default; }
    .tick > .box { flex: none; color: var(--c-outline); --icon-size: var(--icon-l); }
    .tick[aria-checked="true"] > .box { color: var(--c-primary); }
    .tick:not(:disabled):hover > .box { color: var(--c-on-surface); }
    .tick:disabled > .box { opacity: var(--state-disabled-content); }
    .thumb {
      flex: none; display: grid; place-items: center; width: var(--icon-button-size); height: var(--icon-button-size); overflow: hidden; border-radius: var(--shape-full);
      background: var(--pack-mark-safe-bg); color: var(--pack-mark-safe-fg); --icon-size: var(--icon-m);
    }
    .thumb.photo { border-radius: var(--shape-sm); background: var(--c-surface-container-highest); }
    mh-file-thumb { width: 100%; height: 100%; }
    pre { background: var(--sheet-bg); white-space: pre-wrap; }
    mark { border-radius: var(--shape-xs); background: var(--pack-mark-ask-bg); color: var(--pack-mark-ask-fg); }
    .warn { --note-bg: var(--pack-mark-ask-bg); --note-fg: var(--pack-mark-ask-fg); }
    .large { position: relative; height: var(--files-photo-height); overflow: hidden; border-radius: var(--sheet-cell-radius); background: var(--sheet-bg); }
  `];

  private emit(type: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  // ----- what there is, and what is made of it -----

  private get doc(): TemplatesDoc | undefined {
    return this.templates?.library.list();
  }

  private get way(): As {
    return this.as ?? 'code';
  }

  protected override willUpdate(): void {
    const { file, files, live, packs, bare, tilesToo } = this;
    const follows = own(live?.themes, file.id);
    const { source } = files ?? { source: NOWHERE };
    const from = [file, follows, this.doc, source, source.view().revision, source.why(), packs !== undefined, bare, tilesToo];
    if (!same(from, this.from)) {
      this.from = from;
      this.choice = packs ? this.choose(packs, follows) : null;
    }
    const { choice } = this;
    if (!choice?.more) return;
    // as long as nobody knows the files, a photo or a letter can still come
    if (source.why() !== 'wait') this.as ??= choice.parts.every(({ code }) => code) ? 'code' : 'file';
    const on = choice.parts.filter((part) => this.isOn(part)).map(({ id }) => id);
    const asked = [choice, this.way, ...on];
    if (same(asked, this.asked)) return;
    this.asked = asked;
    if (this.told?.out) this.told = null;
    void this.make(choice, new Set(on), this.way);
  }

  protected override updated(): void {
    const more = this.choice?.more ?? false;
    if (more === this.more) return;
    this.more = more;
    this.dispatchEvent(new CustomEvent<ShareMore>('share-more', { detail: { more } }));
  }

  /** What goes along with the theme here, and which of it the page has to say something of. */
  private choose(packs: PanelPacks, live: LiveTheme | undefined): Choice {
    const { file, bare, tilesToo, doc } = this;
    this.house ??= { names: packs.names(), tiles: [...packs.tiles()?.keys() ?? []] };
    const { names, tiles } = this.house;
    const { source } = this.files ?? { source: NOWHERE };
    const alone: OutSource = {
      theme: file, ...(live ? { live } : {}), templates: { items: doc?.items ?? [], themes: doc?.themes ?? {} }, names,
      files: { view: () => source.view(), bytes: (id) => this.contentsOf(id) },
    };
    const all: OutSource = tiles.length > 0 ? { ...alone, tiles } : alone;
    const comments = { comments: !bare };
    const [without, withTiles] = [partsOf(alone, comments), partsOf(all, comments)];
    const templatesIn = (parts: readonly OutPart[]): number => parts.filter(({ kind }) => kind === 'template').length;
    const onTiles = templatesIn(withTiles) > templatesIn(without);
    // one of the app itself goes along by its name alone; one that the house changed is a part
    const starters = [...new Set(Object.values(own(doc?.themes, file.id)?.kinds ?? {}))].filter((use): use is string => {
      const text = typeof use === 'string' && isStarterId(use) ? doc!.items.find(({ id }) => id === use)?.text : null;
      return text !== null && (text === undefined || isOfApp(use as string, text));
    });
    return {
      source: tilesToo ? all : alone, parts: tilesToo ? withTiles : without, starters, onTiles, more: without.length > 1 || starters.length > 0 || onTiles,
      ofOther: new Set((doc?.items ?? []).flatMap(({ id, from }) => (from === 'other' ? [id] : []))),
    };
  }

  /** The contents of a file; null when they cannot be read now, and then they are asked for again the next time. */
  private contentsOf(id: string): Promise<Uint8Array | null> {
    const known = this.contents.get(id);
    if (known) return known;
    const { source } = this.files ?? { source: NOWHERE };
    const asked = source.bytes(id, 'whole').catch(() => null).then((bytes) => {
      if (!bytes) this.contents.delete(id);
      return bytes;
    });
    this.contents.set(id, asked);
    return asked;
  }

  private async make({ source }: Choice, on: ReadonlySet<string>, as: As): Promise<void> {
    this.turn += 1;
    const { turn } = this;
    this.busy = true;
    const out = await packOf(source, on, { as, comments: !this.bare });
    // something else was chosen meanwhile
    if (turn !== this.turn) return;
    this.made = { out, as, code: as === 'code' && !out.over ? toPackCode(out.pack) : '' };
    this.busy = false;
  }

  /** The files that something names which goes along. */
  private get named(): ReadonlySet<string> {
    return new Set(this.choice!.parts.filter((part) => !isOfFiles(part) && this.isOn(part)).flatMap(({ files = [] }) => files));
  }

  /** Whether a part can go along now: not what a code cannot hold, nor a file that nothing asks for any more. */
  private can(part: OutPart): boolean {
    if (!isOfFiles(part)) return true;
    const { named } = this;
    return (this.way === 'file' || part.code) && part.files!.some((name) => named.has(name));
  }

  private isOn(part: OutPart): boolean {
    return this.can(part) && (this.chosen.get(part.id) ?? part.on);
  }

  // ----- the page -----

  override render() {
    const { t, file, choice, look, told } = this;
    return html`<div class="stack">
      ${choice?.more ? this.renderPack(choice) : this.renderPlain()}
      ${told ? html`<mh-note icon="check" tone="ok" role="status">${told.said}</mh-note>` : nothing}
      ${look.role === 'use' ? nothing : this.asking === 'remove' ? this.renderRemoving()
        : html`<mh-button class="remove" variant="text" block @click=${() => { [this.asking, this.withFiles] = ['remove', false]; void this.focusOn('.remove-no'); }}><mh-icon name="delete"></mh-icon>${t(this.came(file) ? 'pack.remove' : 'share.remove')}</mh-button>`}
    </div>`;
  }

  /** A theme by itself. */
  private renderPlain() {
    const { t, file } = this;
    const shared = withoutAssets(file);
    const code = toShareCode(shared);
    const places = themeAssetPlaces(file);
    const [left, named] = [[...places.keys()], [...places].filter(([, { css }]) => css).map(([name]) => name)];
    return html`<p class="line">${t('share.lead')}</p>
      ${[...this.warningsOf(this.choice?.parts ?? []).values()].flat().map(noteOf)}
      <section><h3>${t('share.code')}</h3><p class="code">${code}</p></section>
      ${this.renderLeft(left)}
      ${named.length > 0 ? html`<mh-note icon="code">${t('share.filesNamed', { names: named.join(', ') })}</mh-note>` : nothing}
      ${themeFollows(file.id, this.live) ? html`<mh-note icon="info">${t('follow.share')}</mh-note>` : nothing}
      <div class="actions">
        <mh-button block @click=${() => { void this.copy(code); }}><mh-icon name="content_copy"></mh-icon>${t('share.copy')}</mh-button>
        <mh-button variant="tonal" block @click=${() => this.download(toFileText(shared))}><mh-icon name="download"></mh-icon>${t('share.file')}</mh-button>
      </div>
      ${this.renderHouseCss()}
      ${left.length > 0 ? nothing : this.renderSend(code)}`;
  }

  private renderLeft(names: readonly string[]) {
    return names.length > 0 ? html`<mh-note icon="info">${this.t('share.filesLeft', { names: names.join(', ') })}</mh-note>` : nothing;
  }

  /** A theme with all that belongs to it. */
  private renderPack({ parts, starters, onTiles }: Choice) {
    const { t, way, made, busy, bare, tilesToo } = this;
    const off = busy || made === null || made.out.over !== null;
    const warnings = this.warningsOf(parts);
    return html`<mh-choice-group label=${t('pack.out.as')} .value=${way} .options=${[{ id: 'code', label: t('pack.out.asCode') }, { id: 'file', label: t('pack.out.asFile') }]}
        @change=${(e: CustomEvent<{ value: As }>) => { e.stopPropagation(); this.as = e.detail.value; }}></mh-choice-group>
      <section><h3 id="inside">${t('pack.out.inside')}</h3>
        <ul class="parts" role="list" aria-labelledby="inside">${repeat(parts, ({ id }) => id, (part) => this.renderPart(part, warnings.get(part.id) ?? []))}</ul>
        ${starters.length > 0 ? html`<p class="line">${t(starters.length === 1 ? 'pack.out.starter' : 'pack.out.starters', { names: listed(starters.map((id) => this.starterName(id)), t) })}</p>` : nothing}</section>
      ${onTiles ? this.renderOption(t('pack.out.perTile'), '', tilesToo, () => { this.tilesToo = !tilesToo; }) : nothing}
      ${parts.some(({ kind }) => kind === 'template') ? this.renderOption(t('pack.out.comments'), t('pack.out.commentsHelp'), bare, () => { this.bare = !bare; }) : nothing}
      <mh-note icon="shield">${t('pack.out.never')}</mh-note>
      ${made ? this.renderMade(made) : nothing}
      <div class="actions">${way === 'code'
        ? html`<mh-button block ?busy=${busy} ?disabled=${off} @click=${() => { void this.copy(made!.code); }}>${busy ? nothing : html`<mh-icon name="content_copy"></mh-icon>`}${t('share.copy')}</mh-button>`
        : html`<mh-button block ?busy=${busy} ?disabled=${off} @click=${() => this.download(packText(made!.out.pack))}>${busy ? nothing : html`<mh-icon name="download"></mh-icon>`}${t('pack.out.save')}</mh-button>`}</div>
      ${this.renderHouseCss()}
      ${way === 'code' && made?.as === 'code' ? this.renderGallery(made) : nothing}`;
  }

  private starterName(id: string): string {
    const name = STARTERS.find((starter) => starter.id === id)?.name;
    return name ? this.t(name) : id;
  }

  /** How large it is, what stays behind, and why it cannot be shared. */
  private renderMade({ out, as, code }: Made) {
    const { t, choice } = this;
    const { over, bytes, left } = out;
    const names = (parts: readonly OutPart[]): string => parts.map(({ name }) => name || t('pack.in.noName')).join(', ');
    // a file can hold what a code cannot, but not what is not here or cannot be read
    const [templates, files] = [left.filter((part) => !isOfFiles(part)), left.filter(isOfFiles)];
    const there = new Set(choice!.parts.filter(isOfFiles).flatMap((part) => part.files!));
    const lost = [...this.named].filter((name) => !there.has(name));
    if (as === 'file') lost.push(...files.flatMap((part) => part.files!));
    const nameOnly = out.pack.files.flatMap(({ name }) => (out.pack.bytes.has(name) ? [] : [name]));
    return html`${code ? html`<section><h3 id="code">${t('share.code')}</h3><p class="code long" tabindex="0" role="group" aria-labelledby="code">${code}</p></section>` : nothing}
      <p class="line" role="status">${as === 'code' ? t('pack.out.codeSize', { count: bytes }) : t('pack.out.size', { size: fileSize(bytes, t) })}</p>
      ${over ? html`<mh-note icon="error" tone="error">${t('pack.out.tooBig', { size: fileSize(over.bytes, t), limit: fileSize(over.limit, t) })}</mh-note>` : nothing}
      ${as === 'code' && files.length > 0 ? html`<mh-note icon="info">${t('pack.out.left', { names: names(files) })}</mh-note>` : nothing}
      ${nameOnly.length > 0 ? html`<mh-note icon="info">${t('pack.out.nameOnly', { names: nameOnly.join(', ') })}</mh-note>` : nothing}
      ${templates.length > 0 ? html`<mh-note icon="info">${t('pack.out.leftTemplates', { limit: PACK_LIMITS.templates, names: names(templates) })}</mh-note>` : nothing}
      ${this.renderLeft(lost)}`;
  }

  private renderOption(label: string, help: string, on: boolean, toggle: () => void) {
    return html`<button class="row check" role="checkbox" aria-checked=${on ? 'true' : 'false'} @click=${toggle}>
      <mh-icon name=${on ? 'check_box' : 'check_box_outline_blank'} ?filled=${on}></mh-icon><span class="label">${label}${help ? html` <small>${help}</small>` : nothing}</span></button>`;
  }

  // ----- one part -----

  private renderPart(part: OutPart, warnings: readonly string[]) {
    const { t, opened } = this;
    const { id, kind, text } = part;
    const [on, open] = [this.isOn(part), opened.has(id)];
    const { title, about } = this.wordsOf(part, on);
    const photo = kind === 'photo' ? this.fileOf(part) : undefined;
    const large = photo && !this.safe ? this.files!.source.address(photo.id, 'whole') : null;
    const show = text ? t(open ? 'pack.out.hideText' : kind === 'look' ? 'pack.out.showCss' : 'pack.out.showText') : large ? t('pack.out.larger') : null;
    return html`<li class="part"><div class="head">
        <button class="tick" role="checkbox" aria-checked=${on ? 'true' : 'false'} ?disabled=${!this.can(part)} @click=${() => { this.chosen = new Map([...this.chosen, [id, !on]]); }}>
          <mh-icon class="box" name=${on ? 'check_box' : 'check_box_outline_blank'} ?filled=${on}></mh-icon>
          <span class="thumb ${kind}" aria-hidden="true">${photo ? html`<mh-file-thumb .info=${photo} .files=${this.files} ?off=${this.safe}></mh-file-thumb>` : html`<mh-icon name=${PART_ICONS[kind]}></mh-icon>`}</span>
          <span class="label">${title}${about ? html` <small>${about}</small>` : nothing}</span></button>
        ${show === null ? nothing : html`<mh-button variant="text" expanded=${open ? 'true' : 'false'} @click=${() => { this.toggle(id); }}>${show}</mh-button>`}</div>
      ${open && text ? html`<pre tabindex="0" role="group" aria-label=${title}>${marked(text, part.found.filter(({ where }) => where !== 'file'))}</pre>` : nothing}
      ${open && large ? html`<div class="large"><mh-photo .src=${large} fit="contain"></mh-photo></div>` : nothing}
      ${warnings.map(noteOf)}</li>`;
  }

  private toggle(id: string): void {
    const opened = new Set(this.opened);
    if (!opened.delete(id)) opened.add(id);
    this.opened = opened;
  }

  private fileOf({ files = [] }: OutPart): SeenFile | undefined {
    return this.files?.source.view().files.find(({ name, aliases }) => name === files[0] || aliases.includes(files[0]!));
  }

  /** What a part is called, and what else there is to say of it. */
  private wordsOf({ kind, name, bytes, text, for: kinds = [], slots = [], files = [] }: OutPart, on: boolean): { title: string; about: string } {
    const { t } = this;
    const size = fileSize(bytes, t);
    const asks = slots.length > 0 ? [t(slots.length === 1 ? 'pack.out.asks' : 'pack.out.asksMany', { count: slots.length, names: slots.join(', ') })] : [];
    const said = (title: string, ...about: string[]): { title: string; about: string } => ({ title, about: about.join(' · ') });
    switch (kind) {
      case 'look': return text === undefined ? said(t('pack.out.lookPlain')) : said(t('pack.out.look'), t('pack.out.css', { size }));
      case 'live': {
        const count = liveCount(this.choice!.source.live);
        return said(t('pack.out.live'), t(count === 1 ? 'pack.out.liveCountOne' : 'pack.out.liveCount', { count }), ...asks);
      }
      case 'template': return said(t('pack.out.template', { name: name || t('pack.in.noName') }), ...(kinds.length > 0 ? [t('pack.out.for', { kinds: this.kindsOf(kinds as ForKind[]) })] : []), ...asks);
      case 'icons': return said(t(files.length === 1 ? 'pack.out.iconsOne' : 'pack.out.icons', { count: files.length, size }));
      case 'font': return said(t('pack.out.font', { name, size }));
      case 'photo': return said(t('pack.out.photo', { name, size }), ...(on ? [] : [t('pack.out.photoLook')]));
    }
  }

  private kindsOf(kinds: readonly ForKind[]): string {
    const { t } = this;
    return listed(kinds.includes('any') ? [within(t('templateKinds.all'))] : kinds.map((kind) => t(`pack.kinds.${kind as Exclude<ForKind, 'any'>}`)), t);
  }

  /** What of the names in a part is with others in the end: what does not go along needs no warning, but the name of a file or of the theme does, also when the rest of it stays. */
  private goesAlong(part: OutPart): FoundAt[] {
    if (this.isOn(part) || (isOfFiles(part) && part.files!.some((name) => this.named.has(name)))) return part.found;
    return part.kind === 'look' ? part.found.filter(({ where }) => where === 'file') : [];
  }

  /** The warnings about names of this house by the part they stand at: one for each name, at the first part that has it, with every place it is in. */
  private warningsOf(parts: readonly OutPart[]): Map<string, string[]> {
    const names = new Map<string, { at: string; places: { part: OutPart; found: FoundAt }[] }>();
    for (const part of parts) for (const found of this.goesAlong(part)) {
      const key = `${found.what} ${found.name}`;
      const known = names.get(key) ?? { at: part.id, places: [] };
      names.set(key, known);
      if (!known.places.some((one) => one.part === part && one.found.where === found.where && one.found.file === found.file)) known.places.push({ part, found });
    }
    const warnings = new Map<string, string[]>();
    for (const { at, places } of names.values()) warnings.set(at, [...(warnings.get(at) ?? []), this.warningOf(places)]);
    return warnings;
  }

  private warningOf(places: readonly { part: OutPart; found: FoundAt }[]): string {
    const { t } = this;
    const { where, name, what: kind, file = '' } = places[0]!.found;
    const what = t(`pack.what.${kind}`);
    if (places.length === 1) return t(`pack.out.names.${where}`, { name, what, file });
    // the comment and the text of the same part are one place
    const said = places.map(({ part, found }) => {
      if (found.where === 'file') return t('pack.out.at.file', { file: found.file ?? '' });
      if (part.kind === 'look') return t('pack.out.at.css');
      if (part.kind === 'live') return t('pack.out.at.live');
      const both = places.some((other) => other.part === part && other.found.where !== 'file' && other.found.where !== found.where);
      return t(`pack.out.at.${both ? 'both' : found.where}`, { part: within(this.wordsOf(part, true).title) });
    });
    const more = places.some(({ found }) => found.where === 'comment');
    return t(more ? 'pack.out.names.manyComment' : 'pack.out.names.many', { name, what, places: listed([...new Set(said)], t) });
  }

  // ----- taking it away -----

  /** What came along with a theme from a package; null for any other theme, and where the app cannot take a package away. */
  private came({ id }: ThemeFile): ThemeTemplates | null {
    const line = this.packs && own(this.doc?.themes, id);
    return line && line.items.length + line.files.length > 0 ? line : null;
  }

  private renderRemoving() {
    const { t, file, withFiles } = this;
    const pack = this.came(file) ? this.packLeaving(file) : null;
    const files = pack?.files ?? this.ownFiles(file);
    const ask = !pack ? t('share.removeAsk') : t(pack.templates === 0 ? 'pack.removeAskNone' : pack.templates === 1 ? 'pack.removeAskOne' : 'pack.removeAsk', { templates: pack.templates });
    const also = !pack ? t('share.removeFiles', { names: files.join(', ') }) : t(files.length === 1 ? 'pack.removeFilesOne' : 'pack.removeFiles', { count: files.length });
    const yes = (): void => {
      if (pack) this.emit('pack-remove', { id: file.id, files: withFiles ? files : [] } satisfies PackRemove);
      else this.emit('look-remove', { id: file.id, ...(withFiles && files.length > 0 ? { files } : {}) });
    };
    return html`<mh-note icon="warning" tone="error">${ask}</mh-note>
      ${files.length > 0 ? this.renderOption(also, '', withFiles, () => { this.withFiles = !withFiles; }) : nothing}
      <div class="actions"><mh-button variant="danger" block @click=${yes}><mh-icon name="delete"></mh-icon>${t('share.removeYes')}</mh-button>
      <mh-button class="remove-no" variant="text" block @click=${() => { this.asking = null; void this.focusOn('.remove'); }}>${t('section.dialog.cancel')}</mh-button></div>`;
  }

  /** Every file with where it is used, for whoever may throw them away; none where nobody knows. */
  private usesOfFiles(more: readonly FoundUse[] = []): { file: SeenFile; uses: readonly FileUse[] }[] {
    const { files, used } = this;
    if (!files || used === null || files.source.why() !== null || !files.source.mayChange()) return [];
    const list = files.source.view().files;
    const { byName } = usesOf(list, [...used(), ...more]);
    return list.map((file) => ({ file, uses: byName.get(file.name) ?? [] }));
  }

  /** The files that go unused without this theme. */
  private ownFiles(theme: ThemeFile): string[] {
    return this.usesOfFiles().filter(({ uses }) => uses.length > 0 && uses.every(({ what, id }) => what === 'theme' && id === theme.id)).map(({ file: { name } }) => name);
  }

  /** What goes with a package: how many templates that nothing else has, and the files of it that nothing else has either. */
  private packLeaving({ id: theme }: ThemeFile): { templates: number; files: string[] } {
    const doc = this.doc!;
    const { items, files } = packageOf(doc, theme, this.packs!.tiles() ?? new Map());
    const gone = new Set(items.map(({ id }) => id));
    const goes = ({ what, id }: FileUse): boolean => (what === 'theme' && id === theme) || (what === 'template' && gone.has(id));
    const came = ({ name, aliases }: SeenFile): boolean => files.includes(name) || aliases.some((alias) => files.includes(alias));
    return { templates: gone.size, files: this.usesOfFiles(templateFileUses(doc.items, () => '', this.t)).filter(({ file, uses }) => came(file) && uses.every(goes)).map(({ file: { name } }) => name) };
  }

  // ----- its CSS -----

  /**
   * "Als CSS van het huis bewaren": CSS that counts as someone else's (written on a page away from home, or taken in) is
   * used in full on every screen only after a yes at home, on a device that may edit.
   */
  private renderHouseCss() {
    const { t, file, look } = this;
    const text = file.css?.text ?? '';
    if (look.role !== 'edit' || look.cssFrom?.[file.id] !== 'other' || text.trim() === '') return nothing;
    if (this.away) return html`<mh-note icon="home">${t('share.cssHouseAtHome')}</mh-note>`;
    const fake = this.asking === 'css' && this.fakesAlarm(file, text);
    return html`<mh-note icon="code">${t('share.cssOther')}</mh-note>
      ${this.asking === 'css'
        ? html`<div class="stack" role="group" aria-labelledby=${fake ? 'css-fake css-ask' : 'css-ask'}>
          ${fake ? html`<mh-note id="css-fake" icon="warning">${t('css.fake')}</mh-note>` : nothing}
          <mh-note id="css-ask" icon="home">${t('share.cssHouseAsk')}</mh-note>
          <div class="actions"><mh-button block @click=${() => this.keepAsHouseCss()}>${t('share.cssHouseYes')}</mh-button>
          <mh-button class="css-no" variant="text" block @click=${() => { this.asking = null; void this.focusOn('.css-house'); }}>${t('section.dialog.cancel')}</mh-button></div></div>`
        : html`<mh-button class="css-house" variant="tonal" block @click=${() => { this.asking = 'css'; this.told = null; void this.focusOn('.css-no'); }}><mh-icon name="home"></mh-icon>${t('share.cssHouse')}</mh-button>`}`;
  }

  /**
   * Whether plain tiles would look like an alarm on a screen of the house: in its colour, and in that of this device when
   * it has one of its own; in light or in dark, since the screens can be either.
   */
  private fakesAlarm(file: ThemeFile, text: string): boolean {
    const { device, house } = this.look;
    const chosen = [house?.seed ?? null, ...(device.followStyle ? [] : [device.seed])];
    const seeds = new Set(chosen.map((seed) => shownSeed(file, seed) ?? rustigExpressive.color.defaultSeed));
    const pictures = picturesOf(this.files?.source.view().files ?? []);
    return [...seeds].some((seed) => (['light', 'dark'] as const).some((mode) => looksOnPage(styleOf(file), mode).some((style) => cssFakesAlarm(text, computeLook(style, { seed, mode, density: 'comfortable' }, false), file.css?.version, pictures))));
  }

  /** The yes: the question is gone after it, with the button that had the focus. */
  private keepAsHouseCss(): void {
    this.emit('look-house-css', { id: this.file.id });
    this.asking = null;
    this.told = { said: this.t('share.cssHouseDone'), out: false };
    void this.focusOn();
  }

  /** The focus on what took the place of the button that had it; without one on the window, which says its title. */
  private async focusOn(selector?: string): Promise<void> {
    await this.updateComplete;
    const found = selector ? this.renderRoot.querySelector<LitElement>(selector) : null;
    await found?.updateComplete;
    found?.focus();
    this.closest('mh-sheet')?.keepFocus();
  }

  // ----- the gallery, a copy and a file -----

  /**
   * "Insturen bij de galerij": only for a theme made in this house, never a built-in style or one taken in from someone
   * else (no one sends in a theme of another under their own name), and not on a device that may only use. Nor for one
   * that names files which stay in this house.
   */
  private get maySend(): boolean {
    const { file, look } = this;
    return look.role !== 'use' && !BUILT_IN.some((built) => built.id === file.id) && !isOfOther(file, look);
  }

  private renderSend(code: string) {
    const { t } = this;
    if (!this.maySend) return nothing;
    const form = galleryForm(themeName(this.file, t), code);
    if (form.kind === 'too-big') return html`<mh-note icon="info">${t('gallery.tooBig')}</mh-note>`;
    // a long code goes on the clipboard; where the browser has none (an address without https) it is copied above by hand
    const clipboard = typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function';
    const copy = form.kind === 'name-only' && clipboard ? () => { void this.copy(code, 'gallery.copied'); } : null;
    const lead = form.kind === 'filled' ? 'gallery.sendLead' : clipboard ? 'gallery.sendLeadLong' : 'gallery.sendLeadManual';
    return html`<div class="gallery">
      ${galleryLink(form.url, t('gallery.send'), t, copy)}
      <p>${t(lead)}</p>
    </div>`;
  }

  /** The gallery holds no photos and no letters, not even their names, and nobody sends in a template of somebody else. */
  private renderGallery({ out, code }: Made) {
    const { t, choice } = this;
    if (!this.maySend) return nothing;
    if (out.pack.files.some(({ kind }) => kind !== 'icon')) return html`<mh-note icon="info">${t('pack.out.galleryFiles')}</mh-note>`;
    const theirs = choice!.parts.filter((part) => choice!.ofOther.has(part.id) && this.isOn(part));
    if (theirs.length > 0) return html`<mh-note icon="info">${t('pack.out.galleryOther', { names: theirs.map(({ name }) => name || t('pack.in.noName')).join(', ') })}</mh-note>`;
    return out.over ? html`<mh-note icon="info">${t('gallery.tooBig')}</mh-note>` : this.renderSend(code);
  }

  /** The code on the clipboard; where the browser has no clipboard (an address without https) the code is selected to copy by hand. */
  private async copy(code: string, told: MessageKey = 'share.copied'): Promise<void> {
    const { turn } = this;
    try {
      await navigator.clipboard.writeText(code);
      if (turn === this.turn) this.told = { said: this.t(told), out: true };
    } catch {
      const text = this.shadowRoot?.querySelector('.code');
      const range = document.createRange();
      if (text) {
        range.selectNodeContents(text);
        window.getSelection()?.removeAllRanges();
        window.getSelection()?.addRange(range);
      }
    }
  }

  private download(text: string): void {
    const name = fileNameOf(themeName(this.file, this.t));
    saveAs(name, new Blob([text], { type: 'application/json' }));
    this.told = { said: this.t('share.saved', { file: name }), out: true };
  }
}

/** A text as it is, with the names of the house in it marked. */
function marked(text: string, found: readonly FoundAt[]): (string | TemplateResult)[] {
  let at = 0;
  const pieces = found.flatMap(({ from, to }) => {
    const piece = [text.slice(at, from), html`<mark>${text.slice(from, to)}</mark>`];
    at = to;
    return piece;
  });
  return [...pieces, text.slice(at)];
}

if (!customElements.get('mh-share-panel')) customElements.define('mh-share-panel', MhSharePanel);

declare global {
  interface HTMLElementTagNameMap { 'mh-share-panel': MhSharePanel }
}
