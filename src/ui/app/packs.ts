import type { FileSource } from '../../files/source';
import type { Translate } from '../../i18n';
import type { FilesNo } from '../../files/types';
import type { Slots } from '../../value-text/types';
import { allowCss } from '../../storage/looks-store';
import type { SimpleStorage } from '../../storage/templates-store';
import { readTemplate } from '../../templates/check';
import type { PackageParts } from '../../templates/types';
import type { LiveTheme } from '../../theme/live-file';
import type { ThemeFile } from '../../theme/look';
import type { InPlan } from '../../theme/package-in';
import type { CssFrom } from '../../theme/looks-doc';
import { putBack, someNames, throwAway, whyNot } from '../model/file-changes';
import { themeName } from '../model/look-view';
import type { SnackbarMessage } from '../parts/snackbar';
import type { Controller } from './controller';
import type { Synced } from './synced';
import { NO_ANSWER, packBefore, takePack, type PackAnswers, type TakePackDeps, type TakeResult } from './take-pack';
import type { AppTemplates } from './templates';

// Packages in the house: what taking one in needs of the app, and one that goes with all that came along, which can come back.

/** So long after the house did not answer it is asked again, for a package that is halfway. */
const ASK_AGAIN_MS = 5000;

type Looks = Pick<Controller, 'getState' | 'saveTheme' | 'removeTheme' | 'looksKept' | 'setHouse' | 'setBoardTheme'>;

export interface AppPacksDeps {
  controller: Looks;
  templates: AppTemplates;
  files(): FileSource | null;
  storage: SimpleStorage;
  /** The devices of a theme from now on. */
  slots(theme: string, slots: Slots): void;
  /** The theme is used from now on, where this device chooses for. */
  use(theme: string): void;
  t(): Translate;
  notify(message: SnackbarMessage): void;
  announce(message: string): void;
  /** The window that a package comes in by is open, and tells itself what goes wrong. */
  watched(): boolean;
  /** Of a page that comes to the house through its door. */
  link: Pick<Synced['link'], 'on'> | undefined;
  later(fn: () => void, ms: number): unknown;
}

/** All there is of a theme in the looks. */
interface LookNow { file: ThemeFile; live: LiveTheme | null; cssFrom: CssFrom; takenIn: boolean }

/** A package that went: all that is needed to put it back as it was. */
interface GonePack { look: LookNow; parts: PackageParts | null; slots: Slots; house: boolean; boards: string[]; files: string[] }
/** `files`: the package is gone, and its files are not. */
type PackGone = { ok: true; gone: GonePack; files?: FilesNo } | { ok: false };

export function createAppPacks(deps: AppPacksDeps) {
  const { controller, templates } = deps;

  function lookNow(theme: string): LookNow | null {
    const { look } = controller.getState();
    const file = look.themes.find(({ id }) => id === theme);
    return file ? { file, live: look.live?.themes?.[theme] ?? null, cssFrom: look.cssFrom[theme] ?? 'house', takenIn: look.takenIn.includes(theme) } : null;
  }

  /** The theme with all that belongs to it, once the house has that. */
  async function keep({ file, live, cssFrom, takenIn }: LookNow): Promise<boolean> {
    const kept = await controller.looksKept(() => controller.saveTheme(file, cssFrom, takenIn, live)) && lookNow(file.id) !== null;
    templates.looksChanged();
    return kept;
  }

  const slotsOf = (theme: string): Slots => controller.getState().layout.themeSlots?.[theme] ?? {};

  /** Resolves when the house can be asked again: something came from it, or it is a while later. */
  const reached = (): Promise<void> => new Promise((done) => {
    const over = (): void => { for (const stop of stops) stop?.(); done(); };
    const stops = [deps.link?.on('open', over), templates.library.subscribe(over)];
    deps.later(over, ASK_AGAIN_MS);
  });

  /** Of a theme that stayed: what the house may have taken away of it, as nobody heard whether it did. */
  const unheard = new Map<string, PackageParts>();

  /** What taking in this package needs, with the house as it is now: that is what comes back when it does not come in. */
  function taking(theme: string, files: TakePackDeps['files']): TakePackDeps {
    const was = lookNow(theme);
    return {
      files,
      async removeFiles(names) {
        const source = deps.files();
        if (!source || source.why() !== null) throw new Error('The files of the house cannot be reached');
        const there = names.filter((name) => source.view().files.some((file) => file.name === name));
        if (there.length === 0) return;
        const done = await throwAway(source, there);
        if ('no' in done) throw new Error(`The files stay: ${done.no}`);
        // nobody threw them away, so they are not to be found there either
        if (done.back.length > 0) await source.change(done.back.map((key) => ({ do: 'forget', key })));
      },
      templates: (ops) => templates.change(ops),
      library: () => templates.library.list(),
      look: (file, live, cssFrom) => keep({ file, live, cssFrom, takenIn: true }),
      async lookBack(id) {
        if (was) await keep(was);
        else if (lookNow(id)) await controller.looksKept(() => controller.removeTheme(id));
      },
      allowCss(file, items) {
        if (file.css?.text.trim()) allowCss(deps.storage, file.id, file.css.text, true, file.css.version);
        for (const { id, text } of items) {
          const css = readTemplate(text).draft?.css ?? '';
          if (css.trim() !== '') templates.allowCss(id, css, true);
        }
      },
      // away from home the library itself remembers which texts came from this page
      written: () => {},
      slots: deps.slots,
      use: deps.use,
      before: unheard.get(theme) ?? packBefore(templates.library.list(), theme),
      reached,
    };
  }

  /** Whatever went of a theme that stayed is back as soon as the house answers, unless that theme went after all. */
  async function mend(parts: PackageParts): Promise<void> {
    const { theme } = parts;
    if (unheard.has(theme)) return;
    unheard.set(theme, parts);
    for (;;) {
      await reached();
      if (!unheard.has(theme) || !lookNow(theme)) break;
      const done = await templates.change([{ restorePackage: parts }]);
      if (done.ok || !NO_ANSWER.includes(done.error)) break;
    }
    unheard.delete(theme);
  }

  /** A theme goes, with the templates that nothing else has and these files of it: either the whole theme with its templates, or nothing of that. */
  async function drop(theme: string, names: readonly string[]): Promise<PackGone> {
    const look = lookNow(theme);
    if (!look) return { ok: false };
    const { look: { house, boards } } = controller.getState();
    const before = packBefore(templates.library.list(), theme);
    const parts = unheard.get(theme) ?? (before && { theme, ...before });
    const gone: GonePack = { look, parts, slots: slotsOf(theme), house: house?.theme === theme, boards: Object.keys(boards).filter((board) => boards[board] === theme), files: [] };
    if (parts) {
      const done = await templates.change([{ dropPackage: theme }]);
      if (!done.ok) {
        if (NO_ANSWER.includes(done.error)) void mend(parts);
        return { ok: false };
      }
      unheard.delete(theme);
    }
    const go = (): boolean => controller.removeTheme(theme);
    // with a theme that goes the hub takes out what it finds of its package then: that has to be over before anything can come back
    if (!(parts ? await controller.looksKept(go) : go())) {
      if (parts) await templates.change([{ restorePackage: parts }]);
      return { ok: false };
    }
    templates.withoutTheme(theme);
    const source = names.length > 0 ? deps.files() : null;
    if (!source) return { ok: true, gone };
    const done = await throwAway(source, names);
    if ('no' in done) return { ok: true, gone, files: done.no };
    gone.files = done.back;
    return { ok: true, gone };
  }

  /** It comes back as it was: its files first and its theme last, so that nobody sees half of it. False when something of it does not: then it can be asked again. */
  async function back(gone: GonePack): Promise<boolean> {
    const { look, parts, slots, house, boards, files } = gone;
    const source = deps.files();
    if (files.length > 0 && (!source || 'no' in await putBack(source, files))) return false;
    gone.files = [];
    if (parts && !(await templates.change([{ restorePackage: parts }])).ok) return false;
    const { id } = look.file;
    if (!await keep(look)) {
      if (parts) await templates.change([{ dropPackage: id }]);
      return false;
    }
    if (JSON.stringify(slotsOf(id)) !== JSON.stringify(slots)) deps.slots(id, slots);
    const now = controller.getState().look;
    // whoever chose another one meanwhile keeps that
    if (house && now.house?.theme === 'rustig') controller.setHouse({ theme: id });
    for (const board of boards) if (now.boards[board] === undefined) controller.setBoardTheme(board, id);
    return true;
  }

  return {
    /** All of a package, or nothing of it. */
    async take(plan: InPlan, answers: PackAnswers, files: TakePackDeps['files']): Promise<TakeResult> {
      const waits = templates.library.where() === 'away' && plan.add.length + plan.update.length > 0;
      const coming = taking(plan.theme.id, files);
      // from now on another version is what there is to be
      unheard.delete(plan.theme.id);
      const result = await takePack(plan, answers, coming);
      const t = deps.t();
      if (result.ok) deps.notify({ text: t(waits ? 'pack.in.doneAway' : 'pack.in.done', { name: themeName(plan.theme, t) }), icon: 'check_circle' });
      else if (!deps.watched()) deps.notify({ text: t(result.left ? 'pack.in.failed.left' : `pack.in.failed.${result.at}`), icon: 'error', tone: 'error' });
      return result;
    },

    /** The files that somebody chose to go along with a theme. */
    async removeFiles(names: readonly string[]): Promise<void> {
      const t = deps.t();
      const source = deps.files()!;
      const done = await throwAway(source, names);
      if ('no' in done) deps.notify({ text: whyNot(done.no, source, t), icon: 'error', tone: 'error' });
      else deps.notify({ text: t('files.removed', { name: someNames(names, t) }), icon: 'delete' });
    },

    /** A theme goes with all that came along, and the message about it can put it back. */
    async remove(theme: string, names: readonly string[]): Promise<void> {
      const done = await drop(theme, names);
      const t = deps.t();
      if (!done.ok) {
        deps.notify({ text: t('files.no.bad'), icon: 'error', tone: 'error' });
        return;
      }
      const { gone, files: no } = done;
      let asked = false;
      const undo = async (): Promise<void> => {
        if (asked) return;
        asked = true;
        if (await back(gone)) {
          deps.announce(deps.t()('edit.undone'));
          return;
        }
        asked = false;
        deps.notify({ text: deps.t()('pack.backFailed'), icon: 'error', tone: 'error', action: { label: deps.t()('files.again'), run: () => { void undo(); } } });
      };
      const action = { label: t('edit.undo'), run: (): void => { void undo(); } };
      if (no) deps.notify({ text: whyNot(no, deps.files()!, t), icon: 'error', tone: 'error', action });
      else deps.notify({ text: t('pack.removed', { name: themeName(gone.look.file, t) }), icon: 'delete', action });
    },
  };
}

export type AppPacks = ReturnType<typeof createAppPacks>;
