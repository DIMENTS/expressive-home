import { css, html, nothing, type ReactiveControllerHost, type TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import { createFileLookup } from '../../files/resolve';
import type { SeenFile } from '../../files/types';
import type { Translate } from '../../i18n';
import { NAMED_ASSETS, type CssAssets } from '../../theme/css/sanitize';
import { ownFamily } from '../../theme/letters';
import type { FilesContext } from '../app/context';
import { pickFile } from './pick-file';
import '../parts/button';

// What every place to write own CSS in has: the field, what is said of what stands in it, and the names it can use.

/** What was typed counts after this pause, so that not everything is drawn again at every key. */
const PAUSE_MS = 300;

/** The files of the house, for CSS that names them, as the dashboard shows them; `whole` hears of every photo that lies there in full. */
export function cssAssets(files: FilesContext | undefined, whole: (photo: SeenFile) => void = () => {}): CssAssets {
  const source = files?.source;
  // as long as nobody knows what there is, nothing is missing
  if (source?.why() === 'wait') return NAMED_ASSETS;
  // the safe look shows none of them, and they are there all the same
  const find = source && createFileLookup(source);
  return {
    picture: (name, size) => {
      const file = find?.(name, 'photo') ?? find?.(name, 'icon');
      if (!file || (size === 'small' && file.info.noTile)) return null;
      if (size === 'whole' && file.info.kind === 'photo') whole(file.info);
      return `asset:${name}`;
    },
    letter: (name) => (find?.(name, 'font') ? ownFamily(name) : null),
  };
}

/** Behind this comes the name of a font. */
const IN_FONTS = /(?:^|[\s{;])font-family\s*:[^{};]*$/i;

/** What becomes of what was typed. `apart`: it is a step to undo by itself, whatever was typed before and after it. */
type Count = (text: string, apart: boolean) => void;

/** A text area for own CSS in the element that draws it. */
export class CssField {
  /** What stands in it, also when that does not count yet. */
  text = '';
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** The text area once somebody was in it: without that there is no place to put something. */
  private entered: HTMLTextAreaElement | null = null;

  constructor(private readonly host: ReactiveControllerHost & HTMLElement, private readonly count: Count) {}

  /** Something was typed that does not count yet. */
  get waits(): boolean { return this.timer !== null; }

  type(text: string): void {
    this.drop();
    this.text = text;
    this.timer = setTimeout(() => this.flush(), PAUSE_MS);
    this.host.requestUpdate();
  }

  /** What was typed counts from now on, without waiting for the pause. */
  flush(): void {
    if (this.timer === null) return;
    this.drop();
    this.count(this.text, false);
    this.host.requestUpdate();
  }

  /** What was typed and does not count yet never will. */
  drop(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  /** Puts an empty rule for a part at the end. */
  addRule(name: string): void {
    const before = this.text.trimEnd();
    this.type(`${before}${before ? '\n\n' : ''}::part(${name}) {\n  \n}\n`);
  }

  /** A picture or a letter out of the files, where the cursor is; the focus goes on behind it. `same`: it is still about the text it was asked for. */
  async addFile(kind: 'picture' | 'font', same: () => boolean): Promise<void> {
    const { host } = this;
    const ref = await pickFile(host, kind);
    const area = host.shadowRoot?.querySelector<HTMLTextAreaElement>('textarea.css');
    // the field is gone, or it is about something else by now
    if (ref === null || !host.isConnected || !area || area.readOnly || !same()) return;
    this.flush();
    const text = area.value;
    const [from, to] = area === this.entered ? [area.selectionStart, area.selectionEnd] : [text.length, text.length];
    const before = text.slice(0, from);
    const added = kind === 'picture' ? `url("${ref}")` : IN_FONTS.test(before) ? `"${ref}"` : `font-family: "${ref}";`;
    this.text = `${before}${added}${text.slice(to)}`;
    this.count(this.text, true);
    host.requestUpdate();
    await host.updateComplete;
    // once the other window is closed, which gives the focus back as well
    requestAnimationFrame(() => {
      area.focus();
      area.setSelectionRange(from + added.length, from + added.length);
    });
  }

  render(t: Translate, readOnly: boolean): TemplateResult {
    return html`<textarea class="css" rows="14" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label=${t('css.label')} .value=${live(this.text)} ?readonly=${readOnly}
        @focus=${(e: Event) => { this.entered = e.target as HTMLTextAreaElement; }} @input=${(e: Event) => { e.stopPropagation(); if (!readOnly) this.type((e.target as HTMLTextAreaElement).value); }}></textarea>`;
  }
}

/** What of the CSS does not work, and what else there is to know of it; when that is nothing, that all of it is used. */
export const cssMessages = (said: readonly string[], t: Translate): TemplateResult =>
  html`<ul class="messages" aria-live="polite">${said.length === 0 ? html`<li>${t('css.none')}</li>` : said.map((text) => html`<li>${text}</li>`)}</ul>`;

/** Names that CSS can use, each with what it is and a button that puts a rule for it in the text; without `add` they are only there to read. */
export const cssNames = (names: readonly { name: string; words: string }[], t: Translate, add: ((name: string) => void) | null, off = false): TemplateResult =>
  html`<ul class="rows">${names.map(({ name, words }) => html`<li class="row"><span class="label"><span>${words}</span><code>${name}</code></span>
      ${add === null ? nothing : html`<mh-button variant="text" small label=${t('css.insertName', { name })} ?disabled=${off} @click=${() => add(name)}>${t('css.insert')}</mh-button>`}</li>`)}</ul>`;

/** On top of those of a panel, whose rows the names are. */
export const cssFieldStyles = css`
  .css {
    box-sizing: border-box; width: 100%; resize: vertical; border: none; border-radius: var(--field-radius); padding: var(--space-12) var(--space-14);
    background: var(--field-bg); color: var(--field-fg); font-family: var(--share-code-font); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line);
  }
  .css:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
  .css:read-only { color: var(--c-on-surface-variant); }
  ul { list-style: none; margin: 0; padding: 0; }
  ul.rows { grid-template-columns: minmax(0, 1fr); }
  .row { flex-wrap: wrap; }
  .row .label { min-width: 0; }
  .row .label code { display: block; font-family: var(--share-code-font); font-size: var(--type-label-s-size); line-height: var(--type-label-s-line); font-weight: var(--weight-regular); color: var(--c-on-surface-variant); overflow-wrap: anywhere; hyphens: none; }
  .messages { display: grid; gap: var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
`;
