# FundRaiseo CRM: Security Standard and Audit

Dec 11, 2026 · @Tech Samvedanam

## Security goals and threat model

The goal is that a stolen password, a leaked spreadsheet link or a malicious website cannot expose founder data or alter the sales record, and that if something does go wrong we find out within hours and can recover without loss. The standard used here is the [OWASP Top 10:2025](https://owasp.org/Top10/2025/0x00_2025-Introduction/), with OWASP ASVS Level 2 as the target for the rebuilt app.

| Asset | Why it matters | Most likely threats |
| --- | --- | --- |
| Lead and founder data (names, phones, emails, funding plans) | Personal data under India's DPDP Act; the commercial value of the business | Sheet shared too widely, stolen login, export by a leaving team member |
| Call history and status log | The audit trail and the basis for rebuilding the system | Accidental overwrite, tampering, deletion |
| Admin accounts and role settings | Admins can approve, assign, export and see all data | Password guessing, phishing, shared passwords |
| API keys (platform, Brevo, future Meta and LinkedIn) | They read founder data and send email as the company | Key pasted into a sheet or chat, key in a URL, key never rotated |
| The Google account that owns the script and sheets | Everything runs with its authority | Account takeover, owner leaves, accidental deletion |
| Webhooks and public endpoints | Open to the whole internet | Forged events, flooding, quota exhaustion |

The people we defend against, in order of likelihood: honest mistakes by the team, a compromised or reused password, automated scanners and password guessing, a departing insider, and a targeted attacker. The controls in this standard are weighted the same way.

## Security standard: the 24 checks

The checks follow the [OWASP Top 10:2025](https://owasp.org/Top10/2025/) categories and the habits that matter most for a CRM holding personal data. Each is pass or fail and can be tested.

| # | Check | Area |
| --- | --- | --- |
| 1 | Every API call checks the user's role on the server | Access control |
| 2 | Every record call checks ownership (object level) | Access control |
| 3 | No shared or default credentials | Authentication |
| 4 | MFA for every user (widened from admins only, 24 Dec 2026) | Authentication |
| 5 | Passwords hashed with argon2id or SSO only | Authentication |
| 6 | Brute-force protection per account and per address | Authentication |
| 7 | Sessions in httpOnly, secure, same-site cookies with expiry and revocation | Sessions |
| 8 | Password change throttled and logged | Authentication |
| 9 | All input validated on the server against a schema | Injection |
| 10 | Output encoded; no raw HTML from data | XSS |
| 11 | Spreadsheet formula injection blocked on every write | Injection |
| 12 | HTTPS only, with HSTS | Transport |
| 13 | CSP, frame and referrer headers set | Misconfiguration |
| 14 | Secrets in a secret store, rotated, never in sheets or code | Secrets |
| 15 | Least privilege for the app's own credentials | Access control |
| 16 | Webhooks verified by signature, not a token in the URL | Integrity |
| 17 | Rate limits and request size limits | Availability |
| 18 | Security audit log of logins, role changes, exports and deletes | Logging |
| 19 | Alerts on odd behaviour (bulk export, many failures, new device) | Logging |
| 20 | Encryption at rest, and access to data stores limited to named people | Data protection |
| 21 | Independent backups with a tested restore | Recovery |
| 22 | Retention, consent and deletion records for personal data | Privacy (DPDP) |
| 23 | Dependency inventory and vulnerability alerts | Supply chain |
| 24 | Errors fail closed and never leak internals | Exceptional conditions |

## Audit of the current app

Based on a read of Code.gs. Result when written (11 Dec 2026): 7 met, 8 partly met, 9 gaps, out of 24. Re-scored on 24 Dec 2026: 7 met, 9 partly met, 8 gaps, because check 18 moved from a gap to partly met. Numbers refer to the checks above.

| Status | Checks | Evidence |
| --- | --- | --- |
| Met (7) | 1, 2, 8, 9, 10, 11, 12 | Server-side role and ownership checks on every route; input cleaning; React escapes output; formula-injection guard on writes; password-change throttle; HTTPS from Google |
| Partly met (9) | 5, 6, 14, 16, 17, 18, 19, 20, 24 | Passwords use salted SHA-256 with 1,500 rounds, which is better than plain but not memory-hard; lockout is per email only, not per address; secrets are in Script Properties but a shared default password and an `ADMIN_PASSWORD` fallback exist; webhooks use a token in the URL because Apps Script cannot read headers; throttles on emails and meetings but no general rate limit; import alerts exist but no anomaly alerts; the sheet is encrypted by Google but anyone with edit access can read it; errors are mostly handled |
| Gaps (8) | 3, 4, 7, 13, 15, 21, 22, 23 | Shared default password; no MFA; session token held in page JavaScript; no CSP or HSTS control; the script runs as the deployer with wide Sheets and Calendar scopes; no security-event log; backups are not independent or restore-tested; no retention or consent records; no dependency inventory |

Two specific items to fix at once, whatever else is decided: the App Users sheet stores password hashes and salts where any sheet editor can read them, and one unlock helper has a hardcoded personal email address. The hardcoded address was removed on 18 Dec 2026. A Security Log tab now records sign-ins, failed sign-ins, lockouts, workspace switches and unlocks by a sheet editor, and a lockout alerts the Admin. It does not yet record exports, deletes or role changes, so check 18 is only partly met. Surfaces added since 11 Dec that the standard must also cover: Google Calendar access for Meet invites, the LinkedIn sign-in token (revoked every 2 to 4 days), and the email provider key with its unsubscribe records.

## Apps Script and Sheets platform risks

These come from Google's own [quota documentation](https://developers.google.com/apps-script/guides/services/quotas) and [Sheets API limits](https://developers.google.com/workspace/sheets/api/limits). Google can change them without notice.

| Risk | Fact | Effect on the CRM |
| --- | --- | --- |
| Run time | 6 minutes per execution | Long imports and syncs need checkpoints |
| Daily trigger time | 90 minutes on a consumer account, 6 hours on Workspace | Too many background jobs can silently stop |
| URL fetches | 20,000 a day consumer, 100,000 Workspace | Heavy syncs can run out |
| Concurrency | 30 at once per user | Busy mornings queue up |
| Sheets API | 60 reads and 60 writes per minute per user per project | The real ceiling on a sheet-backed app |
| Property storage | 500 KB | Sync history must stay small |
| Web app identity | Runs as the deploying account | One leaked script owns everything that account can reach |
| Headers | Page runs in an iframe sandbox; no CSP or HSTS control | Cannot add the browser protections a CRM should have |
| Webhooks | `doPost` cannot read headers | Cannot verify Meta's signature |

None of these is a flaw to fix. They are the reasons the long-term design moves the live data to a database and keeps the sheet as a ledger.

## Data protection and the DPDP Act

India's Digital Personal Data Protection Rules were notified in November 2025 with a phased start of about 18 months, so the core duties apply from around May 2027. Failing to keep reasonable security safeguards can carry penalties of up to ₹250 crore, and affected people must be told of a breach without delay. The exact notification deadline should be confirmed with counsel. Official background: [PIB release](https://www.pib.gov.in/).

Founder contact details are personal data, so the CRM must be able to show:

| Duty | What the system needs |
| --- | --- |
| Lawful purpose and notice | The consent text shown on each lead form, stored with the lead and its date |
| Purpose limit | Leads used for fundraising outreach only, as stated |
| Security safeguards | Encryption, access control, logging, backups (this document) |
| Retention | A rule for how long inactive leads are kept, then erased or anonymised |
| Access and erasure | A way to find everything held on one person and delete it, including from backups on a schedule |
| Breach response | The incident plan below, with an owner who can notify within the legal time |
| Grievance contact | A named officer and a published contact address |

The privacy policy on fundraiseo.com should also mention lead forms and carry a last-updated date. A compliance owner needs to be named; that is one of the decisions requested.

## Prioritised remediation

The first group can be done on today's Apps Script app, before any rebuild, and removes the biggest risks.

| When | Fix | Closes check |
| --- | --- | --- |
| Week 1 | Remove the shared default password; force a change for everyone; drop the `ADMIN_PASSWORD` fallback | 3 |
| Week 1 | Move password hashes out of the sheet editors' reach (a locked tab or Script Properties) | 20 |
| Week 1 | Remove the hardcoded email from the unlock helper | cleanup |
| Week 1 | Add a Security Log tab: logins, failures, role changes, exports | 18 |
| Week 1 | Independent nightly copy of the Master to a second account, with a monthly restore test | 21 |
| Week 1 | Reduce the script's scopes to what it uses; limit who can edit the Master sheet | 15 |
| Weeks 2-4 | Per-address login throttle; shorter session lifetime; admin sign-out-everyone button | 6, 7 |
| New server | Google SSO, TOTP MFA, argon2id, httpOnly cookies, CSP and HSTS, webhook signatures, rate limits | 4, 5, 7, 13, 16, 17 |
| By May 2027 | Retention rules, consent records, erasure tool, grievance officer, dependency inventory | 22, 23 |

## Incident response and monitoring

| Stage | What happens | Who |
| --- | --- | --- |
| Detect | Alerts on repeated login failures, bulk exports, a new admin, an import that stops, a webhook failing signature checks | System, to the security owner |
| Contain | Sign everyone out, rotate the API keys and Script Properties secrets, disable the affected account, pause imports | Admin |
| Assess | From the Security Log, work out which records were touched and for how long | Security owner |
| Recover | Restore from the latest clean backup; rebuild per the recovery runbook | Admin |
| Notify | Tell affected people and the regulator within the legal time (confirm the deadline with counsel) | Compliance owner |
| Learn | Written review within a week, with changes to the checks above | Security owner |

A tabletop drill, run twice a year, walks the team through one scenario such as a leaked admin password. Monitoring itself is simple at first: a daily summary of failures and sync status to the admin, and an alert if that summary does not arrive.
