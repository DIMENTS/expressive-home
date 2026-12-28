// A page for the inspection page only: framed as the widget of an app is, it says whether the kiosk app Fully Kiosk gave
// it its object too, and nothing else. Its policy allows its one script by its hash, and nothing more.
import { scriptHash } from './widget-frame.mjs';

export const FULLY_FRAME_FILE = 'fully-frame.html';

/** @returns {string} */
export const fullyFrameScript = () => "parent.postMessage({ eh: 'fully-probe', fully: typeof window.fully, kiosk: typeof window.FullyKiosk }, '*');";

/** @returns {string} */
export function fullyFramePage() {
  const script = fullyFrameScript();
  const policy = [
    "default-src 'none'",
    `script-src '${scriptHash(script)}'`,
    "connect-src 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
  return `<!doctype html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="referrer" content="no-referrer">
<script>${script}</script>
</head><body></body></html>
`;
}

/** Makes the page in a build of the dashboard and its inspection page, and serves it on the dev server. @returns {import('vite').Plugin} */
export function fullyFrame() {
  return {
    name: 'fully-frame',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: FULLY_FRAME_FILE, source: fullyFramePage() });
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if ((request.url ?? '').split('?')[0] !== `/${FULLY_FRAME_FILE}`) { next(); return; }
        response.setHeader('content-type', 'text/html; charset=utf-8');
        response.end(fullyFramePage());
      });
    },
  };
}
