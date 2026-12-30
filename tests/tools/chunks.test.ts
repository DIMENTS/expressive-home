import { expect, test } from 'vitest';
import { withoutNotes } from '../../tools/chunks.mjs';

test('what is written in the styles for who reads them is not fetched by who opens the page', () => {
  expect(withoutNotes('const a = css`\n  /* as wide as it is */\n  .a { color: red; /* never\n   blue */ }\n  .b { width: ${wide}; }\n`;')).toBe('const a = css`\n  .a { color: red;  }\n  .b { width: ${wide}; }\n`;');
  // a text of the app that is no style of it stays as it was written
  const text = 'const example = `/* yours */ .a {}`; /* here */ const b = html`<p>/* seen */</p>`;';
  expect(withoutNotes(text)).toBe(text);
});
