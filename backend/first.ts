// Only for the real app on this computer (h.local, not practice): no letters go out from here, so the door links are shown on the screen.
// On the server these doors do not exist: there a link only travels by email.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Q } from './db.ts';
import { MINUTE } from '../shared/door.ts';
import { idBox, pid } from '../shared/forms.ts';
import { note, Stop, type House } from './house.ts';
import { getPerson, newLink } from './door.ts';
import { me } from './inside.ts';

/** Admins who can open the door the very first time. As soon as one Admin has a password, this list is empty for ever. */
const canStart = async (q: Q) => ((await q("select 1 from people where 'admin' = any(jobs) and password_hash is not null limit 1")).length ? [] : await q("select id, name from people where 'admin' = any(jobs) and status <> 'stopped' order by name"));

export function firstDoor(app: FastifyInstance, h: House) {
  const slow = { config: { rateLimit: { max: 20, timeWindow: 10 * MINUTE } } };
  app.get('/api/first', async () => ({ people: await canStart(h.db.q) }));
  app.post('/api/first', slow, async (req) => {
    const { id } = z.strictObject({ id: pid }).parse(req.body);
    return h.db.tx(async (q) => {
      await q("select pg_advisory_xact_lock(8)"); const p = (await canStart(q)).find((x) => x.id === id); if (!p) throw new Stop(409, 'The door is open already. Please sign in.');
      await note(h, q, req, p as { id: number; name: string }, 'Opened the door the first time, on this computer', true, 'change'); return { link: (await newLink(h, q, id, 'open')).replace(h.address, '') };
    });
  });
  app.post('/api/people/:id/link', slow, async (req) => {
    const a = me(req, 'admin'), { id } = idBox.parse(req.params);
    return h.db.tx(async (q) => {
      const p = await getPerson(q, id); if (!p || p.status === 'stopped') throw new Stop(404, 'We cannot find this person.'); if (p.id === a.id) throw new Stop(409, 'You are in already. Change your password under "My keys".');
      await note(h, q, req, a, `Made a door link for ${p.name}, on this computer`, true, 'change'); return { link: await newLink(h, q, id, p.password_hash ? 'reset' : 'open'), hours: p.password_hash ? 0.5 : 48 };
    });
  });
}
