// The front door: sign in, phone code, forgot password, ask to come in, first visit.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import QRCode from 'qrcode';
import type { Q } from './db.ts';
import { DOOR, MINUTE, checkPassword, passwordOk } from '../shared/door.ts';
import { indiaDay } from '../shared/days.ts';
import * as F from '../shared/forms.ts';
import { at, computerName, note, post, Stop, tell, workDone, type House, type Person } from './house.ts';
import * as L from './locks.ts';

export type Seat = { person: Person; stage: 'code' | 'phone' | 'pin' | 'set-pin' | 'in'; session: string };
declare module 'fastify' { interface FastifyRequest { seat: Seat | null } }

const names = (h: House) => (h.practice ? { session: 'fr_in', computer: 'fr_computer' } : h.local ? { session: 'fr_real_in', computer: 'fr_real_computer' } : { session: '__Host-fr_in', computer: '__Host-fr_computer' });
// Daily email + password resets every morning at 6:00 AM IST (not midnight).
const loginDay = (ms: number) => indiaDay(ms - 6 * 60 * MINUTE);
const cookie = (h: House, ms: number) => ({ path: '/', httpOnly: true, sameSite: 'strict' as const, secure: !h.local, maxAge: Math.floor(ms / 1000) });
const PERSON = 'id, name, email, phone, status, jobs, papers, night, password_hash, pin_hash, phone_key, phone_key_new, created_at, last_in_at';

export const findPerson = async (q: Q, email: string) => (await q<Person>(`select ${PERSON} from people where email = $1`, [email]))[0] ?? null;
export const getPerson = async (q: Q, id: number) => (await q<Person>(`select ${PERSON} from people where id = $1`, [id]))[0] ?? null;

/** Who is asking? Looked up fresh on every single request, so a change by the Admin works at once. */
export async function whoIs(h: House, req: FastifyRequest): Promise<Seat | null> {
  const token = req.cookies[names(h).session];
  if (!token) return null;
  const f = L.fingerprint(token), now = h.now(), today = loginDay(now);
  const [s] = await h.db.q('select person_id, stage, last_used_at, password_day from sessions where fingerprint = $1 and expires_at > $2', [f, at(now)]);
  if (!s) return null;
  const person = await getPerson(h.db.q, s.person_id);
  if (!person || person.status === 'stopped') return null;
  // Daily email + password check: if a new login day started (6:00 AM IST), require email + password again.
  if ((s.stage === 'in' || s.stage === 'pin' || s.stage === 'set-pin') && (!s.password_day || s.password_day !== today)) {
    await h.db.q('delete from sessions where fingerprint = $1', [f]);
    return null;
  }
  const path = req.url.split('?')[0] ?? '';
  const passive = path === '/api/me' || path === '/api/hello' || path === '/api/pin/lock' || path === '/api/sign-out';
  // Enforce the 5-minute inactivity lock on the server (refreshing cannot bypass it).
  if (s.stage === 'in' && now - s.last_used_at.getTime() > DOOR.pinLockAfter) {
    if (person.pin_hash) {
      await h.db.q("update sessions set stage = 'pin' where fingerprint = $1", [f]);
      return { person, stage: 'pin', session: f };
    }
    await h.db.q("update sessions set stage = 'set-pin' where fingerprint = $1", [f]);
    return { person, stage: 'set-pin', session: f };
  }
  if (!passive && s.stage === 'in' && now - s.last_used_at.getTime() > 15_000) {
    await h.db.q('update sessions set last_used_at = $1 where fingerprint = $2', [at(now), f]);
  }
  return { person, stage: s.stage, session: f };
}

export async function startSession(h: House, q: Q, req: FastifyRequest, reply: FastifyReply, id: number, stage: Seat['stage'], passwordDay?: string) {
  if (req.seat) await q('delete from sessions where fingerprint = $1', [req.seat.session]); // always a fresh key
  const token = L.newToken(), life = stage === 'in' || stage === 'pin' || stage === 'set-pin' ? DOOR.longestSignIn : DOOR.halfWay, now = h.now();
  const day = passwordDay ?? (stage === 'in' || stage === 'pin' || stage === 'set-pin' ? loginDay(now) : null);
  await q('delete from sessions where expires_at < $1', [at(now)]);
  await q('insert into sessions (fingerprint, person_id, stage, computer, created_at, last_used_at, expires_at, password_day) values ($1,$2,$3,$4,$5,$5,$6,$7)',
    [L.fingerprint(token), id, stage, computerName(req), at(now), at(now + life), day]);
  reply.setCookie(names(h).session, token, cookie(h, life));
}
export async function comeIn(h: House, q: Q, req: FastifyRequest, reply: FastifyReply, p: Person, how: string) {
  await startSession(h, q, req, reply, p.id, 'in');
  await q('update people set last_in_at = $1 where id = $2', [at(h.now()), p.id]);
  await q('delete from wrong_tries where email = $1', [p.email]);
  await workDone(h, q, `lock:${p.id}`, p.id);
  await workDone(h, q, `unlock:${p.id}`, p.id);
  await note(h, q, req, p, how);
}
async function rememberComputer(h: House, q: Q, req: FastifyRequest, reply: FastifyReply, id: number) {
  const token = L.newToken(), now = h.now();
  await q('delete from computers where expires_at < $1', [at(now)]);
  await q('insert into computers (fingerprint, person_id, computer, created_at, expires_at) values ($1,$2,$3,$4,$5)', [L.fingerprint(token), id, computerName(req), at(now), at(now + DOOR.rememberComputer)]);
  reply.setCookie(names(h).computer, token, cookie(h, DOOR.rememberComputer));
}
export async function knownComputer(h: House, req: FastifyRequest, id: number) {
  const token = req.cookies[names(h).computer];
  if (!token) return false;
  return (await h.db.q('select 1 from computers where fingerprint = $1 and person_id = $2 and expires_at > $3', [L.fingerprint(token), id, at(h.now())])).length > 0;
}

// ---- wrong tries: 5, then 15 minutes locked. Counted for every email that is typed, also for emails we do not know.
export const lockedMs = async (h: House, email: string) => {
  const [t] = await h.db.q('select locked_until from wrong_tries where email = $1', [email]);
  return Math.max(0, (t?.locked_until?.getTime() ?? 0) - h.now());
};
const lockedStop = (ms: number) => new Stop(423, 'Too many wrong tries.', { locked: Math.ceil(ms / 1000) });
async function wrongTry(h: House, req: FastifyRequest, email: string, p: Person | null, what: string): Promise<Stop | null> {
  const now = h.now();
  return h.db.tx(async (q) => {
    await q('delete from wrong_tries where last_at < $1', [at(now - 24 * 60 * MINUTE)]);
    const [t] = await q(`insert into wrong_tries (email, tries, last_at) values ($1, 1, $2)
      on conflict (email) do update set tries = case when wrong_tries.last_at < $3 or wrong_tries.locked_until <= $2 then 1 else wrong_tries.tries + 1 end, locked_until = null, last_at = $2 returning tries`,
      [email, at(now), at(now - DOOR.lockFor)]);
    const who = p ?? { id: null, name: email };
    await note(h, q, req, who, what, true);
    if (t!.tries < DOOR.wrongTries) return null;
    await q('update wrong_tries set locked_until = $1 where email = $2', [at(now + DOOR.lockFor), email]);
    await note(h, q, req, who, 'Locked for 15 minutes', true);
    if (p) await tell(h, q, { to: 'admins', icon: 'lock', tone: 'red', title: `${p.name} is locked out`, body: '5 wrong tries. Opens again in 15 minutes.', action: 'See', page: `team/person/${p.id}`, about: `lock:${p.id}` });
    return lockedStop(DOOR.lockFor);
  });
}

// ---- one-time links
export async function newLink(h: House, q: Q, id: number, kind: 'open' | 'reset') {
  const token = L.newToken();
  await q('update links set used_at = $1 where person_id = $2 and used_at is null', [at(h.now()), id]); // an older link stops working
  await q('insert into links (fingerprint, person_id, kind, expires_at, created_at) values ($1,$2,$3,$4,$5)',
    [L.fingerprint(token), id, kind, at(h.now() + (kind === 'open' ? DOOR.openLink : DOOR.resetLink)), at(h.now())]);
  return `${h.address}/${kind === 'open' ? 'open-my-door' : 'new-password'}#${token}`; // after #: never sent to any server or log
}
export const welcomeLetter = (name: string, link: string) => ({
  title: 'You can come in!', hello: `Hello ${name}!`, lines: ['The Admin said yes.', 'Press the button to open your door.'],
  button: { words: 'Open my door', link }, foot: 'This link works one time only, for 48 hours.',
});
async function readLink(h: House, q: Q, token: string) {
  const [l] = await q('select kind, person_id from links where fingerprint = $1 and used_at is null and expires_at > $2', [L.fingerprint(token), at(h.now())]);
  const p = l && (await getPerson(q, l.person_id));
  if (!l || !p || p.status === 'stopped') throw new Stop(410, 'This link does not work any more.');
  return { kind: l.kind as 'open' | 'reset', p };
}
/** Saves a new password after all the checks. */
export async function savePassword(h: House, q: Q, p: Person, password: string, again: string) {
  const c = checkPassword(password, again, [p.name, p.email]);
  if (!c.long) throw new Stop(400, `Use ${DOOR.passwordMin} letters or more.`);
  if (!c.hard) throw new Stop(400, 'That one is easy to guess. Mix a few words.');
  if (!c.same) throw new Stop(400, 'The two passwords are not the same.');
  if (!passwordOk(c)) throw new Stop(400, 'Please pick another password.');
  const old = await q('select password_hash from old_passwords where person_id = $1 order by created_at desc, id desc limit $2', [p.id, DOOR.oldPasswords]);
  for (const o of old) if (await L.samePassword(password, o.password_hash)) throw new Stop(400, 'You used that one before. Pick a new one.');
  const hash = await L.hashPassword(password);
  await q('update people set password_hash = $1 where id = $2', [hash, p.id]);
  await q('insert into old_passwords (person_id, password_hash, created_at) values ($1,$2,$3)', [p.id, hash, at(h.now())]);
}

export const picture = async (key: string, email: string) => ({
  square: await QRCode.toString(L.phoneKeyLink(key, email), { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#1d1030', light: '#ffffff' } }),
  typed: key.match(/.{1,4}/g)!.join(' '),
});
/** Uses up one phone code. The same code never works twice. */
export async function useCode(h: House, q: Q, id: number, lockedKey: string, code: string): Promise<'ok' | 'wrong' | 'used'> {
  const step = L.checkCode(L.unlock(lockedKey, h.key), code, h.now());
  if (step === null) return 'wrong';
  return (await q('update people set phone_key_step = $1 where id = $2 and phone_key_step < $1 returning id', [step, id])).length ? 'ok' : 'used';
}
export const USED = 'That code was used already. Wait for the next one.';
export const WRONG_CODE = 'Those numbers are not right. Try again.';

export function door(app: FastifyInstance, h: House) {
  const slow = (max: number, timeWindow = 10 * MINUTE) => ({ config: { rateLimit: { max, timeWindow } } });
  const halfWay = (req: FastifyRequest, stage: 'code' | 'phone') => {
    if (req.seat?.stage !== stage) throw new Stop(401, 'Please sign in again.');
    return req.seat.person;
  };

  app.get('/api/hello', async (req) => ({
    practice: h.practice, build: h.build, google: !h.practice && !!h.env.GOOGLE_SIGNIN_ID && !!h.env.GOOGLE_SIGNIN_SECRET,
    ...(h.local && !h.practice ? { here: { readAt: (await h.db.q('select read_at from readings order by id desc limit 1'))[0]?.read_at ?? null } } : {}),
    stage: req.seat?.stage ?? null, name: req.seat?.person.name ?? null, email: req.seat?.person.email ?? null,
  }));

  app.post('/api/sign-in', slow(40), async (req, reply) => {
    const { email, password } = F.signInForm.parse(req.body);
    const locked = await lockedMs(h, email);
    if (locked) throw lockedStop(locked);
    const p = await findPerson(h.db.q, email);
    const ok = p?.password_hash && p.status !== 'stopped' ? await L.samePassword(password, p.password_hash) : await L.pretendCheck(password);
    if (!p || !ok) throw (await wrongTry(h, req, email, p, 'Wrong password')) ?? new Stop(401, 'That password is not right. Try again.');
    const day = loginDay(h.now());
    if (!p.pin_hash) {
      await startSession(h, h.db.q, req, reply, p.id, 'set-pin', day);
      await h.db.q('delete from wrong_tries where email = $1', [p.email]);
      return { stage: 'set-pin' };
    }
    await h.db.tx((q) => comeIn(h, q, req, reply, p, 'Came in'));
    return { stage: 'in' };
  });

  app.post('/api/pin/set', slow(20), async (req) => {
    if (req.seat?.stage !== 'set-pin') throw new Stop(401, 'Please sign in again.');
    const p = req.seat.person, f = F.setPinForm.parse(req.body);
    if (f.pin !== f.again) throw new Stop(400, 'The two PINs are not the same.');
    const hash = await L.hashPassword(f.pin), now = at(h.now());
    await h.db.tx(async (q) => {
      await q("update people set pin_hash = $1, status = case when status = 'invited' then 'active' else status end where id = $2", [hash, p.id]);
      await q("update sessions set stage = 'in', last_used_at = $1 where fingerprint = $2", [now, req.seat!.session]);
      await q('update people set last_in_at = $1 where id = $2', [now, p.id]);
      await q('delete from wrong_tries where email = $1', [p.email]);
      await note(h, q, req, p, 'Set personal PIN');
      await note(h, q, req, p, 'Came in');
    });
    return { stage: 'in' };
  });

  app.post('/api/pin/unlock', slow(40), async (req) => {
    if (req.seat?.stage !== 'pin') throw new Stop(401, 'Please sign in again.');
    const p = req.seat.person, { pin } = F.unlockPinForm.parse(req.body);
    const locked = await lockedMs(h, p.email);
    if (locked) throw lockedStop(locked);
    const ok = p.pin_hash ? await L.samePassword(pin, p.pin_hash) : await L.pretendCheck(pin);
    if (!ok) {
      const stop = await wrongTry(h, req, p.email, p, 'Wrong PIN');
      if (stop) { await h.db.q('delete from sessions where fingerprint = $1', [req.seat!.session]); throw stop; }
      throw new Stop(400, 'That PIN is not right. Try again.');
    }
    const now = at(h.now());
    await h.db.tx(async (q) => {
      await q("update sessions set stage = 'in', last_used_at = $1 where fingerprint = $2", [now, req.seat!.session]);
      await q('delete from wrong_tries where email = $1', [p.email]);
      await workDone(h, q, `lock:${p.id}`, p.id);
      await workDone(h, q, `unlock:${p.id}`, p.id);
      await note(h, q, req, p, 'Unlocked with PIN');
    });
    return { stage: 'in' };
  });

  app.post('/api/pin/lock', async (req) => {
    if (req.seat?.stage === 'in') {
      await h.db.q("update sessions set stage = 'pin' where fingerprint = $1", [req.seat.session]);
    }
    return { ok: true };
  });

  app.post('/api/pin/touch', async (req) => {
    if (req.seat?.stage === 'in') {
      await h.db.q('update sessions set last_used_at = $1 where fingerprint = $2', [at(h.now()), req.seat.session]);
    }
    return { ok: true };
  });

  app.post('/api/code', slow(40), async (req, reply) => {
    const p = halfWay(req, 'code');
    const { code, remember } = F.codeForm.parse(req.body);
    const locked = await lockedMs(h, p.email);
    if (locked) throw lockedStop(locked);
    const r = await useCode(h, h.db.q, p.id, p.phone_key!, code);
    if (r === 'used') throw new Stop(400, USED);
    if (r === 'wrong') {
      const stop = await wrongTry(h, req, p.email, p, 'Wrong phone code');
      if (stop) { await h.db.q('delete from sessions where fingerprint = $1', [req.seat!.session]); throw stop; }
      throw new Stop(400, WRONG_CODE);
    }
    await h.db.tx(async (q) => {
      if (remember) await rememberComputer(h, q, req, reply, p.id);
      await comeIn(h, q, req, reply, p, 'Came in with the phone code');
    });
    return { stage: 'in' };
  });

  app.post('/api/lost-phone', slow(5), async (req) => {
    const p = halfWay(req, 'code');
    await h.db.tx(async (q) => {
      if ((await q('select 1 from messages where about = $1 and done_at is null', [`phone:${p.id}`])).length) return;
      await tell(h, q, { to: 'admins', icon: 'smartphone', tone: 'red', urgent: true, title: `${p.name} lost the phone`, body: 'See the person first, on video or in person.', action: 'See', page: `team/person/${p.id}`, about: `phone:${p.id}` });
      await note(h, q, req, p, 'Said: I lost my phone', true);
    });
    return { ok: true };
  });

  app.post('/api/ask-unlock', slow(5), async (req) => {
    const { email } = F.emailForm.parse(req.body);
    const p = await findPerson(h.db.q, email);
    if (p && (await lockedMs(h, email))) await h.db.tx(async (q) => {
      if ((await q('select 1 from messages where about = $1 and done_at is null', [`unlock:${p.id}`])).length) return;
      await tell(h, q, { to: 'admins', icon: 'lock-open', tone: 'red', urgent: true, byItself: true, title: `${p.name} asks: please unlock`, body: 'Locked after 5 wrong tries.', action: 'Open', page: `team/person/${p.id}`, about: `unlock:${p.id}` });
    });
    return { ok: true }; // always the same answer
  });

  app.post('/api/forgot', slow(8), async (req) => {
    const { email } = F.emailForm.parse(req.body);
    const p = await findPerson(h.db.q, email);
    if (p && p.status !== 'stopped') await h.db.tx(async (q) => {
      if (!p.password_hash) { await post(h, q, p.email, 'open', welcomeLetter(p.name, await newLink(h, q, p.id, 'open'))); return; }
      await post(h, q, p.email, 'reset', {
        title: 'Pick a new password', hello: `Hello ${p.name}!`, lines: ['You asked for a new password.', 'Press the button and pick one.'],
        button: { words: 'Pick a new password', link: await newLink(h, q, p.id, 'reset') }, foot: 'This link works one time only, for 30 minutes. You did not ask? Then do nothing.',
      });
      await note(h, q, req, p, 'Asked for a new password');
    });
    return { ok: true }; // the same answer for everybody
  });

  app.post('/api/link', slow(40), async (req) => {
    const { p, kind } = await readLink(h, h.db.q, F.linkForm.parse(req.body).token);
    return { name: p.name, email: p.email, kind };
  });

  app.post('/api/link/password', slow(40), async (req, reply) => {
    const f = F.setPasswordForm.parse(req.body);
    return h.db.tx(async (q) => {
      const { p, kind } = await readLink(h, q, f.token);
      await savePassword(h, q, p, f.password, f.again);
      await q('update links set used_at = $1 where fingerprint = $2', [at(h.now()), L.fingerprint(f.token)]);
      await q('delete from sessions where person_id = $1', [p.id]);
      await q('delete from computers where person_id = $1', [p.id]);
      await q('delete from wrong_tries where email = $1', [p.email]);
      await note(h, q, req, p, kind === 'open' ? 'Picked a first password' : 'Picked a new password');
      if (kind === 'open' && !p.pin_hash) { await startSession(h, q, req, reply, p.id, 'set-pin', loginDay(h.now())); return { stage: 'set-pin' }; }
      await post(h, q, p.email, 'changed', { title: 'Your password was changed', hello: `Hello ${p.name}!`, lines: ['Your password is new now.', 'It was not you? Tell the Admin at once.'] });
      return { stage: 'sign-in' };
    });
  });

  // ---- connect the phone (first visit)
  app.get('/api/phone-key', async (req) => {
    const p = halfWay(req, 'phone');
    let key = p.phone_key_new ? L.unlock(p.phone_key_new, h.key) : null;
    if (!key) { key = L.newPhoneKey(); await h.db.q('update people set phone_key_new = $1 where id = $2', [L.lock(key, h.key), p.id]); }
    return picture(key, p.email);
  });
  app.post('/api/phone-key', slow(40), async (req, reply) => {
    const p = halfWay(req, 'phone');
    const { code } = F.codeForm.parse(req.body);
    if (!p.phone_key_new) throw new Stop(409, 'Please look at the square again.');
    const locked = await lockedMs(h, p.email);
    if (locked) throw lockedStop(locked);
    if ((await useCode(h, h.db.q, p.id, p.phone_key_new, code)) !== 'ok')
      throw (await wrongTry(h, req, p.email, p, 'Wrong phone code')) ?? new Stop(400, WRONG_CODE);
    await h.db.tx(async (q) => {
      await q("update people set phone_key = phone_key_new, phone_key_new = null, status = 'active' where id = $1", [p.id]);
      await rememberComputer(h, q, req, reply, p.id);
      await note(h, q, req, p, 'Connected a phone');
      await comeIn(h, q, req, reply, p, p.status === 'invited' ? 'Came in for the first time' : 'Came in with the phone code');
    });
    return { stage: 'in' };
  });

  // ---- ask to come in
  app.post('/api/ask', slow(10), async (req) => {
    const f = F.askForm.parse(req.body);
    await h.db.tx(async (q) => {
      const p = await findPerson(q, f.email);
      if (p) { // do not say on the screen that this email is known; tell the owner by email
        if (p.status !== 'stopped') await post(h, q, p.email, 'known', { title: 'You already have a login', hello: `Hello ${p.name}!`, lines: ['Somebody asked to come in with your email.', 'You already have a login, so just sign in.'], button: { words: 'Sign in', link: `${h.address}/sign-in` } });
        return;
      }
      const [r] = await q(`insert into requests (kind, name, email, phone, wants, note, created_at) values ('come_in',$1,$2,$3,$4,$5,$6)
        on conflict (email, kind) where status = 'waiting' do nothing returning id`, [f.name, f.email, f.phone, f.jobs, f.note, at(h.now())]);
      if (!r) return; // already waiting
      await tell(h, q, { to: 'admins', icon: 'door-open', tone: 'amber', byItself: true, title: `${f.name} asks to come in`, body: f.jobs.length === 2 ? 'Leads and clients' : f.jobs[0] === 'member' ? 'To convert leads' : 'To look after clients', action: 'Look', page: 'team', about: `request:${r.id}` });
      await note(h, q, req, { name: f.name }, 'Asked to come in');
    });
    return { ok: true };
  });

  app.post('/api/sign-out', async (req, reply) => {
    if (req.seat) {
      await h.db.q('delete from sessions where fingerprint = $1', [req.seat.session]);
      if (req.seat.stage === 'in') await note(h, h.db.q, req, req.seat.person, 'Signed out');
    }
    reply.clearCookie(names(h).session, { path: '/', secure: !h.local });
    return { ok: true };
  });
}
