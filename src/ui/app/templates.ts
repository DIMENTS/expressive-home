import type { Device } from '../../homey/types';
import type { LayoutEdit } from '../../layout/edit';
import type { HubLayout } from '../../layout/types';
import { allowTemplateCss, allowedTemplateCss, createLocalTemplates, type SimpleStorage } from '../../storage/templates-store';
import { readTemplate } from '../../templates/check';
import { chooseTemplate, templateUses } from '../../templates/choose';
import { createTemplateSheets, partsOf, templateCss } from '../../templates/css';
import { createDemoTemplates } from '../../templates/demo-library';
import { WIDGET_USE } from '../../templates/ids';
import { usedByTiles, works } from '../../templates/library';
import { createPreparer } from '../../templates/prepare';
import { createTemplateRoom } from '../../templates/room';
import type { TemplateLibrary, TemplatesContext } from '../../templates/source';
import type { PreparedTemplate, TemplateEntry, TemplateKinds, TemplateOp } from '../../templates/types';
import { VALUE_LAYERS } from '../../theme/look';
import { computeLook, overPhoto, type Style } from '../../theme/styles';
import { assetsIn, picturesOf } from '../../theme/theme-assets';
import { coloursKey, fileAt, type Asked, type FileAt } from '../own-css';
import type { Slots } from '../../value-text/types';
import type { FilesContext } from './context';

// What the page does with the templates of the house: what tiles and windows get of them, the CSS that each may have on this
// device, what is being written here, the ones of the example house, and tiles that still name one that is gone.

/** Of what the page shows now: all that decides how a tile is drawn beside the templates themselves. */
export interface TemplatesShown {
  /** The theme that is shown, also one that is only tried out: it chooses for each kind of tile. */
  theme: string;
  /** While it is only tried out: the theme it is made from, whose choices and devices it has. */
  from?: string;
  style: Style;
  /** The base colour that is shown. */
  seed: string;
  /** The safe page, and high contrast on this device: every tile is the plain one. */
  safe: boolean; contrast: boolean;
  /** This device draws sparingly. */
  calm: boolean;
  /** This device may only use the dashboard: it has no say about the CSS of somebody else. */
  useOnly: boolean;
  /** The example house is open. */
  demo: boolean;
  /** The files of the house, for CSS that names them. */
  files?: FilesContext | undefined;
}

/** `withoutTheme` and `looksChanged`: only where the page keeps them itself; the hub does by itself what they are for. */
type Library = TemplateLibrary & { withoutTheme?(id: string): void; looksChanged?(): void };

export interface TemplatesDeps {
  library: Library;
  storage: SimpleStorage;
  layout(): HubLayout;
  /** The theme that a dashboard shows when it is open. */
  themeOf(dashboardId: string): string | null;
  getDevice(id: string): Device | undefined;
  /** Whether a picture came in on this page (`picturesHere`), for CSS that cuts with it. */
  here?(address: string): boolean;
  /** Something of it changed: the page asks for what tiles get now (`show`), and draws. */
  changed(): void;
}

/** `pasted`: it is a text of somebody else. */
export interface TemplateDraft { id: string; text: string; pasted?: boolean }

/** The CSS of a template as it is drawn now: for which text and circumstances, and with where every file was that it asked for. */
interface Written { of: string; css: string; files: readonly (FileAt & Asked)[] }

/** What was read of a library, by the number of each text. */
const createKept = () => ({ prepare: createPreparer(), sheets: createTemplateSheets(), written: new Map<string, Written>() });

/** The CSS of each template that was looked at: while one is being written every tile asks for it. */
const styles = new WeakMap<TemplateEntry, string>();
function cssOf(entry: TemplateEntry): string {
  const css = styles.get(entry) ?? readTemplate(entry.text).draft?.css ?? '';
  styles.set(entry, css);
  return css;
}

/** The places of a template in which a light can be, and its CSS; read once for each text. */
const lights = new WeakMap<TemplateEntry, { slots: readonly string[]; css: string }>();
function lightsOf(entry: TemplateEntry): { slots: readonly string[]; css: string } {
  const known = lights.get(entry);
  if (known) return known;
  const { draft } = readTemplate(entry.text);
  const slots = (draft?.slots ?? []).flatMap(({ name, kinds }) => (kinds.includes('light') || kinds.includes('any') ? [name] : []));
  const made = { slots, css: draft?.css ?? '' };
  lights.set(entry, made);
  return made;
}

/** What is noted of the example house is gone with it. */
function passing(storage: SimpleStorage): SimpleStorage {
  const own = new Map<string, string | null>();
  return {
    getItem: (key) => (own.has(key) ? own.get(key)! : storage.getItem(key)),
    setItem: (key, value) => { own.set(key, value); },
    removeItem: (key) => { own.set(key, null); },
  };
}

/** A library with what this page read and saw in it. */
function follow(library: Library, notes: SimpleStorage, changed: () => void) {
  const seen = new Set<string>();
  let known = 0;
  let kept = createKept();
  const look = (): void => {
    const { revision, items } = library.list();
    if (revision < known) {
      // of another house, or one that began anew: what was there before says nothing of it, and a number can be of another text
      seen.clear();
      kept = createKept();
    }
    known = revision;
    if (library.why() === null) for (const { id } of items) seen.add(id);
  };
  look();
  const stop = library.subscribe(() => { look(); changed(); });
  return {
    library, notes, stop,
    get kept() { return kept; },
    /** It was here, and somebody threw it away; what this page never saw can be of a library that it does not have. */
    gone: (id: string): boolean => library.why() === null && seen.has(id) && !library.list().items.some((entry) => entry.id === id),
  };
}

/** The templates of the page. What tiles get comes from `show`; windows get `library`, which is that of the open house. */
export function createTemplates({ library: given, storage, layout, themeOf, getDevice, here, changed }: TemplatesDeps) {
  const listeners = new Set<() => void>();
  const tell = (): void => { for (const listener of [...listeners]) listener(); };
  const hear = (): void => { changed(); tell(); };
  const house = follow(given, storage, hear);
  let demo: ReturnType<typeof follow> | null = null;
  const open = () => demo ?? house;
  const entryOf = (id: string): TemplateEntry | undefined => open().library.list().items.find((entry) => entry.id === id);

  let shown: TemplatesShown;
  let draft: (TemplateDraft & { rev: number }) | null = null;
  let tries = 0;

  // ----- a theme that is made from another -----

  /** What a new theme chose while that is on its way: tiles have it from the first moment. */
  const copied = new Map<string, { from: string; kinds: TemplateKinds }>();

  const kindsOf = (theme: string): TemplateKinds => {
    const { themes } = open().library.list();
    return Object.hasOwn(themes, theme) ? themes[theme]!.kinds : copied.get(theme)?.kinds ?? {};
  };

  /** What the theme that is shown chose, and the devices in its places. */
  function ofShown(): { kinds: TemplateKinds; slots: Slots | undefined } {
    const { theme, from = copied.get(theme)?.from } = shown;
    const { themeSlots = {} } = layout();
    const slots = [theme, from].find((id) => id !== undefined && Object.hasOwn(themeSlots, id));
    return { kinds: kindsOf(shown.from ?? theme), slots: slots === undefined ? undefined : themeSlots[slots] };
  }

  /** What a theme chose for its tiles becomes the choice of this new one as well: the templates stay the very same ones, with whatever they wait for. False when that was not kept. */
  async function copyChoices(theme: string, from: string): Promise<boolean> {
    const kinds = kindsOf(from);
    if (Object.keys(kinds).length === 0) return true;
    copied.set(theme, { from, kinds });
    changed();
    const done = await change([{ kinds: { theme, kinds } }]);
    copied.delete(theme);
    changed();
    return done.ok;
  }

  // ----- its own CSS -----

  const cssAllowed = (id: string, css: string): boolean => allowedTemplateCss(open().notes, id, css);
  /** Whether this CSS was made by somebody else and not allowed here: then a copy of it is not of this device either. */
  const ofOthers = (css: string): boolean => open().library.list().items.some((entry) => entry.from === 'other' && cssOf(entry) === css && !cssAllowed(entry.id, css));

  /**
   * What the CSS of a template may do on this device now, and all that its sheet hangs on beside where its files are: not the
   * number of its text. While one is written every letter is another text, and another sheet has the page work out every tile with it anew.
   */
  function dressOf({ id, rev, template }: PreparedTemplate): { wide: boolean; key: string } {
    const { css } = template;
    const { style, seed, calm, useOnly, files } = shown;
    const written = draft?.id === id && draft.rev === rev ? draft : null;
    const wide = (!useOnly && cssAllowed(id, css)) || (written ? !written.pasted && !ofOthers(css) : entryOf(id)?.from === 'house');
    const pictures = picturesOf(files?.source.view().files ?? []);
    // what lies behind the page is seen through a block as well
    const named = assetsIn([css, ...VALUE_LAYERS.map((layer) => style.values?.[layer]?.['page-photo'] ?? '')].join(' '));
    return { wide, key: JSON.stringify([id, css, [...partsOf(template)], wide, calm, coloursKey(style, seed, 'light'), named.map(pictures)]) };
  }

  const fileNow = (asked: Asked): FileAt => fileAt({ ...(shown.files ? { files: shown.files.find } : {}), ...(here ? { here } : {}) }, asked);
  /** Whether a file stands elsewhere now than when the CSS was written. */
  const moved = ({ files }: Written): boolean => files.some((asked) => fileNow(asked).address !== asked.address);

  function write(prepared: PreparedTemplate, { wide, key }: ReturnType<typeof dressOf>): Written {
    const { style, seed, calm, files } = shown;
    const { id, template } = prepared;
    const asked = new Map<string, Written['files'][number]>();
    const { css } = templateCss(template.css, partsOf(template), {
      list: wide ? 'wide' : 'narrow', prefix: id, calm, pictures: picturesOf(files?.source.view().files ?? []),
      // this device shows one of the two now, and the other one tonight
      // and a photo can lie behind any section, where the style can be drawn in another way
      looks: [...new Set([style, overPhoto(style)])].flatMap((drawn) => (['light', 'dark'] as const).map((mode) => computeLook(drawn, { seed, mode, density: 'comfortable' }, false))),
      assets: {
        picture(name, size, cuts) {
          const at = { name, size, cuts, ...fileNow({ name, size, cuts }) };
          asked.set(`${size} ${cuts} ${name}`, at);
          return at.address;
        },
      },
    });
    return { of: key, css, files: [...asked.values()] };
  }

  function sheet(prepared: PreparedTemplate): CSSStyleSheet | null {
    if (prepared.template.css.trim() === '') return null;
    const { kept: { written, sheets } } = open();
    const dress = dressOf(prepared);
    let now = written.get(prepared.id);
    if (now?.of !== dress.key || moved(now)) {
      now = write(prepared, dress);
      written.set(prepared.id, now);
    }
    return sheets.of(JSON.stringify([now.of, now.files.map(({ address }) => address)]), now.css);
  }

  // ----- what tiles get -----

  let context: TemplatesContext = {
    version: 0,
    choose(spec, device) {
      const { library, kept } = open();
      const { theme, safe, contrast } = shown;
      const doc = library.list();
      const { kinds, slots } = ofShown();
      return chooseTemplate(spec, device, {
        doc: { ...doc, themes: { [theme]: { kinds, items: [], files: [] } } }, theme, ...(slots ? { themeSlots: { [theme]: slots } } : {}), prepare: kept.prepare, getDevice, writtenHere: library.writtenHere, safe, contrast, ...(draft ? { preview: draft } : {}),
      });
    },
    sheet,
    room: createTemplateRoom(),
  };
  /** What `context` was given for: what holds for every tile, and by its id how each template was drawn. */
  let last: { all: string; each: ReadonlyMap<string, string> } | null = null;
  let moves = false;

  /** All that a tile of this page can hear of a template: whether it can be drawn, which text of it, and its CSS. */
  function standOf(id: string): { stand: string; css: string } {
    const { library, kept: { prepare, written } } = open();
    const entry = entryOf(id);
    const text = draft?.id === id ? draft : entry;
    if (!text) return { stand: 'gone', css: '' };
    if (text === entry && !works(entry) && !library.writtenHere(id, entry.text)) return { stand: `waits ${entry.rev}`, css: '' };
    const prepared = prepare.of(text);
    const { css } = prepared?.template ?? { css: '' };
    if (!prepared || css.trim() === '') return { stand: `${text.rev} ${entry?.from}`, css: '' };
    const { key } = dressOf(prepared);
    return { stand: `${text.rev} ${key} ${entry?.from}`, css };
  }

  function show(next: TemplatesShown): TemplatesContext {
    shown = next;
    if (next.demo !== (demo !== null)) {
      demo?.stop();
      demo = next.demo ? follow(createDemoTemplates(structuredClone(createLocalTemplates(storage).list()), () => usedByTiles([layout()])), passing(storage), hear) : null;
      tell();
    }
    const { library, kept: { written } } = open();
    const { paused } = library.list();
    const { safe, contrast } = next;
    const { kinds, slots } = ofShown();
    const all = JSON.stringify([demo !== null, safe, contrast, paused, kinds, slots, draft?.rev]);
    const uses = [
      ...Object.values(kinds), ...(draft ? [draft.id] : []),
      ...layout().dashboards.flatMap(({ sections }) => sections ?? []).flatMap(({ tiles }) => tiles.map(({ template }) => template?.use)),
    ];
    const stands = new Map([...new Set(uses)].flatMap((use): [string, ReturnType<typeof standOf>][] => (typeof use === 'string' && !use.startsWith(WIDGET_USE) ? [[use, standOf(use)]] : [])));
    moves = !safe && !contrast && [...stands.values()].some(({ css }) => /animation/i.test(css));
    // written anew by the next tile that is drawn with it; until then there is nothing that can move
    const elsewhere = [...written].filter(([, one]) => moved(one));
    for (const [id] of elsewhere) written.delete(id);
    const each = new Map([...stands].map(([id, { stand }]) => [id, stand]));
    const before = last;
    last = { all, each };
    // a tile that has one from now on draws itself for that
    const other = before !== null && (all !== before.all || elsewhere.some(([id]) => each.has(id)) || [...each].some(([id, stand]) => (before.each.get(id) ?? stand) !== stand));
    if (!other) return context;
    const { preview: _was, ...rest } = context;
    context = { ...rest, version: context.version + 1, ...(draft ? { preview: { id: draft.id, rev: draft.rev } } : {}) };
    return context;
  }

  // ----- what windows get -----

  async function change(ops: readonly TemplateOp[]): ReturnType<TemplateLibrary['change']> {
    const { library, notes } = open();
    // away from home a text waits as that of somebody else: its CSS is this device's own all the same, unless it was taken from one
    const own = library.where() !== 'away' ? [] : ops.flatMap((op) => {
      const css = 'save' in op && !op.save.pasted ? readTemplate(op.save.text).draft?.css ?? '' : '';
      return 'save' in op && css.trim() !== '' && !ofOthers(css) ? [{ id: op.save.id, css }] : [];
    });
    const done = await library.change(ops);
    // an answer that did not come says nothing of what the hub did
    if (own.length > 0 && (done.ok || done.error === 'unreachable')) {
      for (const { id, css } of own) allowTemplateCss(notes, id, css, true);
      changed();
    }
    return done;
  }

  const library: TemplateLibrary = {
    list: () => open().library.list(),
    why: () => open().library.why(),
    where: () => open().library.where(),
    writtenHere: (id, text) => open().library.writtenHere(id, text),
    change,
    subscribe(run) {
      listeners.add(run);
      return () => { listeners.delete(run); };
    },
  };

  return {
    /** What tiles and panels get from now on: another object, with another number, as soon as a tile of this page can be drawn another way. */
    show,
    library,
    change,
    copyChoices,
    /** On how many tiles each template is, of the tiles that are kept. */
    uses: () => templateUses([layout()], open().library.list(), themeOf),
    /** How many tiles have each of them themselves, whatever the themes draw with. */
    onTiles: () => templateUses([layout()], open().library.list(), () => null),
    /** Whether this device allows exactly this CSS in a template of somebody else. */
    cssAllowed,
    allowCss(id: string, css: string, on: boolean): void {
      allowTemplateCss(open().notes, id, css, on);
      changed();
    },
    /** What is being written on this device: it is on every tile with that template until it is null again, and it is kept nowhere. */
    tryOut(next: TemplateDraft | null): void {
      if (next?.id === draft?.id && next?.text === draft?.text && (next?.pasted ?? false) === (draft?.pasted ?? false)) return;
      // every text a number of its own, and never one that a library gives
      draft = next && { ...next, rev: -(tries += 1) };
      changed();
    },
    /** The same change, which also takes the template off a tile that names one that was thrown away: then that is undone with it. */
    tidied(edit: LayoutEdit): LayoutEdit {
      if (edit.type !== 'set-tile' || edit.patch.template !== undefined) return edit;
      const { sections } = layout().dashboards.find(({ id }) => id === edit.dashboardId) ?? {};
      const use = (sections ?? []).flatMap(({ tiles }) => tiles).find(({ id }) => id === edit.tileId)?.template?.use;
      return typeof use === 'string' && open().gone(use) ? { ...edit, patch: { ...edit.patch, template: null } } : edit;
    },
    /** A theme was thrown away: what it chose goes with it, where the page keeps the templates itself. */
    withoutTheme: (id: string): void => open().library.withoutTheme?.(id),
    /** A theme came, or is another one: what waited for that counts from now on, where the page keeps the templates itself. */
    looksChanged: (): void => open().library.looksChanged?.(),
    /** What a theme draws its tiles with, as far as the lights in its places have a part in it: those places, and the CSS that can read their colours. */
    lampsOf(theme: string): { slots: string[]; css: string[] } {
      const { items } = open().library.list();
      const chosen = new Set(Object.values(kindsOf(theme)));
      const read = items.filter(({ id }) => chosen.has(id)).map(lightsOf);
      return { slots: [...new Set(read.flatMap(({ slots }) => slots))], css: read.flatMap(({ css }) => (css.trim() === '' ? [] : [css])) };
    },
    /** Whether the CSS of a template that is drawn here makes something move. */
    moves: () => moves,
    stop(): void {
      house.stop();
      demo?.stop();
      listeners.clear();
    },
  };
}

export type AppTemplates = ReturnType<typeof createTemplates>;
