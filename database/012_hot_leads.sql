-- Personal and Admin Hot Leads bookmark table (zero duplicate leads).
create table if not exists hot_leads (
  person_id bigint not null references people(id) on delete cascade,
  lead_id bigint not null references leads(id) on delete cascade,
  note text not null default '',
  created_at timestamptz not null default now(),
  primary key (person_id, lead_id)
);
create index if not exists hot_leads_lead_id_idx on hot_leads (lead_id);
