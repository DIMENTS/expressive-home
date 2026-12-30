const pause = (ms: number): Promise<void> => new Promise((done) => { setTimeout(done, ms); });

/**
 * Waits until something is so, and goes on at once when it is. The limit is only there for what never comes: it is far longer
 * than anything takes, also on a computer with much else to do.
 */
export async function until(what: string, so: () => boolean, ms = 15_000): Promise<void> {
  const end = Date.now() + ms;
  while (!so()) {
    if (Date.now() > end) throw new Error(`never happened: ${what}`);
    await pause(5);
  }
}
