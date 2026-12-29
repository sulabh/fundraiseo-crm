-- V1 parity & improvements (Steps 2-8): soft removal, journey statuses, templates, batch sends, FundRaiseo quotes, feedback, ordered rules, team notes, and 10-min call dedupe view.

-- 1. Lead soft removal ("Take out of the list": test, spam, wrong entry — reversible)
alter table leads
  add column removed_at timestamptz,
  add column removed_by bigint references people(id),
  add column removed_reason text not null default '';

-- 2. Client journey status (10 V1 words) & initial readiness capture ("42, now 68")
alter table clients
  add column journey_status text not null default '',
  add column readiness_first int;
update clients set readiness_first = readiness where readiness_first is null and readiness is not null;

-- Seed the 10 journey words if the words table is already populated
insert into words (kind, code, name, place, fixed)
select 'journey', v.code, v.name, v.place, false
from (values
  ('not_started', 'Not started', 1),
  ('platform_setup', 'Platform setup', 2),
  ('docs_pending', 'Docs pending', 3),
  ('demo_done', 'Demo done', 4),
  ('optimised', 'Optimised', 5),
  ('ic_booked', 'IC booked', 6),
  ('followup_pending', 'Follow-up pending', 7),
  ('callback_scheduled', 'Callback scheduled', 8),
  ('on_hold', 'On hold', 9),
  ('completed', 'Completed', 10)
) as v(code, name, place)
where exists (select 1 from words)
on conflict (kind, code) do nothing;

-- 3. Editable email & WhatsApp templates (Points 29, 30, 66)
create table templates (
  code text primary key,
  kind text not null check (kind in ('email', 'whatsapp')),
  name text not null,
  subject text not null default '',
  body text not null,
  news boolean not null default false,
  limit_rule text not null default '' check (limit_rule in ('', 'once_per_lead', 'once_24h')),
  updated_at timestamptz not null default now(),
  updated_by bigint references people(id)
);

insert into templates (code, kind, name, subject, body, news, limit_rule) values
  ('pre_signup', 'email', 'Pre-SignUp', 'Ready to raise funds with FundRaiseo?', E'Hello {{name}},\n\nThank you for connecting with us. FundRaiseo helps founders get fundraising-ready: company papers, pitch deck, financial model, and investor outreach.\n\nCreate your founder profile here and our team will guide you step by step.\n{{note}}', false, 'once_per_lead'),
  ('post_signup', 'email', 'Post SignUp', 'Welcome to FundRaiseo — your next steps', E'Hello {{name}},\n\nWelcome aboard! Your FundRaiseo account is ready. Please complete the first questions and upload your Phase A documents so we can review your readiness.\n{{note}}', false, 'once_per_lead'),
  ('next_steps', 'email', 'Next Steps', 'Your next steps on FundRaiseo', E'Hello {{name}},\n\nGreat speaking with you today. Here are your next steps to keep your fundraising moving forward:\n1. Complete any pending profile questions.\n2. Upload your company documents (CIN, GST, DPIIT).\n3. Let us know once you are ready for review.\n{{note}}', false, 'once_24h'),
  ('class', 'email', 'Free class: a good pitch deck', 'A free class for founders', E'Hello {{name}},\n\nLearn how to make a pitch deck that investors read to the end. It is free, and it takes one hour.\n{{note}}', true, ''),
  ('news', 'email', 'News letter', 'News from FundRaiseo', E'Hello {{name}},\n\nNew help for founders this month: templates, reviews and meetings with investors.\n{{note}}', true, ''),
  ('wa_hello', 'whatsapp', 'Text', '', E'Hi {{name}}, this is {{me}} from FundRaiseo. Trying to reach you regarding your startup fundraising journey. When is a good time to speak?', false, ''),
  ('wa_about', 'whatsapp', 'About FundRaiseo', '', E'Hi {{name}}, this is {{me}} from FundRaiseo. We help founders get investor-ready with pitch decks, financials, data room, and Roadshows. Would you like a quick 10-minute walkthrough?', false, ''),
  ('wa_followup', 'whatsapp', 'Follow up', '', E'Hi {{name}}, following up on our earlier conversation from FundRaiseo. Let me know if you have any questions or would like to schedule a call.', false, '')
on conflict (code) do nothing;

-- 4. Bulk email batch progress (Point 65: Pause / Resume / Stop)
create table mail_batches (
  id bigint generated always as identity primary key,
  template_code text not null,
  note text not null default '',
  lead_ids bigint[] not null default '{}',
  total int not null default 0,
  sent int not null default 0,
  failed int not null default 0,
  status text not null default 'running' check (status in ('running', 'paused', 'stopped', 'done')),
  created_by bigint references people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 5. Quotations & Invoices synced read-only from FundRaiseo Admin (Point 35)
create table quotes (
  id bigint generated always as identity primary key,
  lead_id bigint not null references leads(id) on delete cascade,
  platform_ref text not null,
  kind text not null check (kind in ('quotation', 'invoice')),
  number text not null default '',
  amount numeric(12,2) not null default 0,
  currency text not null default 'INR',
  status text not null default 'draft',
  url text not null default '',
  issued_at timestamptz,
  paid_at timestamptz,
  raw jsonb not null default '{}',
  synced_at timestamptz not null default now(),
  unique (platform_ref, kind)
);
create index on quotes (lead_id, synced_at desc);

-- 6. Feedback enhancements (Points 67-68)
alter table feedback drop constraint if exists feedback_status_check;
alter table feedback
  add column kind text not null default 'idea' check (kind in ('bug', 'idea', 'question')),
  add column page text not null default '',
  add column priority text not null default 'normal' check (priority in ('high', 'normal'));
alter table feedback
  add constraint feedback_status_check check (status in ('new', 'looking', 'doing', 'done', 'on_hold', 'more_info', 'not_applicable'));

-- 7. Ordered field-based allocation rules (Point 72)
alter table give_rules
  add column place int not null default 0,
  add column source text not null default '',
  add column sector text not null default '';

-- 8. Admin-only internal notes on team members (Point 71)
alter table people
  add column admin_note text not null default '';

-- 9. Link intake entries to sync runs for expandable Import log (Point 74)
alter table intake
  add column sync_run_id bigint references sync_runs(id);
create index on intake (sync_run_id) where sync_run_id is not null;

-- 10. Canonical 10-minute deduplicated calls view (Point 54)
-- Two entries of kind='call' for the same lead within 10 minutes count as one call.
create or replace view calls_deduped as
select c.*
from (
  select *,
    lag(at) over (partition by lead_id order by at, id) as prev_at
  from calls
  where kind = 'call'
) c
where c.prev_at is null or c.at - c.prev_at >= interval '10 minutes';
