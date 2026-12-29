-- Google Meet links are made by the app, on the shared team calendar.
alter table meetings add column event_id text; alter table meetings add column told_at timestamptz; -- told_at: the letter with the link went out
