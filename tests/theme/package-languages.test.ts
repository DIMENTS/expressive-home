import { readFileSync, readdirSync } from 'node:fs';
import { expect, test } from 'vitest';

// Sharing and taking in compare with the app's own templates in both languages: with Dutch alone an English one would seem
// to be of somebody else.
test('every window that makes or reads a package has the texts of both languages', () => {
  const windows = readdirSync('src/ui/panels').filter((name) => name.endsWith('.ts')).map((name) => ({ name, text: readFileSync(`src/ui/panels/${name}`, 'utf8') }));
  const asks = windows.filter(({ text }) => /^import \{[^\n]*from '\.\.\/\.\.\/theme\/package-(?:ids|in|out)'/m.test(text));
  expect(asks.length).toBeGreaterThan(1);
  expect(asks.filter(({ text }) => !text.includes("import '../../i18n/english';")).map(({ name }) => name)).toEqual([]);
});
