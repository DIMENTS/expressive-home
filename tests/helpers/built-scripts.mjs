// Builds a page of the app and says which script files that gives: node tests/helpers/built-scripts.mjs <config> [mode]
// Nothing is written. In a process of its own, as the test runner would have the packages' versions for development.
import { relative } from 'node:path';
import { build } from 'vite';

const [configFile, mode = 'production'] = process.argv.slice(2);
const short = (id) => (id.startsWith('/') ? relative(process.cwd(), id.split('?')[0]) : id.replace(/^\0/, ''));
const told = { pages: {}, files: {}, imports: {}, later: {}, others: [] };
await build({
  configFile, mode, logLevel: 'error',
  build: { write: false },
  plugins: [{
    name: 'tell-scripts',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        for (const id of this.getModuleIds()) {
          const { importedIds, dynamicallyImportedIds } = this.getModuleInfo(id);
          told.imports[short(id)] = importedIds.map(short);
          told.later[short(id)] = dynamicallyImportedIds.map(short);
        }
        for (const file of Object.values(bundle)) {
          if (file.type === 'chunk') told.files[file.fileName] = { bytes: Buffer.byteLength(file.code), imports: file.imports, modules: Object.keys(file.modules).map(short), entry: file.isDynamicEntry ? short(file.facadeModuleId ?? '') : null };
          else if (file.fileName.endsWith('.html')) told.pages[file.fileName] = String(file.source);
          else told.others.push(file.fileName);
        }
      },
    },
  }],
});
process.stdout.write(JSON.stringify(told));
