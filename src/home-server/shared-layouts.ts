import type { HubLayout } from '../layout/types';
import { normalizeLayouts } from '../storage/layout-normalize';
import {
  hasLater, keepFreeLayout, keepGestures, keepIconFiles, keepLater, keepPages, keepPanelFull, keepPhoneSizes, keepPhotos, keepPlaces, keepPlans, keepPopups, keepScreens, keepSmart, keepTemplates, keepValueText, keepWidgets, panelsIn,
  knowsFreeLayout, knowsGestures, knowsIconFile, knowsOf, knowsPages, knowsPanelFull, knowsPhoneSizes, knowsPhotos, knowsPlaces, knowsPlans, knowsPopups, knowsScreens, knowsSmart, knowsTemplates, knowsValueText, mayMissWidgets, toPages,
  withoutGestures, withoutIconFiles, withoutPages, withoutPanelFull, withoutPhotos, withoutPlaces, withoutPlans, withoutPopups, withoutScreens, withoutTemplates, withoutValueText,
} from '../layout/keep-widgets';
import { normalizeSectionSeeds } from '../storage/local-store';
import { freshStores } from '../layout/edit';
import { newStoreId } from '../widgets/stores';

/** What every paired device shares: the dashboards and the colours per section, with the number of this version. */
export interface SharedDocument { revision: number; layouts: Record<string, HubLayout>; sectionSeeds: Record<string, string> }

export type PutResult = { ok: boolean; doc: SharedDocument };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The layout version that section colours are read as: they are kept by section id. */
const SEEDS_VERSION = 3;

const contents = (raw: unknown): Omit<SharedDocument, 'revision'> => {
  const record = isRecord(raw) ? raw : {};
  return { layouts: normalizeLayouts(record['layouts']), sectionSeeds: normalizeSectionSeeds(record['sectionSeeds'], SEEDS_VERSION) };
};

interface Copy { load(): unknown; save(layouts: Record<string, HubLayout> | null): void }

/**
 * The layouts on the hub. A device saves on the revision it has; when another device saved in the meantime
 * it is refused and gets what there is now. What comes in goes through the checks of the storage of a browser.
 *
 * `kept` holds a copy of the layouts while there is anything in them that an app of before does not know. Who goes back to
 * such an app and later on again gets that back at the start; saving null takes the copy away. `panels` holds only which
 * dashboards are for a small panel, where an app that does not know those never writes.
 */
export function createSharedLayouts(deps: { load(): unknown; save(doc: SharedDocument): void; kept?: Copy; panels?: Copy }) {
  const stored = deps.load();
  const revision = isRecord(stored) && typeof stored['revision'] === 'number' && Number.isSafeInteger(stored['revision']) && stored['revision'] > 0 ? stored['revision'] : 0;
  let doc: SharedDocument = { revision, ...contents(stored) };
  /** The same, as any page can draw it. */
  const given = (): SharedDocument => ({ ...doc, layouts: toPages(doc.layouts) });
  let out = given();
  const written = (one: Omit<SharedDocument, 'revision'>): string => JSON.stringify([one.layouts, one.sectionSeeds]);
  /** What there is now as text, to hold against what a page saves: with large floor plans in it, writing it out each time again is most of the work. */
  let text = written(doc);
  const listeners = new Set<(revision: number) => void>();

  const found: unknown = deps.kept?.load() ?? null;
  let copied = found !== null;
  const foundPanels = panelsIn(normalizeLayouts(deps.panels?.load() ?? null));
  let panels = JSON.stringify(foundPanels);
  const save = (next: Omit<SharedDocument, 'revision'>, as = written(next)): void => {
    doc = { revision: doc.revision + 1, ...next };
    text = as;
    out = given();
    const later = hasLater(doc.layouts);
    // the copy first: an app that stops halfway leaves one that still has everything
    if (later || copied) deps.kept?.save(later ? doc.layouts : null);
    copied = later;
    const now = panelsIn(doc.layouts);
    const nowText = JSON.stringify(now);
    if (nowText !== panels) deps.panels?.save(now);
    panels = nowText;
    deps.save(doc);
  };
  const copy = normalizeLayouts(found);
  if (hasLater(copy) || foundPanels) {
    // what comes back stands where it usually does, so that layouts nobody changed are still the same
    const later = hasLater(copy) ? keepLater(doc.layouts, copy) : doc.layouts;
    const layouts = normalizeLayouts(foundPanels ? keepPages(later, foundPanels) : later);
    if (JSON.stringify(layouts) !== JSON.stringify(doc.layouts)) save({ layouts, sectionSeeds: doc.sectionSeeds });
  }

  return {
    /** What there is now, for a page: a tap that opens a pop-up stands beside the tap in it (`toPages`). */
    get: (): SharedDocument => out,
    put(base: number, raw: unknown): PutResult {
      if (base !== doc.revision) return { ok: false, doc: out };
      const read = contents(raw);
      // a page of a version without widgets never drops them, nor one without the width on a phone those widths, nor one
      // without conditions, an own tap and limits those, nor one without texts with values, pop-ups, photos, what holding
      // and a double tap do, a choice of screens, templates, icons of the library, panels over the whole screen, chosen
      // decimals, pages of a small panel or floor plans those (which it sends along as it was given them, so what it says of them does not count)
      const kept = mayMissWidgets(raw) ? { ...read, layouts: keepWidgets(read.layouts, doc.layouts, knowsOf(raw)) } : read;
      const sized = knowsPhoneSizes(raw) ? kept : { ...kept, layouts: keepPhoneSizes(kept.layouts, doc.layouts) };
      const smart = knowsSmart(raw) ? sized : { ...sized, layouts: keepSmart(sized.layouts, doc.layouts) };
      const free = knowsFreeLayout(raw) ? smart : { ...smart, layouts: keepFreeLayout(smart.layouts, doc.layouts) };
      const texts = knowsValueText(raw) ? free : { ...free, layouts: keepValueText(withoutValueText(free.layouts), doc.layouts) };
      const popups = knowsPopups(raw) ? texts : { ...texts, layouts: keepPopups(withoutPopups(texts.layouts), doc.layouts) };
      const photos = knowsPhotos(raw) ? popups : { ...popups, layouts: keepPhotos(withoutPhotos(popups.layouts), doc.layouts) };
      const gestures = knowsGestures(raw) ? photos : { ...photos, layouts: keepGestures(withoutGestures(photos.layouts), doc.layouts) };
      const screens = knowsScreens(raw) ? gestures : { ...gestures, layouts: keepScreens(withoutScreens(gestures.layouts), doc.layouts) };
      const templates = knowsTemplates(raw) ? screens : { ...screens, layouts: keepTemplates(withoutTemplates(screens.layouts), doc.layouts) };
      const icons = knowsIconFile(raw) ? templates : { ...templates, layouts: keepIconFiles(withoutIconFiles(templates.layouts), doc.layouts) };
      const whole = knowsPanelFull(raw) ? icons : { ...icons, layouts: keepPanelFull(withoutPanelFull(icons.layouts), doc.layouts) };
      const round = knowsPlaces(raw) ? whole : { ...whole, layouts: keepPlaces(withoutPlaces(whole.layouts), doc.layouts) };
      const paged = knowsPages(raw) ? round : { ...round, layouts: keepPages(withoutPages(round.layouts), doc.layouts) };
      // last of all: a floor plan comes back whole, with the photo under it, on what is left of its section
      const plans = knowsPlans(raw) ? paged : { ...paged, layouts: keepPlans(withoutPlans(paged.layouts), doc.layouts, knowsOf(raw), paged.layouts) };
      // what was put back gets its usual place among the fields: a page that changed nothing makes no new version
      const next = plans === read ? read : { ...plans, layouts: normalizeLayouts(plans.layouts) };
      const as = written(next);
      if (as === text) return { ok: true, doc: out };
      save(next, as);
      for (const listener of [...listeners]) listener(doc.revision);
      return { ok: true, doc: out };
    },
    /** Every tile of an own widget (`own:<id>`) begins with new storage, on every dashboard at once. */
    freshStores(widget: string): void {
      const layouts = Object.fromEntries(Object.entries(doc.layouts).map(([hub, layout]) => [hub, freshStores(layout, widget, newStoreId)]));
      if (Object.entries(layouts).every(([hub, layout]) => layout === doc.layouts[hub])) return;
      save({ layouts, sectionSeeds: doc.sectionSeeds });
      for (const listener of [...listeners]) listener(doc.revision);
    },
    /** Hears of every new revision. */
    subscribe(listener: (revision: number) => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export type SharedLayouts = ReturnType<typeof createSharedLayouts>;
