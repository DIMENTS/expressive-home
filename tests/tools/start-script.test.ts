import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, test } from 'vitest';
import { contentSecurityPolicy } from '../../tools/csp.mjs';
import { AT_ONCE, WINDOW_TAGS } from '../../src/ui/app/windows';

// What has to be fetched, read and run before the dashboard is there. Every window comes later (src/ui/app/windows.ts says how):
// so that stays the same, however many windows there are.

/**
 * What the page asks for before it shows anything, in bytes, and hardly more than that. A window never belongs in it. When
 * something does that every dashboard needs, this goes up with it: look first at what `npm run perf` says of opening.
 */
const MOST_BYTES = 2_730_000;
/** The one window that is in it, with what it is made of: nothing about safety waits for a file (AT_ONCE in windows.ts). */
const IN_THE_START = ['src/ui/panels/device-panel.ts', 'src/ui/panels/device-tops.ts', 'src/ui/panels/panel-styles.ts'];

interface Script { bytes: number; imports: string[]; modules: string[]; entry: string | null }
interface Told { pages: Record<string, string>; files: Record<string, Script>; imports: Record<string, string[]>; later: Record<string, string[]> }

function built(config: string, mode = 'production'): Told {
  const env: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: 'production' };
  delete env['VITEST'];
  return JSON.parse(execFileSync(process.execPath, ['tests/helpers/built-scripts.mjs', config, mode], { env, maxBuffer: 2 ** 28, encoding: 'utf8' })) as Told;
}

const name = (path: string): string => path.replace(/^\.\//, '');
/** The scripts that a page names itself. */
const asked = (page: string): string[] => [...page.matchAll(/<(?:script|link)[^>]*?(?:src|href)="(\.\/assets\/[^"]+\.js)"/g)].map(([, path]) => name(path!));
const said = (page: string): string[] => (/<meta name="window-scripts" content="([^"]*)">/.exec(page)?.[1] ?? '').split(' ').filter(Boolean).map(name);

/** These and everything they import without waiting for it. */
function withImports(from: readonly string[], importsOf: (one: string) => readonly string[]): Set<string> {
  const seen = new Set<string>();
  const next = [...from];
  for (let one = next.pop(); one !== undefined; one = next.pop()) {
    if (seen.has(one)) continue;
    seen.add(one);
    next.push(...importsOf(one));
  }
  return seen;
}

/** How a module came along: from the page to it, each importing the next. */
function chain(told: Told, module: string): string {
  const from = new Map<string, string | null>([['src/main.ts', null]]);
  for (const one of from.keys()) for (const next of told.imports[one] ?? []) if (!from.has(next)) from.set(next, one);
  const steps: string[] = [];
  for (let at: string | null | undefined = module; at; at = from.get(at)) steps.unshift(at);
  return steps.join(' > ');
}

const isWindow = (module: string): boolean => /^src\/ui\/(?:panels|onboarding)\//.test(module);

describe.each([['the app', 'vite.config.ts', undefined], ['the app on the hub', 'vite.homey.config.ts', undefined], ['the preview of the gallery', 'vite.gallery.config.ts', 'preview']])('%s', (_what, config, mode) => {
  let told: Told;
  let page: string;
  let start: Set<string>;
  beforeAll(() => {
    told = built(config, mode);
    page = told.pages['index.html']!;
    // and what the page itself fetches to start the app, as the preview does once the theme to show is there
    start = withImports([...asked(page), ...Object.keys(told.files).filter((file) => told.files[file]!.entry === 'src/main.ts')], (file) => told.files[file]?.imports ?? []);
  }, 120_000);

  test('opens without any window: each comes when it is asked for', () => {
    const modules = [...start].flatMap((file) => told.files[file]!.modules);
    expect(modules).toContain('src/ui/app/app.ts');
    expect(modules.filter((module) => isWindow(module) && !IN_THE_START.includes(module)).map((module) => `${chain(told, module)}: import only its types, and see src/ui/app/windows.ts`)).toEqual([]);
  });

  test('opens without the texts in English, which are a file of their own', () => {
    expect([...start].flatMap((file) => told.files[file]!.modules)).not.toContain('src/i18n/en.ts');
    const holds = Object.values(told.files).filter(({ modules }) => modules.includes('src/i18n/en.ts'));
    expect(holds.map(({ modules }) => modules.filter((module) => !module.startsWith('src/i18n/')))).toEqual([[]]);
  });

  test('fetches those only for a window that shows both languages', () => {
    const windows = Object.entries(told.files).filter(([, { entry }]) => entry !== null && isWindow(entry));
    const both = windows.filter(([file]) => [...withImports([file], (one) => told.files[one]?.imports ?? [])].some((one) => told.files[one]!.modules.includes('src/i18n/en.ts'))).map(([, { entry }]) => entry);
    const asks = windows.map(([, { entry }]) => entry!).filter((entry) => withImports([entry], (module) => told.imports[module] ?? []).has('src/i18n/english.ts'));
    expect(both.sort()).toEqual(asks.sort());
    expect(both).not.toContain('src/ui/panels/settings-panel.ts');
  });

  test('opens with few files, which are no bigger than they were', () => {
    expect(asked(page).length).toBeGreaterThan(0);
    expect(asked(page).length).toBeLessThanOrEqual(4);
    expect([...start].reduce((sum, file) => sum + told.files[file]!.bytes, 0)).toBeLessThanOrEqual(MOST_BYTES);
  });

  test('has a file for every window, and the page knows what they and all they need are called', () => {
    const windows = Object.entries(told.files).filter(([, { entry }]) => entry !== null && isWindow(entry));
    // and what a window fetches itself: the history of a device, and the three views of a template
    const byWindow = ['device-history', 'template-blocks', 'template-text', 'template-css'].map((name) => `src/ui/panels/${name}.ts`);
    expect(windows.map(([, { entry }]) => entry).filter((entry) => !byWindow.includes(entry!))).toHaveLength(WINDOW_TAGS.length);
    const needed = withImports(windows.map(([file]) => file), (file) => told.files[file]!.imports);
    const names = said(page);
    expect([...needed].filter((file) => !start.has(file) && !names.includes(file))).toEqual([]);
    expect(names.filter((file) => start.has(file) || told.files[file] === undefined)).toEqual([]);
    expect(new Set(names).size).toBe(names.length);
    // without what they share none of them runs
    expect(told.files[names[0]!]!.entry).toBeNull();
  });

  test('draws nothing that nobody made: what is in the start needs no window for it, and a window needs no other', () => {
    const [start_, ...windows] = [['src/main.ts'], ...Object.values(told.files).flatMap(({ entry }) => (entry !== null && isWindow(entry) ? [[entry]] : []))].map((from) => withImports(from, (module) => told.imports[module] ?? []));
    const windowTags = new Set<string>(WINDOW_TAGS);
    const lacks = (reached: ReadonlySet<string>): string[] => {
      const own = [...reached].filter((module) => module.startsWith('src/ui/')).map((module) => ({ module, text: readFileSync(module, 'utf8') }));
      // one by one, or all of a list as ['mh-…', MhPart]
      const madeIn = (text: string): string[] => [...text.matchAll(/(?:customElements\.define\(|\[)'(mh-[a-z-]+)', [A-Z]/g)].map(([, tag]) => tag!);
      const made = new Set(own.flatMap(({ text }) => madeIn(text)));
      // what a module fetches itself when it needs it, as a chart does
      const fetched = (module: string): string[] => (module === 'src/ui/app/windows.ts' ? [] : told.later[module] ?? []).flatMap((one) => (one.startsWith('src/') ? madeIn(readFileSync(one, 'utf8')) : []));
      return own.flatMap(({ module, text }) => [...text.matchAll(/<(mh-[a-z][a-z-]*)(?=[\s>])/g)].map(([, tag]) => tag!).filter((tag) => !made.has(tag) && !windowTags.has(tag) && !fetched(module).includes(tag)).map((tag) => `${module}: ${tag}`));
    };
    expect([...new Set(lacks(start_!))]).toEqual([]);
    expect([...new Set(windows.flatMap((window) => lacks(new Set([...start_!, ...window]))))]).toEqual([]);
  });

  test('has no window that brings the app along: it would start a second time', () => {
    const windows = Object.values(told.files).flatMap(({ entry }) => (entry !== null && isWindow(entry) ? [entry] : []));
    expect(windows.filter((entry) => withImports([entry], (module) => told.imports[module] ?? []).has('src/ui/app/app.ts'))).toEqual([]);
  });
});

test('what the preview of the gallery fetches for a theme with files brings nothing of the app along: that starts after it', () => {
  const told = built('vite.gallery.config.ts', 'preview');
  const own = Object.keys(told.files).filter((file) => told.files[file]!.modules.includes('src/files/incoming.ts'));
  expect(own).toHaveLength(1);
  const modules = [...withImports(own, (file) => told.files[file]!.imports)].flatMap((file) => told.files[file]!.modules);
  expect(modules.filter((module) => module.startsWith('src/ui/tiles/') || isWindow(module) || module === 'src/ui/app/app.ts')).toEqual([]);
}, 120_000);

test('the page to look into things does not start the app', () => {
  const told = built('vite.config.ts');
  const files = withImports(asked(told.pages['inspectie.html']!), (file) => told.files[file]?.imports ?? []);
  expect([...files].flatMap((file) => told.files[file]!.modules).filter((module) => module === 'src/ui/app/app.ts' || module === 'src/main.ts')).toEqual([]);
}, 120_000);

test('a window that is there at once is no window that comes later', () => {
  expect(AT_ONCE.filter((tag) => (WINDOW_TAGS as readonly string[]).includes(tag))).toEqual([]);
});

test('the files of the windows need nothing more of the content security policy than those of the page', () => {
  for (const mode of ['build', 'homey'] as const) expect(contentSecurityPolicy(mode)).toMatch(/script-src 'self';/);
});
