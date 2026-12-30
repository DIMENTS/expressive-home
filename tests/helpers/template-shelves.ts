import type { TemplateShelf } from '../../src/templates/kept';

/** The settings of a hub, or the storage of a browser, with the two places of the templates: what is in it is text, as it is there. */
export function templateShelves(library?: string, chosen?: string) {
  const values = new Map<string, string>();
  if (library !== undefined) values.set('library', library);
  if (chosen !== undefined) values.set('chosen', chosen);
  const writes: string[] = [];
  /** The places that take nothing now. */
  const refuses = new Set<string>();
  const shelf = (key: string): TemplateShelf => ({
    load() {
      const text = values.get(key);
      try { return text === undefined ? undefined : JSON.parse(text); } catch { return text; }
    },
    save(value) {
      if (refuses.has(key)) throw new Error('No room for zomeravond');
      writes.push(key);
      const was = values.get(key);
      const put = (text: string | undefined): void => { if (text === undefined) values.delete(key); else values.set(key, text); };
      put(value === undefined ? undefined : JSON.stringify(value));
      return () => put(was);
    },
  });
  return { values, writes, refuses, library: shelf('library'), chosen: shelf('chosen'), texts: () => Object.fromEntries(values) };
}
