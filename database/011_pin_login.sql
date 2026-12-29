-- Daily password + static personal PIN unlock with 2-minute inactivity lock.
alter table people add column if not exists pin_hash text;
alter table sessions add column if not exists password_day text;

-- Allow the new 'pin' (locked waiting for PIN) and 'set-pin' (first-time PIN setup) stages.
alter table sessions drop constraint if exists sessions_stage_check;
alter table sessions add constraint sessions_stage_check check (stage in ('code', 'phone', 'pin', 'set-pin', 'in'));
