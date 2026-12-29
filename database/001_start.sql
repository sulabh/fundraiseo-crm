-- Stage 1: people, sign-in, asking to come in, messages, security log.
create table people (
  id bigint generated always as identity primary key,
  name text not null,
  email text not null unique check (email = lower(email)),
  phone text,
  status text not null default 'invited' check (status in ('invited','active','stopped')),
  jobs text[] not null default '{}' check (jobs <@ array['member','delight','admin']),
  papers jsonb not null default '{"level":"basic","papers":"no","dataRoom":"no","letter":"no"}',
  password_hash text,
  phone_key text,                 -- secret of the code app, locked with the app key
  phone_key_new text,             -- a new phone that is not confirmed yet
  phone_key_step bigint not null default 0, -- last code used, so a code works one time only
  night boolean not null default false,
  created_at timestamptz not null default now(),
  last_in_at timestamptz
);
create table old_passwords (
  id bigint generated always as identity primary key,
  person_id bigint not null references people(id) on delete cascade,
  password_hash text not null,
  created_at timestamptz not null default now()
);
create index on old_passwords (person_id, created_at desc);

-- One-time links in emails. Only a fingerprint of the link is kept.
create table links (
  fingerprint text primary key,
  person_id bigint not null references people(id) on delete cascade,
  kind text not null check (kind in ('open','reset')),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index on links (person_id);

-- Sign-ins. stage: 'code' or 'phone' = half way, 'in' = signed in.
create table sessions (
  fingerprint text primary key,
  person_id bigint not null references people(id) on delete cascade,
  stage text not null check (stage in ('code','phone','in')),
  computer text not null default '',
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index on sessions (person_id);

-- Computers that do not need the phone code for 30 days.
create table computers (
  fingerprint text primary key,
  person_id bigint not null references people(id) on delete cascade,
  computer text not null default '',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index on computers (person_id);

create table wrong_tries (
  email text primary key,
  tries int not null default 0,
  last_at timestamptz not null default now(),
  locked_until timestamptz
);

create table requests (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('come_in','more')),
  person_id bigint references people(id) on delete cascade,
  name text not null, email text not null, phone text,
  wants text[] not null, note text not null default '',
  status text not null default 'waiting' check (status in ('waiting','yes','no')),
  created_at timestamptz not null default now(),
  decided_at timestamptz, decided_by bigint references people(id)
);
create unique index one_open_request on requests (email, kind) where status = 'waiting';

-- A message stays until it is done. to_person is empty for a message to all Admins.
create table messages (
  id bigint generated always as identity primary key,
  to_person bigint references people(id) on delete cascade,
  urgent boolean not null default false,
  icon text not null, tone text not null default 'purple',
  title text not null, body text not null default '',
  action text not null default 'OK', page text,
  about text,                     -- what it is about, so it can be closed when the work is done
  by_itself boolean not null default false, -- true = only goes away when the work is done
  created_at timestamptz not null default now(),
  done_at timestamptz, done_by bigint references people(id)
);
create index on messages (to_person) where done_at is null;

create table mails (
  id bigint generated always as identity primary key,
  to_email text not null, kind text not null,
  subject text not null, letter jsonb not null,
  status text not null default 'waiting' check (status in ('waiting','practice','sent','failed')),
  created_at timestamptz not null default now()
);

create table settings (name text primary key, value jsonb not null, changed_at timestamptz not null default now());

create table security_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  person_id bigint, who text not null, what text not null,
  look boolean not null default false,
  address text not null default '', computer text not null default ''
);
create index on security_log (at desc);

-- Nobody can change or delete the security log, not even an Admin.
create function security_log_is_forever() returns trigger language plpgsql as $$
begin raise exception 'The security log cannot be changed.'; end $$;
create trigger no_change before update or delete on security_log for each row execute function security_log_is_forever();
create trigger no_empty before truncate on security_log for each statement execute function security_log_is_forever();
