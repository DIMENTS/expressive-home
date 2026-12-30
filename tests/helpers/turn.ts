import { setImmediate } from 'node:timers';

// as it is before a test puts another clock in its place
const next = setImmediate;

/**
 * The next turn of this process: what was begun and waits for nothing outside it is done by then. Waiting for promises alone
 * never gets there, however many there are.
 */
export const turn = (): Promise<void> => new Promise((done) => { next(() => done()); });
