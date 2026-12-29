# Online Google Sheet Bookkeeping Backup

FundRaiseo CRM V2 treats **PostgreSQL as the live source of truth** and includes a built-in **one-way bookkeeping mirror** (`backend/sheet.ts`) that copies every lead change to a Google Sheet in **RAW** mode (so names or phones can never execute as spreadsheet formulas or lose leading `+`).

## 3-Step Setup
1. **Create a blank Google Sheet** named `FundRaiseo CRM V2 — Bookkeeping Backup`.
   - Ensure the first tab is named **`Leads`**.
   - Copy the Sheet ID from the URL (`https://docs.google.com/spreadsheets/d/<SHEET_ID>/edit`).
2. **Create a Google Cloud service account** (or reuse your existing dedicated one):
   - Enable the **Google Sheets API** in Google Cloud Console.
   - Generate a JSON key and share **only** this bookkeeping Sheet with the service account email as **Editor**.
3. **Add secrets to the server's secret store:**
   - `SHEET_ID=<your-sheet-id>`
   - `GOOGLE_KEY=<single-line service account JSON>`

Restart the server. The background loop copies queued changes (`sheet_wait` → `sheet_copy`) automatically every ~20 seconds.

## Safety Rules
- Never store passwords, 2FA keys, or session tokens in the Sheet.
- Keep **offline Excel backups** (`scripts/export_excel.py`) alongside the online Sheet and encrypted `pg_dump` backups.
