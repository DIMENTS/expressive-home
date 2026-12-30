import type { Device } from '../../src/homey/types';
import { readTemplate } from '../../src/templates/check';
import { chooseTemplate, type ChooseFacts } from '../../src/templates/choose';
import { createTemplateSheets } from '../../src/templates/css';
import { createPreparer } from '../../src/templates/prepare';
import { createTemplateRoom } from '../../src/templates/room';
import type { TemplatesContext } from '../../src/templates/source';
import type { ThemeTemplates } from '../../src/templates/types';

interface Given extends Partial<Pick<ChooseFacts, 'safe' | 'contrast' | 'themeSlots'>> {
  /** What the theme on the page chose; absent: a page without such a theme. */
  kinds?: ThemeTemplates['kinds'];
  version?: number;
  /** Another one for a text that was written anew under the same id. */
  rev?: number;
}

/** What tiles hear of the templates of a house: these texts by their id, all of the house itself. Its CSS hangs as it is written. */
export function templatesOf(getDevice: (id: string) => Device | undefined, texts: Readonly<Record<string, string>>, { kinds, version = 1, rev = 1, safe = false, contrast = false, themeSlots }: Given = {}): TemplatesContext {
  for (const [id, text] of Object.entries(texts)) {
    const { template, problems } = readTemplate(text);
    if (!template) throw new Error(`${id}: ${JSON.stringify(problems)}`);
  }
  const facts: ChooseFacts = {
    doc: { revision: rev, items: Object.entries(texts).map(([id, text]) => ({ id, text, from: 'house' as const, rev })), themes: kinds ? { own: { kinds, items: [], files: [] } } : {} },
    theme: kinds ? 'own' : null, prepare: createPreparer(), getDevice, writtenHere: () => false, safe, contrast, ...(themeSlots ? { themeSlots } : {}),
  };
  const sheets = createTemplateSheets();
  return {
    version,
    choose: (spec, device) => chooseTemplate(spec, device, facts),
    sheet: ({ id, rev: of, template }) => sheets.of(`${id}@${of}`, template.css),
    room: createTemplateRoom(),
  };
}
