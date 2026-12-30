// Work that may take long without anybody waiting for it: a little at a time, whenever the page has nothing else to do.

/** Where a browser does not say when it has time to spare: so long it works, and so long it leaves the page alone after that, in ms. */
const WORK_MS = 8;
const REST_MS = 32;

/** Does the steps of `work` in spare time and gives what they come to. What it returns stops it, and then nothing is given. */
export function inSpareTime<T>(work: Iterator<unknown, T, undefined>, done: (found: T) => void): () => void {
  let stop = (): void => {};
  const some = (left: () => boolean): void => {
    do {
      const { done: over, value } = work.next();
      if (over) {
        done(value);
        return;
      }
    } while (left());
    later();
  };
  const later = (): void => {
    if (typeof window.requestIdleCallback === 'function') {
      const handle = window.requestIdleCallback((spare) => some(() => spare.timeRemaining() > 0));
      stop = () => window.cancelIdleCallback(handle);
      return;
    }
    const handle = window.setTimeout(() => {
      const until = performance.now() + WORK_MS;
      some(() => performance.now() < until);
    }, REST_MS);
    stop = () => window.clearTimeout(handle);
  };
  later();
  return () => stop();
}
