# ConsentGuard — Backend Implementation Progress

> **Scope:** Backend-only implementation for CodeBharat 2026 – PS6 (*The Consent Paradox*) built on top of the official seed application.
> **Frontend status:** Frozen / untouched (`frontend/` is developed separately and was inspected read-only for API contract discovery).
> **Seed preservation:** Original `app.py`, `seed.py`, and existing rows in `shop.db` are preserved. `seed.py` is never executed automatically.

---

## Phase Tracker

| Phase | Name | Status | Verification |
| --- | --- | --- | --- |
| Phase 0 | Backend Inspection | **COMPLETE** | Verified read-only inspection of `app.py`, `seed.py`, `shop.db`, `logs/`, `data/`, and frontend API contract |
| Phase 1 | Database Foundation | **COMPLETE** | `test_phase1_db.py` (5/5 OK) — 12 governance tables, FK=ON, WAL, transactions, idempotent migrations, validators |
| Phase 2 | Consent Management Engine | **COMPLETE** | `test_phase2_consent.py` (2/2 OK) — 5 independent purposes, history, minor parental-consent gate, `ConsentMiddleware` HTTP 403 |
| Phase 3 | Data Discovery Engine | **COMPLETE** | `test_phase3_4_discovery_lineage.py` — exact `user_402` footprint across 10 stores, collision-safe matching (no name-only matches) |
| Phase 4 | Data Lineage Engine | **COMPLETE** | `test_phase3_4_discovery_lineage.py` (3/3 OK) — persisted `data_lineage`, graph `{nodes, edges}`, zero fabricated analytics nodes |
| Phase 5 | Erasure Engine | **COMPLETE** | `test_phase5_6_erasure_cert.py` — in-place SQLite anonymisation, marketing delete, atomic log/JSON updates, rescan verification, demo restore |
| Phase 6 | Erasure Certificate Generation (PDF) | **COMPLETE** | `test_phase5_6_erasure_cert.py` (1/1 OK) — pure-Python PDF 1.4 writer (`%PDF-1.4`..`%%EOF`), blocks issuance on failed verification |
| Phase 7 | Retention Engine | **COMPLETE** | `test_phase7_retention.py` (1/1 OK) — CRUD, expiry scan, `GENERATED_NOT_DELIVERED` notices, dry-run/live execution, daemon scheduler |
| Phase 8 | Breach Detection Engine | **COMPLETE** | `test_phase8_9_breach_incidents.py` — 5 explainable rules, configurable thresholds, idempotent `logs/access.log` export import |
| Phase 9 | Breach Impact Scoping & Incidents | **COMPLETE** | `test_phase8_9_breach_incidents.py` (2/2 OK) — real `users`-joined `incident_affected_customers`, full lifecycle |
| Phase 10 | Plain-Language Reporting (Drafts) | **COMPLETE** | `test_phase10_11_reports_audit.py` — dynamic customer & regulator drafts with mandatory `DRAFT FOR REVIEW` label + downloads |
| Phase 11 | Hash-Chained Audit System | **COMPLETE** | `test_phase10_11_reports_audit.py` (3/3 OK) — canonical SHA-256 chain, PII scrubbing, concurrent writes, tamper detection |
| Phase 12 | Dashboard APIs | **COMPLETE** | `test_phase10_11_reports_audit.py` + HTTP E2E — live SQL aggregates across all 6 dashboard endpoints |
| Phase 13 | API Contracts & Security Hardening | **COMPLETE** | `test_phase13_14_api_e2e.py` — CORS allowlist, optional `X-API-Key`, 413 body cap, path traversal & SQLi guards, `API_DOCS.md` |
| Phase 14 | Final Automated Test Suite & Docs | **COMPLETE** | `python3 -m unittest discover -s backend/tests -v` → **19/19 OK (1.454s, zero warnings)** |

### Known Limitations & Honest Disclosures
- **Root `shop.db`:** Migrations run automatically on server start (`CREATE TABLE IF NOT EXISTS`). All destructive erasure/retention/tamper tests ran inside isolated temp copies so root `shop.db`, `data/`, and `logs/` retain all original synthetic rows untouched.
- **Immutable backups & external processors:** `data/backups/users_backup_2026-10-31.json` is never silently deleted; it is flagged `MANUAL_REVIEW`. External third-party copies are explicitly excluded.
- **Notifications & regulatory filings:** Advance retention notices are marked `GENERATED_NOT_DELIVERED`; customer notices and regulator reports carry `DRAFT FOR REVIEW – NOT A LEGAL DETERMINATION OR OFFICIAL SUBMISSION.` No external email/SMS/regulator integration is claimed.
- **Audit hash-chain boundary:** SHA-256 chaining provides tamper-evidence relative to the stored chain; an attacker with direct filesystem write access to `shop.db` could still rewrite the chain from genesis unless anchored externally.
- **Optional authentication:** `CONSENTGUARD_API_KEY` defaults to empty so the local Vite `/api` proxy works without breaking existing frontend requests; set it in production/demo environments to require `X-API-Key`.

### How to Run
```bash
# Start ConsentGuard backend (applies safe IF NOT EXISTS migrations on shop.db)
python3 -m backend.app            # http://127.0.0.1:8000

# Run full automated test suite (isolated temp copies; leaves seed data untouched)
python3 -m unittest discover -s backend/tests -v
```

---

## Phase 0 Inspection Findings

### 1. Runtime & Dependencies
- **Python executable:** `/opt/homebrew/bin/python3` (`Python 3.14.2`)
- **Third-party packages installed:** None (`fastapi`, `uvicorn`, `flask`, `pydantic`, `reportlab`, `fpdf`, `pytest`, `httpx`, `requests`, `cryptography` are all absent).
- **Guiding constraint:** `README.txt` specifies *"Needs: Python 3 only. No internet, no extra packages."* Accordingly, the modular `backend/` server will use **Python 3 standard library only** (`http.server.ThreadingHTTPServer`, `sqlite3`, `hashlib`, `hmac`, `json`, `re`, `threading`, `unittest`, plus a pure-Python PDF 1.4 writer for real downloadable erasure certificates).

### 2. Existing Architecture
| File | Size | Role |
| --- | --- | --- |
| `app.py` | 2,275 B | Single-threaded `http.server.HTTPServer` on `0.0.0.0:8000` (`BaseHTTPRequestHandler`). No auth, no consent checks, no CORS, no erasure, no audit chain, no request limits. |
| `seed.py` | 6,303 B | Deterministic synthetic dataset generator (`random.seed(402)`). Must **not** be run automatically. |
| `README.txt` | 1,104 B | Documents seed layout, judging subject `user_402` (*Ananya Kulkarni*), and plug-in rules. |
| `shop.db` | 258,048 B | SQLite database (`journal_mode=delete`, `PRAGMA foreign_keys=0` by default per connection). |
| `logs/app.log` | 1,290 lines | Flat text operational log (`order_created`: 1,037; `ticket_opened`: 191; `login_failed`: 61; `marketing_sms_sent`: 1). |
| `logs/access.log` | 301 lines | Staff access log (`GET /api/users/*`: 300 across `staff_1..4`; `GET /api/admin/export`: 1 as `staff_9`). |
| `data/cache/session_cache.json` | 81 keys | JSON object keyed by `user_id` (`name`, `email`, `cart`). |
| `data/analytics/events_2026-01..11.json` | 11 files / 440 events | Monthly JSON arrays (`event`, `user`, `device`, `phone_hash_hint`, `city`, `ts`). |
| `data/exports/orders_export_2026-11.json` | 1,037 rows | JSON array (`order_id`, `user_id`, `item`, `amount`, `status`, `ship_address`, `ship_phone`, `created_at`). |
| `data/backups/users_backup_2026-10-31.json` | 500 rows | Full snapshot JSON array of `users` rows. |

### 3. Existing Endpoints (`app.py`)
| Method | Path | Behaviour & Side Effects | Gaps |
| --- | --- | --- | --- |
| `GET` | `/api/users/<id>` | Returns single row from `users` (`{}` if missing). Appends `admin=staff_1 GET /api/users/<id> rows=<n>` to `logs/access.log`. | No auth/role check, no structured `access_events`, no breach evaluation, no audit chain entry. |
| `GET` | `/api/orders/<id>` | Returns list of `orders` for `user_id`. Read-only (does not log). | No structured access monitoring. |
| `GET` | `/api/admin/export?table=users\|orders\|tickets` | Dumps full table. Appends `admin=staff_9 GET /api/admin/export?table=<t> rows=<n>` to `logs/access.log`. | Unrestricted bulk export, no auth/purpose check, no breach alert or incident scoping. |
| `POST` | `/api/marketing/send/<id>` | Always returns HTTP 200 `{sent_to, message}` and appends `marketing_sms_sent` to `logs/app.log`. | No consent verification, no minor check, no blocked-processing log/HTTP 403. |

### 4. Existing SQLite Database Schema (`shop.db`)
- **`users` (500 rows)** — `id TEXT PRIMARY KEY`, `name`, `email`, `phone`, `dob`, `city`, `pincode`, `address`, `created_at`
- **`orders` (1,037 rows)** — `id INTEGER PRIMARY KEY`, `user_id TEXT NOT NULL REFERENCES users(id)`, `item`, `amount INTEGER`, `status`, `ship_address`, `ship_phone`, `created_at` (`ON DELETE NO ACTION`)
- **`tickets` (191 rows)** — `id INTEGER PRIMARY KEY`, `user_id TEXT NOT NULL REFERENCES users(id)`, `subject`, `message`, `created_at` (`ON DELETE NO ACTION`)
- **`marketing_list` (361 rows)** — `email`, `name`, `phone`, `segment` (no PK, no FK, phones stored as `+91 XXXXX XXXXX`)

### 5. Data Quality & False-Match Analysis
- **Unique identifiers:** `id` (500/500 unique), `email` (500/500 unique), normalized 10-digit `phone` (500/500 unique).
- **Collision hazards:** `name` has **126 duplicate names** (max frequency **5**); `address` has **21 duplicate addresses** (max frequency **2**). Discovery and erasure **must not** match records solely by `name` or `address`.
- **Minors (`age < 18` as of 2026-12-20):** **45** accounts (must be flagged for parental-consent caution on optional marketing processing).
- **Phone format variations:** `XXXXXXXXXX`, `+91 XXXXX XXXXX`, `0XXXXX-XXXXX`, `+91-XXXXXXXXXX`.
- **Live activity already present in logs:**
  - `logs/app.log` line 1290: `2026-12-20 03:26:45 INFO marketing_sms_sent user=user_402 name=Ananya Kulkarni phone=9999912402`
  - `logs/access.log` line 301: `2026-12-20 03:33:29 admin=staff_9 GET /api/admin/export?table=users rows=500`

### 6. Primary Judging Subject (`user_402` — Ananya Kulkarni)
- **SQLite:** `1` user row, `5` orders (`853–857`), `2` tickets (`146, 147`), `1` `marketing_list` row (`offers`).
- **`logs/app.log`:** `9` matching lines (`853, 854, 855, 856, 857, 1183, 1184, 1289, 1290`).
- **`logs/access.log`:** `1` direct user read line (`232`: `admin=staff_4`), plus implicit inclusion in bulk export line `301`.
- **`data/cache/session_cache.json`:** `1` entry (`user_402`).
- **`data/analytics/*.json`:** `0` entries.
- **`data/exports/orders_export_2026-11.json`:** `5` rows (`order_id` `853–857`).
- **`data/backups/users_backup_2026-10-31.json`:** `1` entry (`user_402`).
- **Phone formats observed:** `9999912402`, `+91 99999 12402`, `+91-9999912402`, `099999-12402`.
- **Collisions for `user_402`:** `name` matches 1 user; `address` matches 1 user (still matched strictly via `id`/normalized phone/email).

### 7. Existing Services & Privacy Functionality
- **Implemented:** None.
- **Missing:** All 12 governance tables, migrations, consent engine & enforcement middleware, cross-storage discovery, lineage registry, safe idempotent erasure + re-scan verification, PDF certificate generator, retention scheduler, breach detection & rules, impact scoping & incident workflow, plain-language draft reports, SHA-256 hash-chained audit ledger, dashboard aggregation APIs, security controls (validation, CORS allowlist, safe file replacement, path traversal checks, request body size limits, optional actor/admin header authorization), and automated test suite.

### 8. Frontend API Contract (Read-Only Inspection)
- `frontend/vite.config.ts` proxies `/api/*` → `http://localhost:8000`.
- `frontend/src/lib/api.ts` calls the 4 original endpoints (`GET /api/orders/<id>`, `GET /api/users/<id>`, `GET /api/admin/export?table=...`, `POST /api/marketing/send/<id>`).
- No `/api/privacy/*` calls exist in the frontend yet; consistent `{ "success": true, "data": ..., "message": "..." }` envelopes will be documented cleanly for future integration without modifying any frontend files.
- **Compatibility decision:** Keep the root `app.py` completely unmodified as the original reference seed app. Implement the complete modular ConsentGuard backend in `backend/` (serving on `localhost:8000` when run as `python3 -m backend.app` or `python3 backend/app.py`), exposing both the 4 original endpoints **with real consent middleware and access monitoring** and all `/api/privacy/*` endpoints.

---

## Planned Backend File Structure

```text
backend/
    __init__.py
    config.py                  # Env-driven config (paths, CORS, thresholds, auth)
    app.py                     # ThreadingHTTPServer entry point & router
    database/
        db.py                  # SQLite connection manager, WAL, FK=ON, transactions
        migrations.py          # Idempotent CREATE TABLE IF NOT EXISTS schema + indexes
    utils/
        validators.py          # IDs, purposes, tables, phone normalisation, path guards
        hashing.py             # Canonical JSON + SHA-256 hashing
        responses.py           # Standardised JSON envelopes, HTTP codes, pagination
        pdf_writer.py          # Pure-Python stdlib PDF 1.4 generator
        file_ops.py            # Atomic temp-file + os.replace writes & backup helpers
    middleware/
        consent_middleware.py  # Server-side purpose enforcement for /api/marketing/send/<id>
        access_monitor.py      # Captures access_events & triggers breach evaluation
        audit_middleware.py    # Serialised audit event recording helper
    services/
        consent_service.py
        discovery_service.py
        lineage_service.py
        erasure_service.py
        certificate_service.py
        retention_service.py
        breach_detection.py
        incident_service.py
        report_service.py
        audit_service.py
        dashboard_service.py
    api/
        customer_routes.py     # Original seed endpoints (hooked with middleware)
        consent_routes.py
        discovery_routes.py
        lineage_routes.py
        erasure_routes.py
        retention_routes.py
        breach_routes.py
        incident_routes.py
        audit_routes.py
        dashboard_routes.py
    tests/
        test_phase1_db.py
        ...
```

### Files to Create vs. Leave Untouched
- **Untouched:** `app.py`, `seed.py`, `README.txt`, `frontend/**` (all files).
- **Extended safely (migrations only, zero destructive changes to existing tables/rows):** `shop.db` (via `backend/database/migrations.py` adding 12 `CREATE TABLE IF NOT EXISTS` tables + indexes).
- **Created:** `BACKEND_IMPLEMENTATION_PROGRESS.md`, `backend/**`, `backend/tests/**`, `backend/API_DOCS.md`, `.env.example` (no secrets).
- **Test safety rule:** Destructive erasure, retention, and tampering tests run strictly inside isolated temporary copies of `shop.db`, `data/`, and `logs/` so the original synthetic dataset remains intact.

---

## Step-by-Step Implementation Plan
1. **Phase 1:** Create `backend/config.py`, `backend/utils/`, `backend/database/db.py`, `backend/database/migrations.py` (all 12 new tables, FKs, unique constraints, indexes, transactions), and run `test_phase1_db.py`.
2. **Phase 2:** Implement consent engine, middleware hook on `POST /api/marketing/send/<id>`, consent routes, and tests (grant → allowed; withdraw → HTTP 403; order fulfilment unaffected).
3. **Phase 3:** Implement real cross-store discovery engine (SQLite + logs + cache + analytics + exports + backups) with strict false-positive protection and multi-format phone normalisation.
4. **Phase 4:** Implement persistent data lineage registry grounded strictly in real discovery results.
5. **Phase 5:** Implement safe, atomic, idempotent erasure engine with per-task tracking, anonymisation of retained transactional rows, `MANUAL_REVIEW` handling for backups/external scopes, demo backup restore tracking, and rescan verification.
6. **Phase 6:** Implement pure-Python downloadable PDF erasure certificate generator grounded in real task and verification records.
7. **Phase 7:** Implement retention policy CRUD, expiry detection, advance notice generation, lightweight scheduler hook, execution history, and verification.
8. **Phase 8:** Implement deterministic, explainable breach detection rules with configurable thresholds on real `access_events` (including `GET /api/admin/export`).
9. **Phase 9:** Implement accurate breach impact scoping (real customer IDs & exposed fields only) and incident lifecycle APIs.
10. **Phase 10:** Implement dynamic plain-language customer notification and regulator report drafts with download endpoints and mandatory `"DRAFT FOR REVIEW"` labels.
11. **Phase 11:** Implement thread-safe canonical SHA-256 hash-chained audit ledger with full verification and tamper detection.
12. **Phase 12:** Implement live SQL-aggregated dashboard APIs with zero hardcoded counts.
13. **Phase 13:** Audit API contracts, CORS allowlist, auth/role checks, request size limits, path traversal protection, error redaction, and generate `backend/API_DOCS.md`.
14. **Phase 14:** Run full automated test suite + live HTTP smoke checks against `backend/app.py` and document results & known limitations.
