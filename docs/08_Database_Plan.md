# FundRaiseo CRM V2: Database plan

Live document with the drawing: https://claude.ai/artifact/TEpvcsCKUS1RyxEpXc48H8

Dec 25, 2026 · @Tech Samvedanam

**Built and tested on 25 December 2026, for this Mac only.** The CRM works on a real PostgreSQL database with all leads and data of the Google Sheet. The database on your Mac is made by itself the first time you start the CRM. The Google Sheet was only read. Nothing in it was changed. The team stays in the old app and the Google Sheet until the new CRM is online.

## What is in the Google Sheet today

The Master Sheet has 31 tabs, but only 16 hold real data. The numbers below were read on 25 December 2026.

| Kind of tab | Tabs | Which ones | Into the database? |
| --- | --- | --- | --- |
| Real data | 16 | Leads (517 lines), Rejected Leads (96), Call Log (668), Platform Sync Data (63), Admin founders (64), Email Log (413), Email Events (843), Notifications (440), Assignment Log (1,064), Import Log (430), Security Log (91), Cleanup Log (28), Held Duplicates (14), Not Duplicates (1), Feedback (1), App Users (6) | Yes |
| Rules and lists | 4 | Settings, Allocation Rules, Next Step Rules, Feedback Settings | Yes, as rules |
| Copies and calculated pages | 6 | Dashboard, Leads by RAG, Daily Calls, Lead History, OnBoarded Clients, Source Totals | No. The app works them out |
| Empty | 3 | Pending Leads, Website Docs, Platform Sector Map | Nothing to move |
| Old helpers | 2 | Perf Log, One-Time Cleanup | Only into the archive |

The second sheet (Meta + LinkedIn Leads Form) holds 113 Meta entries, one of them a test, and 362 LinkedIn entries.

## What the Sheet teaches us

A sheet lets anybody type anything in any cell. A database checks every line before it is saved.

| Found in the Sheet | How the database stops it |
| --- | --- |
| The same person can stand in up to 6 tabs, so copies can differ | One person is one line. All other tables point to it by number |
| 96 rejected lines are only 62 people. 4 of their Lead IDs stand there two times, and some of the people are also in Leads | Rejected is only a status. The Lead ID is given by the database and never used twice |
| 75 columns in Leads: 12 are empty and 4 are almost empty | Only columns that are used. The rest goes to the archive |
| 3 leads have a whole remark in the Status cell | Status can only be one of the fixed words |
| Phones are written in several ways (425 with +91, 68 without the plus, 7 with 10 numbers, 5 others) | One form for all, like +919000000101. I tested the cleaning: 504 of 505 come out right, 1 needs a look, 12 leads have no phone |
| Money wanted is written in 47 ways in 96 leads | Kept as it was typed. Nobody guesses a number |
| 74 leads have words or a status that the Call Log does not know | They are one line in the story, marked “before the call log began” or “note in the old Sheet” |
| 1,062 of 1,064 lines in the Assignment Log have no date | From day one the database writes who had the lead, from when and until when |
| Typed and calculated columns stand next to each other | Colours, late days and counts are worked out by the app |
| The platform sends 28 different sector numbers without names | Needs the list of names from the platform team |

## The table format

A table is like a tab, but with fixed columns. Each table keeps one kind of thing, and each line has its own number.

*Diagram: One line for each person, and everything else hangs on it (the tables of the CRM database · main ones only)*

At the door\
intake · every entry, exactly · as it came\
twins · same person two times? · the Admin decides\
leads · one line for each person · name, company, phone · email, where from, status · who calls, next call day · also\_known · other phones · lead\_codes · every Lead ID · consents · what they allow\
The story · calls · calls and notes · events · what happened · owners · who had them · mails · letters, opened? · meetings · day and result\
When the person is a client · clients · facts from FundRaiseo, · Roadshow stage · helpers · who helps them, · and may see what · investors · the Investor MIS, · every change kept · roadshows\_done · finished Roadshows, · only to look at\
The team · people, sessions, computers, · requests, messages · The rules · words, next\_steps, give\_rules, · settings, syncs, adverts · The safety · security\_log, forgotten, · health, sheet\_copy, old\_sheet

The four new tables are built: `lead_codes` (every Lead ID that was ever given), `consents`, `owners` and `old_sheet`. Two small helpers came with them: `code_last` (the highest number of each day and place) and `readings` (each time the Google Sheet was read, with the count list).

**One example, with an invented person.** In the Sheet, Riya is copied into several tabs. In the database she is written one time, and the other tables only point to her.

| Table | What it keeps for Riya |
| --- | --- |
| leads | 20261201LI30, Riya Shah, Mango Lamp, +919000000101, riya@example.com, linkedin, open, Rohan, next call 28 December |
| lead\_codes | 20261201LI30 is Riya. So is 20261205LI12, the second form she filled |
| intake | The LinkedIn form, exactly as it came, is Riya |
| calls | Riya, Rohan, 24 December 11:30, interested, “Likes the idea” |
| calls | Riya, Rohan, 26 December 16:05, no answer |
| owners | Riya, Rohan, from 1 December until now, given by the app |
| mails | Riya, Welcome letter, sent 2 December, opened 3 December |

## The Lead ID

The team works by Lead ID, so the Lead ID is THE number of a lead. It is on every page, and the search finds it.

- **Day + where from + running number:** 20261201LI30 is the 30th LinkedIn lead of 1 December 2026.
- **Where from:** LI LinkedIn, FB Facebook, IG Instagram, FR our platform, PREL pre-registration, AD added by hand.
- **The day** is the day of the form, in Indian time. For our platform it is the day we saw the person first, and for people added by hand the day they were added.
- **Unique:** the database refuses a Lead ID that was given before, also to a rejected or joined person. The next number is always one higher than the highest one ever used.
- **It never changes,** also when the source is corrected later.
- **One person with two Lead IDs:** one stays, the other one points to it. Both can be searched.

## The main tables

The database gets 572 people: 433 open, 15 waiting for the Admin, 32 clients and 92 rejected. 37 more Lead IDs belong to one of these people. These are the counted lines of the reading of 25 December 2026, 01:55.

| Table | One line is | Most important columns | Lines now |
| --- | --- | --- | --- |
| leads | one person | Lead ID, name, company, phone, email, source, status, who calls, next call day, came in on | 609 (572 people and 37 joined Lead IDs) |
| calls | one call or note | which lead, who, when, result, words, next call day | 601 (499 calls, 28 client updates, 74 notes from before the call log) |
| events | one thing that happened | which lead, when, what | 798 |
| owners (new) | one stretch of time with one member | which lead, who, from, until, given by | 605 |
| lead\_codes (new) | one Lead ID that was ever given | Lead ID, which lead | 609 |
| consents (new) | one yes or no | which lead, for calls, email or WhatsApp, from where, when | 2 (4 letters, but only 2 people pressed unsubscribe) |
| intake | one entry from a form or a feed | where from, its own ID there, exactly as it came, cleaned | 480 |
| twins | one question “same person?” | the two sides, why, what the Admin decided | 5 open Platform Matches, 8 that were decided before |
| clients | the FundRaiseo facts of one person | profile, readiness, phases, last active, Roadshow stage, letter dates | 56 |
| helpers, investors, meetings | who helps, one investor, one meeting | who, status, next step, day | 0, they start in the new app |
| mails | one letter | to whom, which letter, sent, opened, clicked, came back | 413 |
| people | one team member | name, email, jobs, may see what, away | 5 |
| old\_sheet (new) | one line of the old Sheet, as it was | which tab, which line, all cells | 7,862, every line of all 34 tabs, without the password cells |

## Where each column of the Leads tab goes

All 75 columns have a place. 45 become real columns, 13 are worked out by the app, and 17 are old or empty and stay only in the archive.

| Goes to | Columns | Which ones |
| --- | --- | --- |
| leads | 17 | Source, Date received, Name, Company, Email, Phone, Funding stage, Sector, Funding target, Campaign, Priority, Assigned to, Status, Next follow-up date, LinkedIn profile, Added to CRM on, Assigned on |
| intake | 7 | Old ID (it is the ID at LinkedIn or Meta), Ad ID, Ad campaign ID, Ad account ID, Form ID, Form name, Funding reason |
| clients | 6 | Profile completion, Readiness score, On platform, Phase A docs, Admin verified date, Verified by |
| calls | 4 | Latest remark, Journey status, Journey next follow-up, Journey last updated |
| twins | 4 | Platform match status, flagged on, Admin note to member, Platform details |
| also\_known | 3 | Additional phone numbers, Additional emails, Matched platform email |
| lead\_codes | 2 | Lead ID, Merged lead IDs |
| consents and helpers | 2 | Contact consent, Customer Delight assigned on |
| Worked out by the app | 13 | Last call, Interactions logged, Days since last contact, Suggested next step, Follow-up gap, Follow-up due, Follow-up state, Lead score, RAG, RAG reason, RAG order, Counts as onboarded, First update done on |
| Only in the archive | 17 | Lead type (always “Fresh Lead”), Batch, Call status (latest), Planned call date, Tracker onboarding status, Attempts, Demo done, Profile optimised, Readiness before, Readiness after, Investor Connect booked, Investor Connect date, Bug reported, Bug details, Bounty credits, Credits added, RAG override |

The new app has no Lead score. The colour and the waiting days decide who is called first. On the page of a lead the Admin can press “See the line in the old Sheet”: there are all old columns, exactly as they were.

**The status words change like this:**

| In the Sheet | Leads now | In the database |
| --- | --- | --- |
| New | 236 | Open, no call yet |
| Called - No Answer | 103 | Open, last call: no answer |
| Called - Busy/Call-Waiting | 5 | Open, last call: busy |
| Connected - Interested | 44 | Open, last call: interested |
| Follow-up Pending | 40 | Open, last call: call back later |
| Callback Scheduled | 2 | Open, last call: call back later |
| Converted / Sent for Approval | 15 | Waiting for the Admin |
| Converted / OnBoarded | 32 | Client |
| Not Interested | 23 | Rejected: not interested |
| Invalid Contact | 14 | Rejected: wrong number |
| A remark in the Status cell | 3 | Open. The words become a note |

## How the data is kept

- **One fact, one place.** A phone number is written one time. If it changes, it is right on every page.
- **Everything is linked by number.** A call can only belong to a lead that exists.
- **All or nothing.** Saving a call changes several tables. Either all of it is saved, or none of it.
- **Nothing is deleted.** Rejected and joined people only change their status. Only “Forget a person” really removes somebody.
- **History stays.** The security log cannot be changed or deleted, not even by an Admin.
- **Fixed words.** Status, result, source, stage and sector come from lists. The Admin changes the lists in the app.
- **Time.** Times are saved in one world time and shown in Indian time.
- **Two people at once.** Each lead gets a version number. If somebody saved before you, the app says so and does not write over it. This is built.
- **Passwords** are never moved from the Sheet. Everybody makes a new one, with a phone code.
- **The Master Sheet stays as a copy.** The app writes one line for each lead into it. Nobody works in it any more.

**Size and speed.** Today’s data needs about 4 MB. I also filled the tables with made-up data: 50,000 leads and 300,000 calls need about 320 MB. On my test computer a member’s list then still came back in 6 thousandths of a second. The smallest plan is big enough for years.

## The new columns

| Table | New columns | Why |
| --- | --- | --- |
| leads | code, version | The Lead ID. Two people cannot write over each other |
| clients | level, raising\_when, review, sfq, fit | The platform sends them for all or most of its 63 accounts, and the Sheet has them. They are on the client page now |

## How it works on this Mac

| What | How |
| --- | --- |
| The database | A real PostgreSQL. You install one free program one time (Postgres.app). The app makes and starts the database by itself |
| Where the data is | In your home folder, `FundRaiseo-CRM-Data`. Not on the Desktop, so iCloud does not carry it away |
| Who can reach it | Only this computer. Three keys: one for the app, one for changes to the tables, one only for reading. The app makes them itself |
| Safe copies | One every day, the newest 14 stay, in the same folder. On my test computer I brought one back into an empty database, and it was complete |
| Letters and pipes | Closed. No letter goes to a real person, and nothing is written to the Google Sheet |
| A new reading | You ask me. I read the Google Sheet and put one file into the app folder. The CRM brings it in by itself in a few seconds |
| All or nothing | Every number is counted again and compared with the Sheet. If one does not fit, nothing is changed |
| What a new reading replaces | Everything about leads, also what was typed into the CRM to try it. Passwords, lists, rules and the security log stay |

## What is needed to go online

| What | Why | Who |
| --- | --- | --- |
| A PostgreSQL database run by a hosting company, in India, 2 GB | They keep it running and updated | You open the account, I prepare everything else |
| Two databases: one for testing, one real | We never try things on real leads | Me |
| Three keys to the database: one for the app, one for changes to the tables, one only for reading | If the app is attacked, the tables and the log are still safe | Works on the Mac already. Online you type the passwords into the secret store |
| A closed door: only our server can reach it, always encrypted | No sheet link that can be shared by mistake | Me |
| Backups in three places: every minute for 7 days at the hosting company, every night at another company, and the Master Sheet | One broken place cannot take the data away | Me, you open the second account |
| A test of the backup every 3 months | A backup nobody tested is only a hope | Me |
| The moving program with a count check | Every line of the Sheet is counted before and after | Done |

**Cost.** The database is about $30 a month at DigitalOcean in Bangalore. The whole system with a test copy is about $80, or Rs 7,400 plus 18% GST (prices checked on 24 December 2026).

## The order of work

1. Done: you said yes to the table format.
2. Done: a backup of the Google Sheets in Drive, before anything else.
3. Done: the new tables and columns, and the Lead ID as THE number.
4. Done: the reading program, with the count list. All 517 leads were compared one by one with the Sheet.
5. Now: you install Postgres.app, start the CRM, and look at 20 people, in the Sheet and in the CRM.
6. Later: you choose the hosting company, the monthly limit and who owns the account.
7. Later: one week side by side, a last reading, then the team moves to the new CRM.

## Your answers (25 December 2026)

- [x] The table format is right.
- [x] The Lead ID stays THE number. No short numbers. No code EX.
- [x] All real leads and data, no made-up copy, only on this Mac for now.
- [x] The team stays in the old app and the Google Sheet until the new CRM is online.
- [ ] Hosting company, monthly limit and owner of the account
