-- Stage 6: sending letters, and the phone that buzzes.
alter table mails add column message_id text; alter table mails add column tries int not null default 0; alter table mails add column error text not null default '';
create index on mails (message_id); create index on mails (status) where status = 'waiting';
create table buzz (                                      -- phones that want a buzz for urgent messages
  endpoint text primary key, person_id bigint not null references people(id) on delete cascade, their_key text not null, their_secret text not null, created_at timestamptz not null
);
create index on buzz (person_id);
alter table messages add column buzzed_at timestamptz;
