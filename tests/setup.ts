import '../src/i18n/english';
import { afterEach } from 'vitest';
import { turn } from './helpers/turn';

// Everything the page in a test looks up is kept until the next turn of the process, and tests that wait for promises alone
// follow each other without one: a file of them kept every element it ever drew, up to gigabytes. A turn after each test lets
// go of what that test took off the page.
afterEach(() => turn());
