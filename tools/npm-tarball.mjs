// Files out of one version of a package, straight from the register of npm: for what is fetched once and then kept as files of
// the project, so that nothing is installed for it. The sum that the register gave for that version is written down
// beside the version, and with another one there is nothing.
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';

const BLOCK = 512;

const textAt = (head, from, length) => head.toString('utf8', from, from + length).split('\0')[0];

/** Every file in the archive, by its whole path. */
function* entriesOf(archive) {
  let long = null;
  for (let at = 0; at + BLOCK <= archive.length;) {
    const head = archive.subarray(at, at + BLOCK);
    if (head[0] === 0) return;
    const [name, prefix, kind] = [textAt(head, 0, 100), textAt(head, 345, 155), textAt(head, 156, 1)];
    const size = parseInt(textAt(head, 124, 12), 8);
    const body = archive.subarray(at + BLOCK, at + BLOCK + size);
    at += BLOCK + Math.ceil(size / BLOCK) * BLOCK;
    // a name that is too long for the head stands in an entry of its own, before the file
    if (kind === 'x') {
      long = /^\d+ path=(.*)$/m.exec(body.toString('utf8'))?.[1] ?? null;
      continue;
    }
    if (kind === '0' || kind === '') yield { path: long ?? (prefix ? `${prefix}/${name}` : name), body };
    long = null;
  }
}

/**
 * The files that are asked for, by their path in the package. Throws when the package is not exactly the one that was
 * expected or when a file is not in it, so whoever writes them writes all of them or nothing.
 */
export async function npmFiles({ name, version, integrity }, paths, get = fetch) {
  const url = `https://registry.npmjs.org/${name}/-/${name.split('/').pop()}-${version}.tgz`;
  const response = await get(url);
  if (!response.ok) throw new Error(`Download failed: HTTP ${response.status} for ${url}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const sum = `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
  if (sum !== integrity) throw new Error(`${name} ${version} is not the package that was expected: its sum is ${sum}, not ${integrity || 'given'}`);
  const wanted = new Set(paths);
  const found = new Map();
  for (const { path, body } of entriesOf(gunzipSync(bytes))) {
    const own = path.slice(path.indexOf('/') + 1);
    if (wanted.has(own)) found.set(own, body);
  }
  for (const path of wanted) if (!found.has(path)) throw new Error(`${name} ${version} has no ${path}`);
  return found;
}
