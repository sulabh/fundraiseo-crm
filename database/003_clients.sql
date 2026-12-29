-- Stage 5: clients, Roadshow, Investor MIS, meetings.
create table clients (
  lead_id bigint primary key references leads(id),
  platform_ref text unique, onboarded_at timestamptz, checks jsonb not null default '{}', missing text[] not null default '{}',
  profile int not null default 0, readiness int not null default 0, phases jsonb not null default '[]', late_steps text[] not null default '{}',
  last_active_at timestamptz, nda_at timestamptz,
  asked_at timestamptz, client_signed_at timestamptz, we_signed_at timestamptz,
  stage text check (stage in ('preparation','outreach','meetings','checks','termsheet','closing')), stage_at timestamptz, closed_at timestamptz, closed_how text not null default '',
  papers jsonb not null default '[]', quiet_told_at timestamptz, next_says text not null default '', next_on date
);
create table news (id bigint generated always as identity primary key, lead_id bigint not null references leads(id), at timestamptz not null, what text not null);
create index on news (lead_id, at desc);
create table helpers (                                   -- who helps this client, and with what. Given by name, by the Admin.
  id bigint generated always as identity primary key,
  lead_id bigint not null references leads(id), person_id bigint not null references people(id),
  roadshow boolean not null default false, mis boolean not null default false, papers jsonb not null,
  from_at timestamptz not null, until_at timestamptz, given_by bigint references people(id), seen_at timestamptz, check (roadshow or mis)
);
create unique index one_helper on helpers (lead_id, person_id) where until_at is null; create index on helpers (person_id) where until_at is null;
create table investors (
  id bigint generated always as identity primary key, lead_id bigint not null references leads(id),
  name text not null, kind text not null default 'Fund', person text not null default '', reach text not null default '',
  status text not null default 'Not asked yet', last_on date, next_step text not null default '', next_on date,
  by_team boolean not null default true, by_name text not null, created_at timestamptz not null, updated_at timestamptz not null, gone_at timestamptz
);
create unique index one_investor on investors (lead_id, lower(name)) where gone_at is null;
create table investor_changes (id bigint generated always as identity primary key, investor_id bigint not null references investors(id), at timestamptz not null, who text not null, place text not null check (place in ('CRM','FundRaiseo')), field text not null, before text not null default '', after text not null default '');
create index on investor_changes (investor_id, at desc);
create table to_platform (id bigint generated always as identity primary key, at timestamptz not null, what text not null, body jsonb not null, sent_at timestamptz, error text not null default '');
create table meetings (
  id bigint generated always as identity primary key, lead_id bigint not null references leads(id), investor_id bigint references investors(id),
  person_id bigint not null references people(id), starts_at timestamptz not null, how text not null, place text not null default '', who text not null default '',
  status text not null default 'booked' check (status in ('booked','done','cancelled')), outcome text not null default '', reminded_at timestamptz
);
create index on meetings (starts_at); create index on meetings (lead_id);
