// Puts the server together: safety headers first, then the doors.
import Fastify, { type FastifyInstance } from 'fastify';
import cookies from '@fastify/cookie';
import files from '@fastify/static';
import limits from '@fastify/rate-limit';
import { existsSync } from 'node:fs';
import { ZodError } from 'zod';
import { Stop, type House } from './house.ts';
import { door, whoIs } from './door.ts';
import { inside } from './inside.ts';
import { notices } from './notices.ts';
import { leads } from './leads.ts';
import { admin } from './admin.ts';
import { people } from './people.ts';
import { clients } from './clients.ts';
import { extras } from './extras.ts';
import { mail } from './mail.ts';
import { buzz } from './buzz.ts';
import { google } from './google.ts';
import { intake } from './intake.ts';
import { hooks, syncs } from './connect.ts';
import { practice } from './practice.ts';
import { firstDoor } from './first.ts';

const RULES = [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "font-src 'self'", "img-src 'self' data:", "connect-src 'self'",
  "manifest-src 'self'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
].join('; ');

export async function build(h: House, screens?: string): Promise<FastifyInstance> {
  const app = Fastify({ bodyLimit: 32 * 1024, logger: false, trustProxy: h.local ? false : (_a: string, hop: number) => hop < Number(h.env.PROXY_HOPS ?? 1) });
  const home = new URL(h.address);
  await app.register(cookies);
  await app.register(limits, { max: 600, timeWindow: 60_000, errorResponseBuilder: () => new Stop(429, 'Too fast. Please wait a little and try again.') });
  app.decorateRequest('seat', null);

  app.addHook('onRequest', async (req, reply) => {
    reply.headers({
      'content-security-policy': RULES, 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer',
      'cross-origin-opener-policy': 'same-origin', 'cross-origin-resource-policy': 'same-origin',
      'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
      ...(h.local ? {} : { 'strict-transport-security': 'max-age=31536000; includeSubDomains' }),
    });
    if (req.headers.host !== home.host) throw new Stop(421, 'Wrong address.');
    if (!req.url.startsWith('/api/')) return;
    reply.header('cache-control', 'no-store');
    // Only our own pages may change something. Another website cannot press our buttons.
    if (req.method !== 'GET' && req.headers.origin !== home.origin) throw new Stop(403, 'This did not come from our app.');
  });
  app.addHook('onResponse', async (req, reply) => { if (reply.elapsedTime > 2000) console.log(new Date().toISOString(), `Slow: ${req.method} ${req.routeOptions.url ?? ''} took ${Math.round(reply.elapsedTime)} ms`); }); // only the kind of page, never who or what
  app.addHook('preHandler', async (req) => { if (req.url.startsWith('/api/')) req.seat = await whoIs(h, req); });

  app.setErrorHandler((e: any, _req, reply) => {
    if (e instanceof Stop) return reply.status(e.status).send({ message: e.message, ...e.extra });
    if (e instanceof ZodError) return reply.status(400).send({ message: friendly(e), box: String(e.issues[0]?.path[0] ?? '') });
    if (e?.statusCode >= 400 && e.statusCode < 500) return reply.status(e.statusCode).send({ message: 'We could not read that. Please try again.' });
    console.error(new Date().toISOString(), 'Something broke:', e); // for us, never for the screen
    return reply.status(500).send({ message: 'Something went wrong. Please try again.' });
  });

  door(app, h);
  inside(app, h);
  notices(app, h);
  leads(app, h);
  intake(app, h);
  admin(app, h);
  people(app, h);
  clients(app, h);
  extras(app, h);
  mail(app, h);
  buzz(app, h);
  google(app, h);
  syncs(app, h);
  await app.register(async (a) => hooks(a, h)); // its own corner: other computers, checked by signature
  if (h.practice) practice(app, h); else if (h.local) firstDoor(app, h);
  app.all('/api/*', async () => { throw new Stop(404, 'There is nothing here.'); });

  if (screens && existsSync(screens)) {
    await app.register(files, { root: screens, index: ['index.html'], setHeaders: (r, path) => { r.header('cache-control', path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'); if (path.endsWith('logo-mail.png')) r.header('cross-origin-resource-policy', 'cross-origin'); } });
    app.setNotFoundHandler((req, reply) => { // every page address opens the app; a missing file is really missing
      if (req.method !== 'GET' || /\.\w+$/.test(req.url.split('?')[0]!)) throw new Stop(404, 'There is nothing here.');
      return reply.header('cache-control', 'no-cache').sendFile('index.html');
    });
  }
  return app;
}
const friendly = (e: ZodError) => {
  const m = e.issues[0]?.message ?? '';
  return /^(Please|Type|Pick|Use)/.test(m) ? m : 'Please check what you typed.';
};
