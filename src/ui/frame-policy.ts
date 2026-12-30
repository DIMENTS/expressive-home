import { isHomeyId } from '../homey/routes';

const POLICY = 'Content-Security-Policy';
/** The address of the cloud of one hub, as `cloudUrl` makes it. */
const CLOUD = /^https:\/\/([^./]+)\.connect\.athom\.com$/;

/**
 * Adds a second policy to a page, for its frames only: they may show the page's own pages, and with `own` (the address of the
 * hub this page is paired with, or null) also the pages of the apps on that hub. The policy a page is built with has to allow
 * the cloud of every hub, for it cannot know which one it will be; without this an own widget could send its frame to the hub
 * of somebody else, with what it knows in the address. What every policy of a page allows is allowed, so this only takes away.
 */
export function narrowFrames(doc: Document, own: string | null): void {
  const sources = "frame-src 'self'";
  const added = [...doc.head.querySelectorAll('meta')].some((meta) => meta.httpEquiv === POLICY && meta.content.startsWith(sources));
  if (added) return;
  const hub = isHomeyId(CLOUD.exec(own ?? '')?.[1] ?? '') ? ` ${own}/app/` : '';
  const meta = doc.createElement('meta');
  meta.httpEquiv = POLICY;
  meta.content = `${sources}${hub}`;
  // a browser reads it when it comes onto the page, and holds to it from then on
  doc.head.append(meta);
}
