import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { turn } from './turn';

setFlagsFromString('--expose-gc');
const collect = runInNewContext('gc') as () => void;

/**
 * Which of these are still kept in memory by something, long after the page let go of them: by their names, each with how many
 * of it. Whatever nothing reaches any more is gone, so what is told here stays for as long as the page is open.
 */
export async function stillKept(gone: readonly (readonly [name: string, one: WeakRef<object>])[]): Promise<Record<string, number>> {
  // looking whether it is there keeps a thing until the next turn; what only waits for a picture or a short time ends meanwhile
  for (let i = 0; i < 3; i += 1) {
    await new Promise((done) => { setTimeout(done, 20); });
    await turn();
    collect();
  }
  const kept: Record<string, number> = {};
  for (const [name, one] of gone) if (one.deref()) kept[name] = (kept[name] ?? 0) + 1;
  return kept;
}
