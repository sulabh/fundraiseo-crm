# What the CRM needs from the FundRaiseo platform team

Prepared 24 Dec 2026 for V2 of the FundRaiseo Lead Management CRM. Based on a names-only field check of 25 founders (50 founders for Investor Connect). No client data was read into this list.

## Must have, in this order

1. **Write access for the Investor MIS.** Our connection can only read today. The CRM must be able to add a line, change a line and remove a line, one at a time and in a batch (file import). Each line needs a fixed ID, "last changed at", and "last changed by" (client or team member). Please say how you want a clash handled; our rule is that the newest change stays and the old value is kept in the history.
2. **The columns of the Investor MIS.** `investor_mis[]` exists in the API, but none of the 25 founders had any line, so we could not see its columns. Please send the full list: name, type, whether it is required, and the allowed values for each drop-down. The CRM template will use exactly the same columns.
3. **One test founder with sample data**: a few Investor MIS lines, a requested Roadshow signed by both sides, and one investor connect request and access record.
4. **A safe way to open a file.** The data room list is complete (name, category, versions, review status), but there is no way to open a file. We need a short-lived link per file, view-only where possible, and a separate permission for download.
5. **The Roadshow.** `roadshow` has status, both signature dates, progress note, review notes and a reference. Please send: every possible status and what it means; whether a request can exist before the letter is signed; where the signed engagement letter file is; and whether the CRM may write the stage and progress note back.

## Good to have

6. **A message when something changes** (webhook) for: Investor MIS line changed, Roadshow requested, letter signed, new file in the data room, milestone finished. Without it the CRM has to ask again and again.
7. **A longer look-back.** The API refuses dates older than 31 days. For the first load we need all founders, or a full export once.
8. **Last login.** Is `last_active_at` or `activity_summary.last_founder_activity_at` the real last visit of the founder?
9. **The first questions.** `onboarding.completed_at` is filled for 24 of 25 founders, but the answers are empty for all 25: business model, revenue status, funding history, geographic focus, fundraising intent, startup type. Are the answers saved under another name?
10. **Meetings.** Does the platform keep investor meetings? If yes, where?

## Please confirm

11. Does the founder agreement allow our team to open the data room and the documents?
12. Does the platform keep a log of who opened which file? The CRM will keep its own.

## Already available, nothing needed

- Milestones one by one: title, phase, status, target date, finished date, optional, parked.
- Data room file list: category, checklist item, versions, review status, "managed by roadshow".
- NDA signed and date; CIN, GST and DPIIT status, number and certificate status.
- Profile completion, scores, fundraising ask and timeline, website, phone, team with LinkedIn links.
- Activity events and the last founder activity.
- AI review status and score, profile review status, service orders, credits and payments.
