import { createKeptTemplates, pageTemplates, type PageTemplates, type TemplateShelf } from './kept';
import type { TemplatesDoc } from './types';

/** A place that is gone with the page. */
function inMemory(value: unknown): TemplateShelf {
  return {
    load: () => value,
    save(next) {
      const was = value;
      value = next;
      return () => { value = was; };
    },
  };
}

/** The templates of the example house: everything can be tried, and nothing of it is kept. `start`: what it begins with a copy of; `used`: the templates that a tile of it has itself. */
export function createDemoTemplates(start?: TemplatesDoc, used?: () => ReadonlySet<string>): PageTemplates {
  const { themes, ...library } = start ?? { themes: undefined };
  return pageTemplates(createKeptTemplates({ library: inMemory(library), chosen: inMemory(themes), themes: () => Object.keys(themes ?? {}), ...(used ? { used } : {}) }), 'demo');
}
