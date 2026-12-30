/** How long until a picture that did not come in is asked for again: twice as long each time, and never longer than an hour. */
const [FIRST_WAIT_MS, LONGEST_WAIT_MS] = [5_000, 3_600_000];

/**
 * Says of the address of a picture whether it came in on this page, for what cuts with it: nothing is left of that while
 * its picture is not there. It is fetched the first time it is asked for, and `changed` hears that it came.
 */
export function picturesHere(changed: () => void, later: (run: () => void, ms: number) => void): (address: string) => boolean {
  // the picture itself: a browser lets go of what nothing holds, and would fetch it again for a mask that is drawn later
  const known = new Map<string, HTMLImageElement | null>();
  const fetchIt = (address: string, wait: number): void => {
    const image = new Image();
    // as a browser asks for a mask: another way it would fetch it once more to draw it, and that can fail after all
    image.crossOrigin = 'anonymous';
    image.onload = () => { known.set(address, image); changed(); };
    image.onerror = () => { later(() => { fetchIt(address, Math.min(2 * wait, LONGEST_WAIT_MS)); }, wait); };
    image.src = address;
  };
  return (address) => {
    if (!known.has(address)) {
      known.set(address, null);
      fetchIt(address, FIRST_WAIT_MS);
    }
    return known.get(address) !== null;
  };
}
