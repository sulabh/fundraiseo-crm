-- Stage 2 to 4: leads, calls, the front gate for new leads, rules and lists.
alter table people add column takes text[] not null default '{linkedin,meta}';  -- lead sources
alter table people add column most_a_day int not null default 15 check (most_a_day between 0 and 200);
alter table people add column away boolean not null default false;
alter table messages add column told_at timestamptz;
alter table security_log add column kind text not null default 'in' check (kind in ('in','paper','change'));

create table leads (
  id bigint generated always as identity primary key,   -- the lead number. Never used twice.
  name text not null, company text not null default '',
  email text check (email = lower(email)), phone text, phone_raw text not null default '',
  source text not null, met_at text not null default '', campaign text not null default '',
  about text not null default '', stage text not null default '', sector text not null default '', raising text not null default '',
  website text not null default '', linkedin text not null default '', important text not null default 'normal',
  status text not null default 'open' check (status in ('asked','open','review','client','rejected','joined','forgotten')),
  owner_id bigint references people(id), brought_by bigint references people(id),
  registered_at timestamptz not null, added_at timestamptz not null, given_at timestamptz,
  calls int not null default 0, missed int not null default 0,
  last_call_at timestamptz, last_result text, next_on date,
  back_note text not null default '',
  reject_why text, reject_note text not null default '', rejected_by bigint references people(id), rejected_at timestamptz,
  joined_into bigint references leads(id),
  news_ok boolean not null default true, bad_email boolean not null default false,
  on_platform boolean not null default false
);
create index on leads (owner_id, status); create index on leads (status, registered_at); create index on leads (email); create index on leads (phone); create index on leads (brought_by);

create table calls (
  id bigint generated always as identity primary key,
  lead_id bigint not null references leads(id), person_id bigint not null references people(id),
  at timestamptz not null, job text not null default 'member' check (job in ('member','delight','admin')),
  kind text not null default 'call', result text, note text not null default '', next_on date,
  key text unique                                        -- a call saved without internet is sent once, also when it is sent two times
);
create index on calls (lead_id, at desc); create index on calls (person_id, at desc); create index on calls (at desc);

create table events (
  id bigint generated always as identity primary key,
  lead_id bigint not null references leads(id), at timestamptz not null,
  icon text not null, tone text not null default 'purple', what text not null, detail text not null default ''
);
create index on events (lead_id, at desc);

create table words (                                     -- the words you can pick in every list
  kind text not null, code text not null, name text not null, place int not null default 0, fixed boolean not null default false, primary key (kind, code)
);
create table next_steps (result text primary key, says text not null, wait text not null check (wait ~ '^(\d{1,2}|asked|meeting)$'), place int not null);
create table give_rules (id bigint generated always as identity primary key, words text not null, person_id bigint not null references people(id) on delete cascade, works boolean not null default true);

create table intake (                                    -- every new lead, exactly as it came
  id bigint generated always as identity primary key,
  source text not null, ref text not null, raw jsonb not null, clean jsonb not null default '{}',
  got_at timestamptz not null, status text not null default 'waiting' check (status in ('waiting','added','noted','held','ignored','bad')),
  lead_id bigint references leads(id), why text not null default '', unique (source, ref)
);
create index on intake (status);
create table twins (                                     -- the same person two times?
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('door','list')), intake_id bigint references intake(id), lead_a bigint not null references leads(id), lead_b bigint references leads(id),
  why text not null, status text not null default 'waiting' check (status in ('waiting','joined','different','ignored','undone')),
  undo jsonb, created_at timestamptz not null, decided_at timestamptz, decided_by bigint references people(id)
);
create unique index one_pair on twins (lead_a, lead_b) where kind = 'list';
create table syncs (source text primary key, state text not null default 'good' check (state in ('good','broken','off')), last_ok_at timestamptz, last_try_at timestamptz, error text not null default '', bookmark text not null default '');
create table sync_runs (id bigint generated always as identity primary key, source text not null, at timestamptz not null, got int not null default 0, fresh int not null default 0, known int not null default 0, ok boolean not null default true, error text not null default '');
create index on sync_runs (at desc);

create function india_day(t timestamptz) returns date language sql stable as $$ select (t at time zone 'Asia/Kolkata')::date $$;
-- The colour of an open lead. One place only, used by every page and every number.
create function lead_colour(calls int, last_call timestamptz, result text, missed int, next_on date, today date, quiet_after int) returns text language sql stable as $$
  select case when calls = 0 then 'new'
    when today - india_day(last_call) >= quiet_after then 'quiet'
    when missed >= 3 or today - next_on > 2 then 'red'
    when result in ('interested','later','meeting','join') then 'green'
    else 'amber' end $$;
