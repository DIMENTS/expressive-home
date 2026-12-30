// public/licences.txt goes with every build: the licence of each font and each set of icons that comes with the app, whole.
import { readFileSync } from 'node:fs';

const LINE = '='.repeat(72);

/** The text with this licence in it under this name: in the place of the one that stood there, or else at the end. */
export function withLicence(text, name, licence) {
  const head = `${LINE}\n${name}\n${LINE}\n`;
  const part = `${head}\n${licence.replace(/^\s*\n|\s+$/g, '')}\n`;
  const at = text.indexOf(head);
  if (at < 0) return `${text}\n${part}`;
  const next = text.indexOf(`\n${LINE}\n`, at + head.length);
  return text.slice(0, at) + part + (next < 0 ? '' : text.slice(next));
}

/** For a build that leaves public/ out: this one file goes with it all the same. */
export function licencesFile() {
  return {
    name: 'licences-file',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'licences.txt', source: readFileSync(new URL('../public/licences.txt', import.meta.url), 'utf8') });
    },
  };
}
