import { afterEach, expect, test, vi } from 'vitest';
import { busyFor } from './busy-for';

afterEach(() => { vi.restoreAllMocks(); });

/** From now on all that this process does takes it so many times as long, whatever it is: a computer with much else to do. */
function heldUp(times: number): void {
  const own = process.cpuUsage.bind(process);
  vi.spyOn(process, 'cpuUsage').mockImplementation(() => { const { user, system } = own(); return { user: user * times, system: system * times }; });
}
/** Some work, and the same so many times over: a millisecond or two each. */
const work = (times: number) => (): void => {
  for (let time = 0; time < times; time += 1) {
    const words = Array.from({ length: 6000 }, (_, at) => `${(at * 7919) % 6007} word`).sort();
    if (words.join(',').split(',').length !== 6000) throw new Error('a word is gone');
  }
};

test('what stays within the limit once is within it, and is not done again', () => {
  let run = 0;
  expect(busyFor(() => { run += 1; work(run < 3 ? 40 : 0)(); }, 5)).toBeLessThan(5);
  expect(run).toBe(3);
});

test('a computer that is held up by something else makes no work slow, and work that is slow is so on that one too', () => {
  heldUp(20);
  expect(busyFor(work(1), 5)).toBeLessThan(5);
  expect(busyFor(work(8), 5)).toBeGreaterThan(5);
});

test('what work leaves behind to be cleared away makes it no quicker than it is', () => {
  const own = process.cpuUsage.bind(process);
  const busy = (): number => { const { user, system } = own(); return user + system; };
  let last = busy(); let paid = 0; let left = 0;
  /** After the work, so many microseconds of clearing away come on top of whatever is done next. */
  vi.spyOn(process, 'cpuUsage').mockImplementation(() => {
    const now = busy(); const more = Math.min(left, now - last);
    last = now; left -= more; paid += more;
    return { user: now + paid, system: 0 };
  });
  const tidy = busyFor(work(8), 1, 9);
  const untidy = busyFor(() => { work(8)(); process.cpuUsage(); left = 6000; }, 1, 9);
  expect(untidy).toBeGreaterThan(tidy * 0.75);
});
