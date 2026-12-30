/**
 * How long this process itself was busy since it began, in milliseconds. A clock of the work alone: while the computer does
 * something else it stands still, where the clock on the wall goes on.
 */
export function busyTime(): number {
  const { user, system } = process.cpuUsage();
  return (user + system) / 1000;
}

/** How long this process is busy with something once. */
function once(work: () => unknown): number {
  const before = busyTime();
  work();
  return busyTime() - before;
}

const LINES = Array.from({ length: 300 }, (_, at) => `::part(piece-${at % 9}) { color: #${String(at).padStart(6, '3')}; padding: ${at % 9}px; background: linear-gradient(#112233, #${String(at).padStart(6, '4')}); }\n`).join('');
/**
 * Work that is the same every time and has nothing of the app in it, of the kind that is measured with it: a text is taken
 * apart by a pattern, gone through letter by letter, put into lists and under names, and written out again.
 */
function yardstick(): void {
  for (let round = 0; round < 20; round += 1) {
    const names = new Map<string, number>();
    const rules: { name: string; lines: string[][] }[] = [];
    for (const [, name, inside] of LINES.matchAll(/::part\(([\w-]+)\)\s*\{([^}]*)\}/g)) {
      names.set(name!, (names.get(name!) ?? 0) + 1);
      rules.push({ name: name!, lines: inside!.split(';').map((line) => line.trim().split(/:\s*/)) });
    }
    let depth = 0;
    for (let at = 0; at < LINES.length; at += 1) {
      const sign = LINES.charCodeAt(at);
      if (sign === 40) depth += 1; else if (sign === 41) depth -= 1;
    }
    // all of it is asked for, so none of it can be left out
    if (depth !== 0 || names.size !== 9 || JSON.stringify(rules).length < LINES.length) throw new Error('the yardstick is not what it was');
  }
}
/** What the yardstick takes of the computer that the limits were chosen on, while that does nothing else. */
const YARDSTICK_MS = 7;
let practised = false;

/**
 * How many milliseconds this process itself is busy with some work: the first time that stays within `limit`, of a few. The
 * clock on the wall would count what else the computer does meanwhile, so that a test of speed fails on a computer with
 * much to do; this counts only the work.
 *
 * Even so the same work takes longer on a computer with much to do, for the processors of it share their memory. When it is over
 * the limit every time, it is held against the yardstick, which is measured in turns with it and is held up just as much: what
 * is given then is what the work takes of a computer that does nothing else. Work that really became slow is slow beside it too.
 * A computer that is slower by itself is reckoned with in the same way.
 */
export function busyFor(work: () => unknown, limit: number, times = 5): number {
  const beside: number[] = [];
  let before = Number.POSITIVE_INFINITY;
  for (let run = 0; run < times; run += 1) {
    const took = once(work);
    if (took < limit) return took;
    if (!practised) for (let at = 0; at < 20; at += 1) yardstick(); // the first times it is itself still slow
    practised = true;
    yardstick(); // not measured: in here the memory is cleared that the work left behind, which would make the yardstick slow
    const after = once(yardstick);
    // by the quicker of the two beside it: one that was held up by itself says nothing of the work
    beside.push(took / Math.min(before, after));
    before = after;
  }
  // one of the quickest: the first times the work is itself still slow too. Not the quickest, which may be luck
  return beside.sort((a, b) => a - b)[beside.length >> 2]! * YARDSTICK_MS;
}

/**
 * How long something takes that waits for more than this process, such as a connection. The clock on the wall is all there is
 * for that, and a busy computer can hold it up, so this too is the quickest of a few times, up to the first within `limit`.
 */
export async function quickestOf(work: () => Promise<unknown>, limit: number, times = 5): Promise<number> {
  let quickest = Number.POSITIVE_INFINITY;
  for (let run = 0; run < times && quickest >= limit; run += 1) {
    const before = performance.now();
    await work();
    quickest = Math.min(quickest, performance.now() - before);
  }
  return quickest;
}
