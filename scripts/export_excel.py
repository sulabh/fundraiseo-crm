#!/usr/bin/env python3
"""
Export a clean, multi-tab offline Excel (.xlsx) bookkeeping backup from PostgreSQL.
NEVER exports password hashes, 2FA keys, sessions, reset links, or secret settings.

Usage:
  DATABASE_URL="postgres://..." python3 scripts/export_excel.py output.xlsx

Requires: psycopg (or psycopg2) and openpyxl
"""
import os
import sys
import json
from datetime import datetime, timezone

def main():
    if len(sys.argv) < 2:
        print("Usage: DATABASE_URL='postgres://...' python3 scripts/export_excel.py <output.xlsx>")
        sys.exit(1)

    out_path = sys.argv[1]
    dsn = os.environ.get("DATABASE_URL")
    if not dsn:
        print("Error: DATABASE_URL environment variable is required.")
        sys.exit(1)

    try:
        import openpyxl
    except ImportError:
        print("Missing openpyxl. Install with: pip3 install openpyxl")
        sys.exit(1)

    try:
        import psycopg
        conn = psycopg.connect(dsn)
    except ImportError:
        try:
            import psycopg2
            conn = psycopg2.connect(dsn)
        except ImportError:
            print("Missing psycopg/psycopg2. Install with: pip3 install 'psycopg[binary]'")
            sys.exit(1)

    # Strictly bookkeeping columns only — NO secrets, NO password_hash, NO phone_key, NO sessions.
    tabs = [
        ("Leads", "SELECT id, code, name, company, phone, email, source, status, owner_id, brought_by, stage, sector, raising, important, website, linkedin, on_platform, calls, last_result, last_call_at, next_on, registered_at, added_at, removed_at, removed_reason, version FROM leads ORDER BY id"),
        ("Lead Codes", "SELECT code, lead_id FROM lead_codes ORDER BY code"),
        ("Calls", "SELECT id, lead_id, person_id, at, job, kind, result, note, next_on FROM calls ORDER BY id"),
        ("Clients", "SELECT lead_id, onboarded_at, missing, profile, readiness, readiness_first, journey_status, level, raising_when, review, sfq, fit, last_active_at, asked_at, client_signed, we_signed, stage, closed_at, closed_how, next_on, next_says FROM clients ORDER BY lead_id"),
        ("Investors MIS", "SELECT * FROM investors ORDER BY id"),
        ("Meetings", "SELECT id, lead_id, investor_id, person_id, starts_at, how, place, status, outcome FROM meetings ORDER BY id"),
        ("Emails", "SELECT id, lead_id, to_email, kind, subject, status, news, created_at, sent_at, opened_at, clicked_at, back_at, arrived_at, late_at FROM mails ORDER BY id"),
        ("Feedback", "SELECT id, person_id, kind, page, priority, words, status, answer, at, changed_at FROM feedback ORDER BY id"),
        ("Owners History", "SELECT * FROM owners ORDER BY 1"),
        ("Consents", "SELECT * FROM consents ORDER BY 1"),
        ("Team", "SELECT id, name, email, phone, status, jobs, papers, takes, most_a_day, away, created_at, last_in_at FROM people ORDER BY id"),
        ("Twins & Matches", "SELECT * FROM twins ORDER BY id"),
        ("Sync Runs", "SELECT * FROM sync_runs ORDER BY id"),
        ("Old Sheet Archive", "SELECT * FROM old_sheet ORDER BY 1"),
    ]

    def clean_val(v):
        if v is None:
            return ""
        if isinstance(v, (dict, list)):
            return json.dumps(v, ensure_ascii=False)
        if hasattr(v, "tzinfo") and v.tzinfo is not None:
            return v.astimezone(timezone.utc).replace(tzinfo=None)
        s = str(v)
        # Prevent Excel formula injection
        if s and s[0] in ("=", "+", "-", "@") and not (s[0] == "+" and s[1:].isdigit()):
            return "'" + s
        return v

    wb = openpyxl.Workbook()
    summary = wb.active
    summary.title = "Summary"
    summary.append(["FundRaiseo CRM V2 — Offline Bookkeeping Backup"])
    summary.append(["Exported (UTC)", datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")])
    summary.append([])
    summary.append(["Tab", "Rows"])

    cur = conn.cursor()
    for name, sql in tabs:
        try:
            cur.execute(sql)
            cols = [d[0] for d in cur.description]
            rows = cur.fetchall()
        except Exception as e:
            conn.rollback()
            summary.append([name, f"SKIPPED: {e}"])
            continue

        ws = wb.create_sheet(title=name[:31])
        ws.append(cols)
        for row in rows:
            ws.append([clean_val(c) for c in row])
        summary.append([name, len(rows)])

    cur.close()
    conn.close()
    wb.save(out_path)
    print(f"Saved Excel backup: {out_path}")

if __name__ == "__main__":
    main()
