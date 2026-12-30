// Fetches the six fonts that can be chosen beside Google Sans: node tools/fetch-letters.mjs
// They are files of the project, so a build fetches nothing. Only the letters of western and central Europe, upright, with
// the weight as the one thing that varies. Writes src/ui/fonts/ and their part of public/licences.txt, or nothing at all.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withLicence } from './licences.mjs';
import { npmFiles } from './npm-tarball.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const fonts = resolve(root, 'src/ui/fonts');
const licences = resolve(root, 'public/licences.txt');

/** In the order they are in faces.css; the sum is what `npm view <name>@<version> dist.integrity` says. */
const LETTERS = [
  { file: 'fraunces', title: 'Fraunces', version: '5.3.2', integrity: 'sha512-OGyiJOTaae2Wf6PO26LGuXTAgZTV11gb0vqs+F6xpmk5OkUvnCArlIT//2yV78XgYGvrgDPUJzC4Gq9jdso7DQ==' },
  { file: 'jetbrains-mono', title: 'JetBrains Mono', version: '5.3.1', integrity: 'sha512-vMT6GZLekHGSS+WxmiIcIiA7rStudDPKVMNezDVonS/8cVB12vyF0bhGAHWWBJuTq4c8VYf36/N+eMLhlPsQBg==' },
  { file: 'outfit', title: 'Outfit', version: '5.3.1', integrity: 'sha512-o4c2iq5H9aqz5Rwq+JIG+HWDWms24n1FBPsAFp8r5a02iez7e6OYfv5bjpopzeDEhm+UC2k4azdkyMyFlLNfxg==' },
  { file: 'atkinson-hyperlegible-next', title: 'Atkinson Hyperlegible Next', version: '5.3.1', integrity: 'sha512-5WrRLGrLfPmNgLWayN2e5PF7VUk6UE9D1FhQ0QVWZJ4vvCyet5+4n0egqBYTtituEr6JGl/L3DUk2Rd11sl3uA==' },
  { file: 'nunito', title: 'Nunito', version: '5.3.1', integrity: 'sha512-u19JtI1Qw2Hn0875WF1a3ggiLj+hy5pgS+/JDuYOh/YpzK9cOa4M+DyIWXveA23BMaPKXzacelgz7RSswOXjPQ==' },
  { file: 'oswald', title: 'Oswald', version: '5.3.1', integrity: 'sha512-UDeUPQDpMDP9V1PKDAcbP7YOtdy/9Uu3Zardqx9ZOXsqEnlM2zPO0eMyN9M/OTJEGb8M4vkNGyWA63SigYvHhA==' },
];
/** Of two rules that both have a letter the last one counts, so the file with the common letters comes last, as in the packages. */
const SUBSETS = ['latin-ext', 'latin'];

/** A licence as its first line, which names the makers, and the text after it. */
function partsOf(licence) {
  const [maker, ...rest] = licence.replaceAll('\r\n', '\n').split('\n');
  return { maker: maker.trim(), text: rest.join('\n').trim() };
}

/** Every file, every rule and the licence, in memory: throws when anything is not as it was expected. */
async function fetchLetters() {
  const files = [];
  const faces = [];
  const installed = partsOf(await readFile(resolve(root, 'node_modules/@fontsource-variable/google-sans-flex/LICENSE'), 'utf8'));
  const makers = [`Google Sans Flex\n${installed.maker}`];
  for (const { file, title, version, integrity } of LETTERS) {
    const names = SUBSETS.map((subset) => `${file}-${subset}-wght-normal`);
    const found = await npmFiles({ name: `@fontsource-variable/${file}`, version, integrity }, ['LICENSE', 'wght.css', ...names.map((name) => `files/${name}.woff2`)]);
    const css = found.get('wght.css').toString('utf8');
    for (const name of names) {
      const rule = css.split(/(?=@font-face)/).find((one) => one.startsWith('@font-face') && one.includes(`url(./files/${name}.woff2)`));
      if (!rule) throw new Error(`${title} ${version} has no rule for ${name}.woff2`);
      faces.push(rule.slice(0, rule.indexOf('}') + 1).replace('url(./files/', 'url(./'));
      files.push([`${name}.woff2`, found.get(`files/${name}.woff2`)]);
    }
    const { maker, text } = partsOf(found.get('LICENSE').toString('utf8'));
    if (text !== installed.text) throw new Error(`The licence of ${title} ${version} is not the one of the others: give it a part of its own`);
    makers.push(`${title}\n${maker}`);
  }
  return { files, css: faces.join('\n\n'), licence: `${makers.join('\n\n')}\n\n${installed.text}` };
}

let fetched;
try {
  fetched = await fetchLetters();
} catch (error) {
  console.error(`${error.message}${error.cause ? ` (${error.cause.message})` : ''}. Nothing was written.`);
  process.exit(1);
}

await mkdir(fonts, { recursive: true });
for (const [name, bytes] of fetched.files) await writeFile(resolve(fonts, name), bytes);
await writeFile(resolve(fonts, 'faces.css'), `/* Written by tools/fetch-letters.mjs. A browser fetches a file only when a text on the page is drawn in that font. */\n\n${fetched.css}\n`);
// the icons that come with the app already are in a package that is installed
const icons = await readFile(resolve(root, 'node_modules/@material-symbols/svg-400/LICENSE'), 'utf8');
const text = withLicence(await readFile(licences, 'utf8'), 'The fonts', fetched.licence);
await writeFile(licences, withLicence(text, 'The icons: Material Symbols', icons.replaceAll('\r\n', '\n')));
console.log(`Saved ${fetched.files.length} files in src/ui/fonts (${fetched.files.reduce((sum, [, bytes]) => sum + bytes.length, 0)} bytes, checksums verified).`);
