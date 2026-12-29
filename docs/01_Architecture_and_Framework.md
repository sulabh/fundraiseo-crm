# FundRaiseo CRM: Architecture and Framework

Dec 11, 2026 · @Tech Samvedanam

## Purpose and design principles

This document sets the architecture standard for the FundRaiseo CRM: what it runs on today, what it should grow into, and the rules every design choice is checked against. It is a plan for approval, and nothing in it has been built yet.

The CRM holds founder contact details, funding intent and sales history. Losing that data, leaking it, or making the team wait on a slow screen all cost money, so the principles below are ordered by what hurts most.

- **No data loss.** Every lead and every call note exists in at least three places, one of them outside the main Google account, and restores are tested.
- **One source of truth per fact.** Each field has exactly one writer. Copies are derived, never edited independently.
- **Least privilege.** Every person, script and key can reach only what its job needs.
- **Defence in depth.** No single control (a password, a sheet permission, a token in a URL) is the only thing between an attacker and the data.
- **Fast by design.** Targets: screen load under 1 second, saving a call note under 300 ms, measured at the 95th percentile.
- **Observable.** Every sync, import and login leaves a record, and a missed run raises an alert.
- **Rebuildable.** The whole system can be recreated from the Master data and the code repository, with a written and rehearsed runbook.
- **Boring technology.** Prefer widely used, well-documented tools a new developer can pick up in a day.

## Current architecture, as built

Today the browser loads a React page served by Apps Script. Every action calls one server function (`apiCall`), which checks the session, then reads or writes the Master Google Sheet directly. Everything runs as the deploying account.

| Layer | What it is today | Limit it creates |
| --- | --- | --- |
| Front end | React bundle inlined in Index.html, served in an iframe sandbox | No control over security headers; one large file to load |
| API | `apiCall` then `route_` in Code.gs (about 6,700 lines, 416 functions as of 24 Dec 2026) | One runtime for everything; 6 minute cap per run |
| Data | Master Google Sheet, read whole through `loadLeads_` | Each call re-reads the sheet; Sheets allows 60 reads or writes per minute per user per project |
| Sessions | Two UUIDs in CacheService, 6 hour expiry | Token lives in page JavaScript, not an httpOnly cookie |
| Jobs | Time triggers (sweep every 10 minutes, platform sync, import) | Triggers share 90 minutes a day on a consumer account, 6 hours on Workspace |
| Intake | New importer live since 17 Dec 2026; old Master importer triggers removed; LinkedIn leads come from a separate Apps Script that polls every 15 minutes | Two scripts with separate locks must never both run |

### Where the time goes

Three things make the app slow as data grows. First, loading the leads means reading the whole sheet on most calls. Second, each save writes cell by cell through a lock, so two people saving at once wait for each other. Third, the dashboard makes about 16 calls on load, each paying the startup cost of a fresh Apps Script run. None of these are bugs; they are what a spreadsheet used as a database does. The fixes inside Apps Script (cache with a version stamp, narrower column reads, batched writes, fewer dashboard calls) help for a while, but the ceiling stays.

## Findings: what a CRM needs, and how the app measures up

| Quality | What good looks like | Today |
| --- | --- | --- |
| Secure | Real access control, MFA, audit trail, secrets out of code, security headers | Role and ownership checks are solid; no MFA, no headers, no security log |
| Solid | Transactions, constraints, tested restores, migrations | Sheet has no constraints; locks stand in for transactions; backups not independent |
| Fast | Indexed queries, cached reads, small payloads | Whole-sheet reads; many calls per page |
| Maintainable | Modules, tests, version control, staging | One 5,300-line file; no automated tests in the repo; pasted into the editor by hand |
| Observable | Logs, alerts, health checks | Syncs card and import alerts exist; no central error log |
| Recoverable | Point-in-time restore, rebuild runbook | Sheet version history only |

The verdict: the business logic is good and worth keeping, since the rules for allocation, approval, journey status and matching are already proven. What needs to change is the foundation under it, not the rules on top.

## Recommended target architecture

&#91;embedded content: target architecture · 8 parts, one database at the centre\]

People and leads reach one API. The API talks to one database. A background worker copies every change into the Master Google Sheet, so the sheet stays a complete, readable ledger without sitting on the hot path.

| Layer | Choice | Reason |
| --- | --- | --- |
| Front end | Keep the React screens, build with Vite, serve from the company domain | Reuses the finished UI |
| API | Node.js with TypeScript, Fastify, Zod validation | Boring, fast, easy to hire for |
| Database | Managed PostgreSQL with point-in-time recovery | Indexed queries and real transactions |
| Jobs | pg-boss queue and scheduler inside Postgres | No extra service to run |
| Sign-in | One sign-in card for everyone: Google sign-in, or email and password; a 6-digit phone code (TOTP) for every user, asked once per computer and again every 30 days; new people request access (name, email, phone, job, note) and an Admin approves (decided 24 Dec 2026) | Removes shared passwords |
| Sheet mirror | Outbox worker using a service account, batched writes | Respects the 60 writes per minute Sheets limit |
| Edge | Cloudflare in front | WAF, rate limits, TLS |

## Lead ingestion design

Every source gets a small adapter that turns its payload into one standard lead shape. All adapters write first to an append-only Intake record exactly as received, then pass through the same clean-up, duplicate check and owner allocation. Nothing is lost if a later step fails, because the raw record is kept and can be replayed.

| Source | Best route | Fallback |
| --- | --- | --- |
| Meta Lead Ads | Three feeds from one Meta app: instant-form leads by signed webhook, website landing-page leads by signed form webhook with campaign tags, and campaign numbers by Marketing API (needs Meta app review and business verification) | Polling the Graph API; today's automatic feed until then |
| LinkedIn | Lead Sync API once approved (application submitted) | Zapier or Make into the Linkedin Leads tab |
| FundRaiseo platform | Existing API sync, run on a schedule | Manual Sync now |
| Website forms | Signed webhook | Brevo forwarding |
| CSV and manual entry | Upload screen with preview | None needed |

Rules that apply to every source: an idempotency key of source plus the source's own lead id, so a replay never creates a duplicate; the same matching on email and last 10 phone digits as today; failed records go to a dead-letter list the admin can retry; and an alert if a source sends nothing for a set number of hours.

### Meta and marketing intake (agreed 2026-12-12)

One Meta app, connected once to the FundRaiseo Page and ad account, so a future campaign of any type needs no setup. It carries three feeds.

| Feed | What arrives | How | Meta permission |
| --- | --- | --- | --- |
| Instant-form leads | Name, email, phone and answers, within seconds | Page `leadgen` webhook, then a Graph API fetch; a one-time backfill of the 116 existing form leads | `leads_retrieval`, `pages_manage_ads`, plus `pages_show_list`, `pages_read_engagement`, `pages_manage_metadata` |
| Landing-page leads | Leads from the website form, tagged with UTM values and the Meta click ID | Signed webhook from the website form into the same intake | None (our own form) |
| Campaign numbers | Spend, impressions, reach, clicks, landing page views, results, cost per result, by campaign, ad set and ad | Marketing API Insights pulled once or twice a day into a Marketing dashboard | `ads_read` |

Landing page views are counts only; Meta does not identify the visitors. Website events from the Meta Pixel and Conversions API (sign-ups, pre-registration) are a later phase. A system user holds a long-lasting token, kept in the secret store. Meta's review needs a working intake prototype on a staging address. V1's current Meta feed is unchanged until V2 cutover.

### Other sources and channels (agreed 2026-12-12)

| Source | Route in V2 | Notes |
| --- | --- | --- |
| Google Ads | Landing-page form carrying the Google click ID and UTM values; lead-form extensions through Google's webhook if used; campaign numbers from the Google Ads API in a later phase | Same intake and matching as Meta |
| Events and referrals | Quick-add screen or CSV upload with an event name or referrer field; an event form with a QR code can post to the same webhook | Source set to Event or Referral |
| Phone calls and walk-ins | Quick-add lead screen for the team, usable on a phone; duplicates are checked when saving | Source set to Phone or Walk-in |
| Apollo lists | CSV import, or an Apollo connector later | Tagged as outreach (cold) so it is never mixed with inbound leads in reports |
| WhatsApp | Business App kept for replies, connected to the Cloud API by coexistence; messages land on the lead timeline | Plan in project doc V2\_WHATSAPP\_PLAN |
| Email and Facebook and Instagram DMs | Email by a CRM address or Gmail sync; DMs through Meta's messaging API | Same timeline |
| LinkedIn messages | Manual note on the lead (LinkedIn has no public inbox API); LinkedIn lead forms follow once Lead Sync is approved | No scraping |

**Matching rule (agreed):** every new entry, from every source, is checked against all leads in the database: open, new, waiting, clients and rejected, and the old phone or email of people who were joined. A match on email, phone, full name or company is held for the Admin. A match with a FundRaiseo sign-up is called a Platform Match. Nobody is ever joined automatically (decided 25 Dec 2026).

## Hosting options compared

| Option | Speed | Security control | Effort | Verdict |
| --- | --- | --- | --- | --- |
| A. Stay on Apps Script, add fixes | Better, then plateaus | Limited: no headers, no HMAC checks, no MFA | Low | Do now as a stopgap |
| B. Static front end on a CDN, Apps Script as JSON API | Faster page load; data calls still slow | Better front end, same back end limits | Medium | Not worth a stop on the way |
| C. Own server with Postgres, separate from the platform admin | Fastest: indexed queries, no cold start | Full control | Highest | Recommended |
| D. Run inside the platform admin server | Same speed as C | Shared blast radius: a flaw in one exposes both | Medium | Avoid; integrate by API instead |
| E. Embed Apps Script in an iframe on your domain | No change | No change | Low | Does not solve either problem |

Option C is recommended because it is the only one that fixes speed and security together. Keeping it separate from the platform admin means a problem in one product cannot reach the other's data, and each can be released on its own schedule.

## Performance design

| Technique | What it does | Gain |
| --- | --- | --- |
| Indexed queries | Look up a lead by id, owner or status without scanning everything | Screen loads independent of total lead count |
| One call per screen | A single summary endpoint replaces the dashboard's 16 calls | Fewer round trips and no repeated startup cost |
| Pagination and field selection | Send 50 rows and only the columns shown | Small payloads |
| Cache with version stamp | Keep hot lists in memory, drop them when a lead changes | Repeat loads near instant |
| Async writes to the sheet | Save to the database first, mirror to the sheet in batches | Saves no longer wait on Sheets |
| Queued imports | Imports and syncs run in the worker, not in a user request | The team never waits on a sync |

Targets, measured at the 95th percentile: screen load under 1 second, saving a call note under 300 ms, import of a normal day's leads under 1 minute. Load testing before cutover proves them.

## Code structure, environments, testing and release

One git repository holds everything: `server`, `screens`, `rules` (types and validation shared by both), `infra` (server and database setup as code) and `scripts` (migrations and data tools). Names updated 24 Dec 2026: the code lives in the app folder of the V2 folder, with database, tests and ready beside these; infra and scripts come later. Nothing is pasted into an editor by hand.

| Area | Standard |
| --- | --- |
| Environments | Local, staging (a copy with fake data) and production, each with its own secrets |
| Secrets | Held in the host's secret store, never in code or sheets; rotated on a schedule |
| Testing | Unit tests for the business rules (allocation, approval, journey status, matching), API tests, and a small end-to-end test of login, add lead, log call |
| Release | Pull request, automated tests and security scan, deploy to staging, one-click promotion to production, one-click rollback |
| Database changes | Versioned migrations, always tested on staging first |
| Dependencies | Locked versions, automated vulnerability alerts, inventory kept (OWASP 2025 lists supply chain failures as a top risk) |
| Apps Script today | Move to git with clasp straight away, so the current app is versioned while the new one is built |

## V1 changes that V2 must carry over

**Correction 25 Dec 2026:** the big parts below are built, but 85 smaller points are still open. See docs/09_V1_V2_Feature_List.md. **Update 24 Dec 2026 (night):** the parts in the two tables below are built in the practice app, except: moving the real leads, the member workbooks, and the AI review and Investor Connect data of the platform. Connections to LinkedIn, Meta, Brevo, Google and the platform are built but only tested with pretend answers. Details: NextSteps.md.

Everything built in the current app (V1) has to exist in V2 before cutover, or be deliberately dropped. This is the parity inventory, taken from the V1 routes and modules in Code.gs. Status means where it stands in the V2 plan today. The same list lives in NextSteps.md, where it is updated whenever V1 changes.

| V1 feature | What V2 does with it | V2 status |
| --- | --- | --- |
| Login, register, reset and change password, forced first-change, lockout | Replaced by Google SSO and MFA, with a hardened password fallback | Designed, not built |
| Roles (admin, member) and ownership checks on every record | Same rules, enforced in the API | Not built |
| Leads list, detail, edit, submit, admin add, call log, daily calls | Re-implemented on the database with the same fields | Not built |
| Journey-status lock | Port the rule as is | Not built |
| Approval and reject workflow, rejected list, pending leads, 10-minute sweep | Port rules; sweep becomes a worker job | Not built |
| Allocation rules, next-step rules, team management, filter lists | Port, with admin screens unchanged | Not built |
| Platform Match scan and duplicate detection with ignore list | Port the matching logic | Not built |
| Platform API sync: daily run, test connection, sync now, Platform Sync Data, per-lead profile card, checkpoint and retries | Becomes an ingestion adapter run by the worker | Designed, not built |
| Syncs panel: cards, run now, history, red badge | Becomes a Sheets and Syncs admin page | Not built |
| Phase 2 lead import for Meta, LinkedIn and Admin founders (built and live since 17 Dec 2026) | Becomes ingestion adapters; V1 version stays until V2 cutover | Designed, not built |
| Feedback, notifications, meetings with Calendar, onboarding list | Port | Not built |
| Email module: config, pending, bulk check and send, all emails, Brevo | Port, with the email provider key kept in the secret store | Not built |
| Website and email webhooks | Replaced by signed webhooks | Designed, not built |
| Sheet health and setup tools | Replaced by schema tab and reconciliation | Designed, not built |

V1 items still pending or only proposed also carry over: the Sheets and Syncs tab under Settings, a LinkedIn direct import once Lead Sync API access is approved, Meta direct import if the current feed proves unreliable, and an alert when no LinkedIn rows arrive for 48 hours.

## V1 changes since 12 Dec 2026 that V2 must also carry over

Added 24 Dec 2026. The table above was written on 11 and 12 Dec. The V1 work done after that is listed here. Each item needs a written rule, tests and a V2 screen before cutover.

| V1 feature | What V2 must do | V2 status |
| --- | --- | --- |
| Customer Delight workspace for onboarded clients: separate owner, auto-assign, journey updates, history, any saved entry counts as work | V2 differs from V1 (decided 24 Dec 2026): Customer Delight sees only the clients the Admin gives by name, for the Roadshow, the Investor MIS, or both, with no auto-assign. Roadshow work opens when both sides have signed the engagement letter. The Investor MIS stays on the platform and syncs both ways. Still carry over: assignment log, separate call counts, journey entries on the timeline | Not built |
| Dual-role login: one person with an Admin and a Member account and a Working as switch | Roles per person, not per account: one sign-in, a workspace switch, each workspace keeps its own rules | Not built |
| Call queue and backlog: Not called, Silent 7d+, Green, Amber, Red; Indian calendar days; Today's calls (reduces as worked) and My leads (all open); vintage order | Write the rules as a spec with unit tests; store registered_at and last_call_at; compute groups on the server | Not built |
| One definition of a call for every Admin number; Customer Delight entries counted separately | Single query used by every report | Not built |
| Dashboard definitions: Source quality (Leads = source-sheet entries, Converted = on the platform), Total leads captured, Source Totals | Keep the definitions; store source totals each hour | Not built |
| Duplicate gate, Held Duplicates, field-level merge, permanent Lead ID registry, reapplication flag, daily data-health checks, system freeze | Unique constraints, one duplicate-review object, nightly checks, freeze switch | Designed in NextSteps, not in this document |
| Notifications: Admin sees all, members see only their own and only before onboarding; docked panel; retention | Real-time push with the same scoping rules | Not built |
| Email engine: Brevo Free plan with 300 sends a day, marketing and setup emails kept apart, unsubscribe rules, Channels admin tab, consent | Provider key in the secret store; send pacing; consent record | Not built |
| Google Meet invites on the shared reachus@fundraiseo.com calendar | Service account with calendar access, so no personal login is involved | Not built |
| Platform data on the lead: profile completion, milestones, last active, AI review, Investor Connect; Takes Founder Directory flag; member capacity | Adapter fields and the same assignment rules; also milestones by phase, the data room file list, roadshow status and signatures, and write access for the Investor MIS | Not built |
| Phone and email quality: the old importer lost 131 of 527 phones; LinkedIn numbers arrive with spaces, 91 without plus, 0091, nine digits, or in the name field | Store the raw and the cleaned number in E.164 format; hold bad values for review; required-contact policy; source-versus-database reconciliation before cutover | Not built |
| LinkedIn sign-in is revoked every 2 to 4 days | Token health check, diagnosis on 401, alert, dedicated service login, fallback (see the LinkedIn intake plan) | Not built |
| Master sheet RAG formulas rewritten; member workbooks and Daily Calls tab | The sheet mirror writes computed values; member sheets are generated views | Not built |
| Build stamp, startup error guard, security log, slow-request log, newest-first lists, one date format | Build version in the UI, error screen, security events table, request log | Designed, not built |

Only the One-Time Cleanup screen is not carried over. It was a one-off for the 16 Dec duplicate incident.
