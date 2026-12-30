// Which script files the app is built into: a few that open the page, one for what several windows share, and one for each
// window, that is fetched when somebody asks for it (src/ui/app/windows.ts). The page says in a meta tag what the files of
// the windows are called, so that it can fetch them quietly beforehand. Shared by every build of the app.

/** The one place that says which windows come later. */
const WINDOWS = /\/src\/ui\/app\/windows\.ts$/;
/** The texts in English: for who reads that, and for a window that shows both. It imports nothing, or that would come along. */
const ENGLISH = /\/src\/i18n\/en\.ts$/;
const ADDS_ENGLISH = /\/src\/i18n\/english\.ts$/;
const ICON_SETS = /\/src\/ui\/icons\/sets\//;
export const WINDOW_SCRIPTS = 'window-scripts';

/**
 * Everything that comes along with these modules without being asked for.
 * @param {Iterable<string>} from @param {(id: string) => readonly string[]} importsOf @returns {Set<string>}
 */
function reach(from, importsOf) {
  const seen = new Set();
  const next = [...from];
  while (next.length > 0) {
    const id = next.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    next.push(...importsOf(id));
  }
  return seen;
}

/**
 * A module without the comments in its own styles: those are for who reads the code, and stay in a script as long as they are in a text.
 * @param {string} code @returns {string}
 */
export const withoutNotes = (code) => code.replace(/\bcss`[^`]*`/g, (style) => style.replace(/\n[ \t]*\/\*[^]*?\*\/[ \t]*(?=\n)|\/\*[^]*?\*\//g, ''));

/** @returns {import('vite').Plugin} */
export function appChunks() {
  /** The file each module goes to; what is not in here the build puts where it likes. @type {Map<string, string>} */
  const files = new Map();
  /** The modules of the windows, in the order in which they are fetched. @type {string[]} */
  let windows = [];
  /** What starts the app: the script of a page, or what that one fetches after it has prepared something. @type {string | undefined} */
  let wayIn;
  return {
    name: 'app-chunks',
    apply: 'build',
    config: () => ({ build: { rollupOptions: { output: { codeSplitting: { groups: [{ name: (id) => files.get(id) ?? null }] } } } } }),
    transform: {
      filter: { id: /\/src\/.*\.ts$/, code: 'css`' },
      handler: (code) => ({ code: withoutNotes(code), map: null }),
    },
    buildEnd(error) {
      if (error) return;
      files.clear();
      const ids = [...this.getModuleIds()];
      const importsOf = (id) => this.getModuleInfo(id)?.importedIds ?? [];
      const list = ids.find((id) => WINDOWS.test(id));
      if (list === undefined) throw new Error('src/ui/app/windows.ts is not in this build');
      const pages = ids.filter((id) => this.getModuleInfo(id)?.isEntry).map((id) => ({ id, holds: reach([id], importsOf) }));
      const app = [...pages, ...pages.flatMap(({ holds }) => [...holds].flatMap((id) => this.getModuleInfo(id)?.dynamicallyImportedIds ?? [])).map((id) => ({ id, holds: reach([id], importsOf) }))].find(({ holds }) => holds.has(list));
      if (app === undefined) throw new Error('No page starts the app');
      wayIn = app.id;
      for (const id of app.holds) {
        // a page itself stays the way in: another page that asks for the same file would start the app as well
        if (id === wayIn || pages.some((page) => page.id === id)) continue;
        files.set(id, pages.some((page) => page !== app && page.holds.has(id)) ? 'basis' : 'start');
      }
      windows = [...this.getModuleInfo(list).dynamicallyImportedIds];
      const uses = new Map();
      for (const window of windows) for (const id of reach([window], importsOf)) uses.set(id, (uses.get(id) ?? 0) + 1);
      // what such a page fetches later itself, before it starts the app: nothing of what opens the app may come along with it
      const fetched = reach(pages.filter((page) => page !== app).flatMap(({ holds }) => [...holds].flatMap((id) => this.getModuleInfo(id)?.dynamicallyImportedIds ?? [])).filter((id) => id !== wayIn), importsOf);
      // what only a page needs besides the app and a window needs too, is apart, also when it fetches that later: that page would fetch all that windows share for it
      for (const [id, count] of uses) {
        if (files.has(id)) continue;
        if (pages.some((page) => page.holds.has(id))) files.set(id, 'besides');
        else if (fetched.has(id) && ![...reach([id], importsOf)].some((one) => files.get(one) === 'start')) files.set(id, 'fetched');
        else if (count > 1) files.set(id, 'windows');
      }
      // by itself: who reads English fetches nothing of the windows for it
      for (const id of ids) {
        if (files.get(id) === 'start' || files.get(id) === 'basis') continue;
        if (ENGLISH.test(id)) files.set(id, 'english');
        // and what adds them is not in what all windows share, or none of the others would open without them: the build finds a place
        else if (ADDS_ENGLISH.test(id)) files.delete(id);
      }
    },
    transformIndexHtml: {
      order: 'post',
      handler(_html, { bundle, path }) {
        if (!bundle || !path.endsWith('/index.html')) return undefined;
        const chunks = Object.values(bundle).filter((file) => file.type === 'chunk');
        const importsOf = (name) => bundle[name]?.imports ?? [];
        const start = reach(chunks.filter((chunk) => chunk.isEntry || chunk.facadeModuleId === wayIn).map((chunk) => chunk.fileName), importsOf);
        const own = windows.map((id) => chunks.find((chunk) => chunk.facadeModuleId === id)?.fileName).filter((name) => name !== undefined && !start.has(name));
        // what the start itself fetches later, such as the history of a device; whole sets of icons are only for a theme with them
        const later = chunks.filter((chunk) => chunk.isDynamicEntry && !start.has(chunk.fileName) && !own.includes(chunk.fileName) && !ICON_SETS.test(chunk.facadeModuleId ?? '')).map((chunk) => chunk.fileName);
        // what they share first: without it none of them runs
        const shared = [...reach([...later, ...own], importsOf)].filter((name) => !start.has(name) && !later.includes(name) && !own.includes(name));
        return [{ tag: 'meta', attrs: { name: WINDOW_SCRIPTS, content: [...shared, ...later, ...own].map((name) => `./${name}`).join(' ') }, injectTo: 'head' }];
      },
    },
  };
}
