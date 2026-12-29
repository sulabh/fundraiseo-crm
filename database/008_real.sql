-- Stage 7: the real leads. The team works by Lead ID (20261201LI30), so the Lead ID is THE number of a lead: never changed, never used twice.

-- The logic of the Lead ID, agreed on 25 December 2026: day (Indian time) + where from + running number of that day and place.
-- LI LinkedIn, FB Facebook, IG Instagram, FR FundRaiseo platform, PREL pre-registration, AD everything else. The day is the day of the form;
-- for FundRaiseo the day we saw the person first, and for people added by hand the day they were added.
create table lead_codes (code text primary key check (code ~ '^\d{8}[A-Z]{2,5}\d+$'), lead_id bigint not null references leads(id) on delete cascade); -- every Lead ID that was ever given
create table code_last (day text not null, kind text not null, last int not null, primary key (day, kind));                                              -- the highest number of each day and place
create function code_kind(source text) returns text language sql immutable as $$
  select case source when 'linkedin' then 'LI' when 'facebook' then 'FB' when 'instagram' then 'IG' when 'platform' then 'FR' when 'prereg' then 'PREL' else 'AD' end $$;
create function next_code(d date, k text) returns text language sql as $$
  insert into code_last as c (day, kind, last) values (to_char(d, 'YYYYMMDD'), k, 1) on conflict (day, kind) do update set last = c.last + 1 returning day || kind || last $$;

alter table leads add column code text;
alter table leads add column version int not null default 1;   -- two people cannot write over each other
create function lead_before() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.code is null then new.code := next_code(india_day(case when code_kind(new.source) in ('LI','FB','IG','PREL') then new.registered_at else new.added_at end), code_kind(new.source)); end if;
  else
    if new.code is distinct from old.code and old.code is not null then raise exception 'A Lead ID never changes.'; end if;
    if row(new.name, new.company, new.phone, new.email, new.source, new.about, new.stage, new.sector, new.raising, new.website, new.linkedin, new.important) is distinct from
       row(old.name, old.company, old.phone, old.email, old.source, old.about, old.stage, old.sector, old.raising, old.website, old.linkedin, old.important) then new.version := old.version + 1; end if;
  end if;
  return new;
end $$;
create trigger lead_first before insert or update on leads for each row execute function lead_before();
create function lead_code_kept() returns trigger language plpgsql as $$ -- refuses an ID that was given before, also to a rejected or a joined person
declare m text[] := regexp_match(new.code, '^(\d{8})([A-Z]+)(\d+)$');
begin
  insert into lead_codes (code, lead_id) values (new.code, new.id);
  insert into code_last as c (day, kind, last) values (m[1], m[2], m[3]::int) on conflict (day, kind) do update set last = greatest(c.last, excluded.last);
  return new;
end $$;
do $$ declare l record; begin -- leads that are here already get their ID, the oldest first
  for l in select id, source, registered_at, added_at from leads order by registered_at, id loop
    update leads set code = next_code(india_day(case when code_kind(l.source) in ('LI','FB','IG','PREL') then l.registered_at else l.added_at end), code_kind(l.source)) where id = l.id;
  end loop;
end $$;
insert into lead_codes (code, lead_id) select code, id from leads;
alter table leads alter column code set not null;
create unique index one_code on leads (code);
create trigger lead_code after insert on leads for each row execute function lead_code_kept();

create table owners (                                    -- who had this lead, from when until when. An empty "from" = before the app wrote it down
  id bigint generated always as identity primary key, lead_id bigint not null references leads(id) on delete cascade, person_id bigint not null references people(id),
  from_at timestamptz, until_at timestamptz, given_by text not null default ''
);
create index on owners (lead_id, id); create index on owners (person_id) where until_at is null;
create function lead_owner() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    if new.owner_id is not distinct from old.owner_id then return new; end if;
    update owners set until_at = coalesce(new.given_at, now()) where lead_id = new.id and until_at is null;
  end if;
  if new.owner_id is not null then insert into owners (lead_id, person_id, from_at) values (new.id, new.owner_id, new.given_at); end if;
  return new;
end $$;
insert into owners (lead_id, person_id, from_at) select id, owner_id, given_at from leads where owner_id is not null;
create trigger lead_owner_kept after insert or update of owner_id on leads for each row execute function lead_owner();

create table consents (                                  -- what a person allows, when, and where they said it
  id bigint generated always as identity primary key, lead_id bigint not null references leads(id) on delete cascade,
  what text not null check (what in ('calls','email','whatsapp')), yes boolean not null, said_in text not null default '', at timestamptz not null default now()
);
create index on consents (lead_id, id);
create function lead_consent() returns trigger language plpgsql as $$
begin if new.news_ok is distinct from old.news_ok then insert into consents (lead_id, what, yes, said_in) values (new.id, 'email', new.news_ok, 'adverts by email'); end if; return new; end $$;
create trigger lead_consent_kept after update of news_ok on leads for each row execute function lead_consent();

alter table clients add column level text not null default '', add column raising_when text not null default '', add column review text not null default '', add column sfq int, add column fit int;

create function is_call(kind text, result text) returns boolean language sql immutable as $$ select kind = 'call' or (kind = 'old' and result is not null) $$; -- 'old': a call from before the call log, written down when the Google Sheet was read

create table old_sheet (                                 -- every line of the old Google Sheets, exactly as it was. Never the passwords
  book text not null, tab text not null, line int not null, code text, cells jsonb not null, primary key (book, tab, line)
);
create index on old_sheet (code);
create table readings (id bigint generated always as identity primary key, read_at timestamptz not null, in_at timestamptz not null, counts jsonb not null); -- each time the Google Sheet was read, with the count list

insert into words (kind, code, name, place, fixed) select 'source', 'prereg', 'Pre-registration', 9, true where exists (select 1 from words) on conflict do nothing;
