-- Stage 6: letters, adverts, feedback, health checks, forgetting a person, the sheet copy.
alter table mails add column lead_id bigint references leads(id); alter table mails add column by_person bigint references people(id);
alter table mails add column news boolean not null default false; alter table mails add column opened_at timestamptz; alter table mails add column clicked_at timestamptz; alter table mails add column back_at timestamptz; alter table mails add column sent_at timestamptz;
alter table mails add column stop_key text unique;
create index on mails (created_at desc); create index on mails (lead_id);
create table adverts (id bigint generated always as identity primary key, source text not null, name text not null, spent numeric(12,2) not null default 0, updated_at timestamptz not null, unique (source, name));
create table feedback (id bigint generated always as identity primary key, person_id bigint not null references people(id), words text not null, status text not null default 'new' check (status in ('new','looking','doing','done')), answer text not null default '', at timestamptz not null, changed_at timestamptz);
create table health (id bigint generated always as identity primary key, at timestamptz not null, results jsonb not null);
create table forgotten (lead_id bigint primary key, at timestamptz not null, by_name text not null, why text not null); -- so a restored copy forgets them again
create table sheet_copy (lead_id bigint primary key, line jsonb not null, at timestamptz not null);
create table sheet_wait (lead_id bigint primary key, at timestamptz not null);

-- Every change to a lead goes to the sheet copy, no matter which page made it.
create function lead_to_sheet() returns trigger language plpgsql as $$
begin insert into sheet_wait (lead_id, at) values (new.id, now()) on conflict (lead_id) do update set at = excluded.at; return new; end $$;
create trigger to_sheet after insert or update on leads for each row execute function lead_to_sheet();
