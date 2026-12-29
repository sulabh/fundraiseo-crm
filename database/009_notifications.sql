-- Notifications: what kind it is, quiet ones (no red number, no pop-up), and what each Admin has read.
alter table messages add column kind text not null default 'update' check (kind in ('action','soon','update','done')), add column quiet boolean not null default false;
update messages set kind = case when urgent or by_itself or tone = 'red' or about is not null then 'action' when tone = 'green' then 'done' else 'update' end;
create index on messages (id desc) where done_at is null;
create index on messages (to_person, id desc);
create table message_reads (                             -- for messages that more than one person sees: who has read it?
  message_id bigint not null references messages(id) on delete cascade,
  person_id bigint not null references people(id) on delete cascade,
  at timestamptz not null default now(), primary key (message_id, person_id)
);
alter table mails add column arrived_at timestamptz, add column late_at timestamptz;   -- the letter is in the mailbox; the letter is held up on its way
alter table clients add column regs jsonb;                                              -- CIN, GST and DPIIT on the platform: approved or not
