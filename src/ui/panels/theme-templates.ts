import { html, nothing } from 'lit';
import type { Translate } from '../../i18n';
import type { TemplateLibrary } from '../../templates/source';
import type { TemplateKind } from '../../templates/types';
import type { ThemeFile } from '../../theme/look';
import type { Slots } from '../../value-text/types';
import type { FilesContext, UiContext } from '../app/context';
import { themeName } from '../model/look-view';
import '../parts/icon';
import './template-kinds';
import { templatesRow } from './templates-library';
import type { PanelLook } from './theme-panel';

// The pages of the theme panel about templates: the library, and behind it what the theme draws each kind of tile with.

/** What the app gives them. Another object each time something of it is another, the library included. */
export interface PanelTemplates {
  library: TemplateLibrary;
  ctx: UiContext;
  /** On how many tiles each template is, and the kinds of the tiles there are; asked once their page is open. */
  uses(): ReadonlyMap<string, number> | null;
  used(): ReadonlySet<TemplateKind>;
  /** The devices that each theme means in this house, by its id; absent where nobody can keep them. */
  slots?: Readonly<Record<string, Slots>>;
  /** Whether the CSS of a template of somebody else may do everything on this device. */
  cssAllowed?(id: string, css: string): boolean;
  /** There is an editor that opens a template. */
  editor?: boolean;
}

/** The panel around them; `base` is the theme that is chosen in it, `seed` the base colour, `full` whether there is no room for another theme. */
interface TemplatesPanel {
  readonly t: Translate; readonly look: PanelLook; readonly base: ThemeFile; readonly seed: string; readonly full: boolean; readonly safe: boolean;
  readonly files: FilesContext | undefined; readonly templates: PanelTemplates | undefined;
  /** The kind of tile whose choices the panel was opened at. */
  readonly at: TemplateKind | null;
  show(page: TemplatesPage): void;
}
export type TemplatesPage = 'templates' | 'kinds';

const pageRow = (page: TemplatesPage, about: string, panel: TemplatesPanel) =>
  html`<button class=${`row page-row hit ${page}-open`} slot=${page === 'kinds' ? page : nothing} @click=${() => { panel.show(page); }}><mh-icon name=${page === 'kinds' ? 'category' : 'view_quilt'}></mh-icon>
    <span class="label">${panel.t(page === 'kinds' ? 'templateKinds.title' : 'templates.title')}<small>${about}</small></span><mh-icon name="chevron_right"></mh-icon></button>`;

/** The row in the panel that leads to them; nothing where there are none. */
export function templatesEntry(panel: TemplatesPanel) {
  const about = templatesRow(panel.templates?.library, panel.look.role === 'use', panel.t);
  return about === null ? nothing : pageRow('templates', about, panel);
}

export function templatesPage(page: TemplatesPage, panel: TemplatesPanel) {
  const { t, look, base, seed, full, safe, files, templates } = panel;
  if (!templates || look.role === 'use') return nothing;
  const { library, ctx, slots, cssAllowed, editor } = templates;
  return page === 'templates'
    ? html`<mh-templates .t=${t} .library=${library} .uses=${templates.uses()} .files=${files} .cssAllowed=${cssAllowed} ?editor=${editor} ?safe=${safe}>${pageRow('kinds', themeName(base, t), panel)}</mh-templates>`
    : html`<mh-template-kinds .ctx=${ctx} .library=${library} .file=${base} .used=${templates.used()} .slots=${slots && (slots[base.id] ?? {})} .at=${panel.at}
      seed=${seed} .names=${look.themes.map((file) => themeName(file, t))} ?full=${full}></mh-template-kinds>`;
}
