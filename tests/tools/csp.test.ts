import { expect, test } from 'vitest';
import { contentSecurityPolicy } from '../../tools/csp.mjs';

test('the build policy allows only our own origin and the two hub addresses', () => {
  const p = contentSecurityPolicy('build');
  for (const part of ["default-src 'self'", "script-src 'self'", "style-src 'self'", "font-src 'self'", "img-src 'self' data: blob:;", "object-src 'none'", "base-uri 'none'", "form-action 'none'",
    'https://*.homey.homeylocal.com', 'wss://*.homey.homeylocal.com', 'https://*.connect.athom.com', 'wss://*.connect.athom.com']) expect(p).toContain(part);
  expect(p).not.toMatch(/unsafe-eval|unsafe-inline|\*\s|http:/);
});
test('the dev policy only adds what the dev server needs', () => {
  const d = contentSecurityPolicy('dev');
  expect(d).toContain('ws://localhost:5273'); expect(d).toContain("style-src 'self' 'unsafe-inline'"); expect(d).toContain("img-src 'self' data: blob:;"); expect(d).not.toContain('unsafe-eval');
});
test('connections are limited to our own origin and the hub, in both policies', () => {
  const connect = (policy: string) => policy.split(';').map((d) => d.trim()).find((d) => d.startsWith('connect-src '));
  const hub = "https://*.homey.homeylocal.com wss://*.homey.homeylocal.com https://*.connect.athom.com wss://*.connect.athom.com";
  expect(connect(contentSecurityPolicy('build'))).toBe(`connect-src 'self' ${hub}`);
  expect(connect(contentSecurityPolicy('dev'))).toBe(`connect-src 'self' ${hub} ws://localhost:5273`);
});
test('the build never inlines a file as a data: address, which the policy would block for fonts', async () => {
  const { default: config } = await import('../../vite.config');
  expect((config as { build?: { assetsInlineLimit?: number } }).build?.assetsInlineLimit).toBe(0);
});

test('the page that the app on the hub serves may only talk to that app', () => {
  const policy = contentSecurityPolicy('homey');
  expect(policy).toContain("connect-src 'self';");
  expect(policy).toContain("script-src 'self';");
  expect(policy).toContain("img-src 'self' data:;");
  expect(policy).not.toContain('blob:');
  expect(policy).not.toContain('homeylocal');
  expect(policy).not.toContain('athom');
});

test('frames come only from our own origin and from widget pages of apps on the hub, through its cloud', () => {
  const frame = (policy: string) => policy.split(';').map((d) => d.trim()).find((d) => d.startsWith('frame-src '));
  expect(frame(contentSecurityPolicy('build'))).toBe("frame-src 'self' https://*.connect.athom.com/app/");
  expect(frame(contentSecurityPolicy('dev'))).toBe("frame-src 'self' https://*.connect.athom.com/app/");
  // the page the app on the hub serves frames only its own pages
  expect(frame(contentSecurityPolicy('homey'))).toBeUndefined();
});

test('the whole of both policies, for the page of its own and for the one the app on the hub serves', () => {
  const hub = 'https://*.homey.homeylocal.com wss://*.homey.homeylocal.com https://*.connect.athom.com wss://*.connect.athom.com';
  expect(contentSecurityPolicy('build')).toBe("default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data: blob:; "
    + `connect-src 'self' ${hub}; frame-src 'self' https://*.connect.athom.com/app/; object-src 'none'; base-uri 'none'; form-action 'none'`);
  expect(contentSecurityPolicy('homey')).toBe("default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'");
});
