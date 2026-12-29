-- Stage 6.1: Platform Match (somebody signs up on FundRaiseo: is it a lead we have?), and the Roadshows a person has finished.

-- The same name or company, no matter how it is written: "N. Jain" and "n jain", "Toy Train Pvt. Ltd." and "TOY TRAIN".
create function name_key(t text) returns text language sql immutable as $$
  select trim(regexp_replace(regexp_replace(lower(coalesce(t, '')), '[''’`]', '', 'g'), '[[:punct:][:digit:][:space:]]+', ' ', 'g')) $$;
create function company_key(t text) returns text language sql immutable as $$
  select regexp_replace(regexp_replace(lower(coalesce(t, '')), '\m(pvt|private|ltd|limited|llp|inc|co|company|india|the|and)\M', ' ', 'g'), '[[:punct:][:space:]]+', '', 'g') $$;
create index on leads (name_key(name)); create index on leads (company_key(company));

create table also_known (                                -- the other phone, email or FundRaiseo account of a person, after two were joined into one
  id bigint generated always as identity primary key,
  lead_id bigint not null references leads(id), twin_id bigint references twins(id),
  kind text not null check (kind in ('phone','email','platform')), value text not null, at timestamptz not null
);
create index on also_known (kind, value); create index on also_known (lead_id);
insert into also_known (lead_id, twin_id, kind, value, at)
  select distinct l.id, t.id, k.kind, k.value, coalesce(t.decided_at, t.created_at) from twins t join leads l on l.id = t.lead_a left join intake i on i.id = t.intake_id
    cross join lateral (values ('phone', t.undo->'a'->>'phone'), ('email', t.undo->'a'->>'email'), ('phone', coalesce(t.undo->'b'->>'phone', i.clean->>'phone')), ('email', coalesce(t.undo->'b'->>'email', i.clean->>'email'))) k(kind, value)
  where t.status = 'joined' and t.undo is not null and l.status <> 'forgotten' and k.value <> '' and k.value is distinct from case k.kind when 'phone' then l.phone else l.email end;

create index on intake ((clean->'platform'->>'ref')) where source = 'platform';
create table forgotten_accounts (mark text primary key);  -- a one-way mark of a FundRaiseo account we had to forget, so the next sync does not bring the person back

create table roadshows_done (                            -- one line for each closed Roadshow and the person who ran it. To look at, not to change.
  id bigint generated always as identity primary key,
  lead_id bigint not null references leads(id), person_id bigint not null references people(id),
  from_at timestamptz not null, closed_at timestamptz not null, how text not null, note text not null default '', stage text not null, look jsonb not null default '{}'
);
create index on roadshows_done (person_id, closed_at desc); create index on roadshows_done (lead_id);
insert into roadshows_done (lead_id, person_id, from_at, closed_at, how, stage)
  select c.lead_id, x.person_id, x.from_at, c.closed_at, c.closed_how, coalesce(c.stage, 'preparation') from clients c join helpers x on x.lead_id = c.lead_id and x.roadshow and x.until_at = c.closed_at join leads l on l.id = c.lead_id where l.status = 'client';
