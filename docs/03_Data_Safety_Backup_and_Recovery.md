# FundRaiseo CRM: Data Safety, Backup and Recovery Plan

Dec 11, 2026 · @Tech Samvedanam

## Goal: rebuild everything from the Master data

If the app is deleted, corrupted or hacked, you must be able to stand up a new one from the Master data alone and lose nothing. That is a stronger promise than "we keep a Google Sheet", so this plan states it as measurable targets.

| Target | Value | Meaning |
| --- | --- | --- |
| Recovery point objective (RPO), database | 5 minutes or less | At most 5 minutes of entries can be lost if the database fails |
| RPO, Master sheet copies | 24 hours or less | Worst case, an independent copy is one day old |
| Recovery time objective (RTO), app on a server | 4 hours or less | Time to bring the app back on fresh infrastructure |
| Rebuild from Master only | 1 working day | Time to recreate the database and app from the sheet and the code |
| Restore test | Every quarter, with evidence | An untested backup is treated as no backup |

The rule behind these numbers is three copies of the data, on two kinds of storage, with at least one copy in a different account and a different provider from the live system. A copy inside the same Google account is one deletion or one account takeover away from being gone.

## Master and Member sheets as the system of record

Your instinct is right: keep a Master sheet and Member sheets, and make sure the app can be rebuilt from them. Three changes make it hold up in the situations you named (destroyed, corrupted, hacked).

| Today | Recommended |
| --- | --- |
| Master sheet owned by the working team's account | Master is owned by a locked-down vault account that nobody uses day to day, shared read-only with the app's service account |
| Member sheets edited directly | Member sheets are generated views of the Master (each member sees only their own leads); the app writes them, people do not |
| Backup is the same account's version history | Independent nightly copies in a second account and an encrypted export to a different provider |
| Sheet columns defined by whoever edits | A Schema tab lists every column, type and allowed value; the rebuild reads it |
| A deleted row is gone | Deletes are marked, never removed, with who and when |

With the database in place, the Master becomes an append-friendly ledger: every lead and every change is written there by the worker. If the database or the app is lost, the ledger plus the code repository are enough to rebuild everything.

## Database as the operational layer: how saving and syncing work

&#91;embedded content: sync flow · database first, sheet second\]

Your proposed order was sheet, then database, then app. Recommended instead is the reverse for everyday work: the app saves to the database, and a worker writes to the sheet afterwards. A person saving a note waits only for the database, which takes a few milliseconds, not for Sheets, which can take seconds and is capped at 60 writes a minute.

Where your order still applies is the way in for leads. Anything that lands in the Master sheet from outside (for example a Zapier row for LinkedIn) is picked up by the ingestion service, checked, and moved into the database. Apps Script is not the bridge in either direction; it can stay as a thin helper for sheet-side buttons if you want them.

Because the sheet is written by the worker through an outbox, a Sheets outage never blocks the team, and the database always knows what has not reached the sheet yet.

## Backup tiers, RPO and RTO

RPO is how much recent work can be lost; RTO is how long recovery takes. Targets are proposed, for you to confirm.

| Tier | What | Where | Frequency | Loss if used (RPO) |
| --- | --- | --- | --- | --- |
| 1 | Database point-in-time recovery | Managed Postgres | Continuous | Minutes |
| 2 | Master Sheet ledger | Vault Google account | Every change, batched | Minutes |
| 3 | Full copy of the Master | Second Google account | Nightly | Up to 1 day |
| 4 | Encrypted export (data and code) | A different provider, with immutability so it cannot be altered | Nightly, kept 30 days plus monthly for a year | Up to 1 day |

Recovery time targets: lost app server, under 2 hours; lost database, under 4 hours; lost Google account, under 1 day from tier 4. A restore drill every quarter proves these numbers; an untested backup is only a hope.

## Rebuild runbook

If the app is destroyed, corrupted or hacked, the rebuild goes in this order. It is written now so nobody has to invent it in a crisis.

1. Declare the incident, pause imports, and sign everyone out.
2. Rotate every secret: API keys, Script Properties, service accounts, the database password.
3. Choose the restore point: the last moment before the damage, found from the Security Log.
4. Stand up a clean server and database from the infra code in the repository.
5. Restore the database from point-in-time recovery; if it is lost, rebuild it by replaying the Master ledger in order.
6. Run reconciliation: row counts and checksums per tab against the Master.
7. Re-create the Member views from the database.
8. Test with a few real users, then reopen access and resume imports.
9. Write the review and update this runbook.

## Consistency, reconciliation and conflict rules

| Rule | Detail |
| --- | --- |
| One writer per field | The app writes lead fields; the platform sync writes platform fields; the sheet is never edited by hand except in an emergency |
| Outbox | Each database change is queued and written to the sheet in order, retried until it succeeds |
| Version stamp | Each lead carries a version number; a write on an old version is refused and shown to the user, so nothing is silently overwritten |
| Nightly reconciliation | Compare counts and a checksum per tab between database and Master; differences go to the admin with the rows named |
| Hand edits in the sheet | Detected on reconciliation and either adopted through a reviewed import or reverted, never mixed in silently |
| Deleted records | Marked deleted in both places, erased only by the retention rule |
