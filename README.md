# ConsentGuard

**CodeBharat 2026 — PS6: *The Consent Paradox: When Every Click Says Yes***

ConsentGuard is a drop-in privacy governance engine, server-side middleware layer, and web dashboard built non-destructively on top of the official Python/SQLite seed application (`app.py`, `seed.py`, and `README.txt` remain completely untouched).

It enforces three core promises directly on live synthetic data across SQLite, flat logs, and JSON storage:

1. **Purpose-specific consent with real blocking** — Equal-weight `Grant` / `Withdraw` controls per purpose, backed by middleware that blocks `POST /api/marketing/send/<id>` with HTTP `403` when consent is missing or withdrawn.
2. **Verifiable, idempotent erasure & retention** — Cross-storage discovery and lineage across all 10 seed stores, atomic in-place deletion/anonymisation preserving foreign keys and unrelated customers, rescan verification, downloadable pure-Python PDF certificates, and configurable retention policies with advance notices.
3. **Explainable breach detection & reporting** — Five deterministic rules (`RULE-01`–`RULE-05`) monitoring live exports and historical `logs/access.log` entries, exact `users`-joined impact scoping, plain-language customer notices, regulator report drafts, and a canonical SHA-256 hash-chained audit ledger.

> **Important:** ConsentGuard provides **operational guidance only**. It does **not** certify legal compliance. Generated erasure certificates and incident reports are marked `DRAFT FOR REVIEW`, immutable backup archives are flagged `MANUAL_REVIEW` rather than silently deleted, and external third-party copies are explicitly outside automated local coverage.

---

## Architecture

```text
Browser (React 19 + Vite, :5173)
        │  (/api proxy via frontend/vite.config.ts)
        ▼
ConsentGuard Backend (backend/app.py, Python 3 stdlib ThreadingHTTPServer, :8000)
        ├── Middleware: ConsentMiddleware, AccessMonitor
        ├── 11 Services: Consent, Discovery, Lineage, Erasure, Certificate,
        │                Retention, Breach, Incident, Report, Audit, Dashboard
        ├── shop.db (SQLite WAL, FK=ON): 4 seed tables + 12 privacy tables
        ├── Seed files: logs/app.log, logs/access.log, data/{cache,analytics,exports,backups}
        └── backend/runtime/: generated PDFs, draft reports, pre-erasure file snapshots
```

### Repository Structure

| Path | Description |
| --- | --- |
| `app.py`, `seed.py`, `README.txt` | Original unmodified CodeBharat seed application and dataset instructions (never auto-run `seed.py`). |
| `shop.db`, `logs/`, `data/` | Synthetic dataset (500 users, 1,037 orders, 191 tickets, 361 marketing rows; judging subject: `user_402` Ananya Kulkarni). |
| `backend/` | Modular Python 3 **standard-library-only** server, migrations, middleware, services, routes, and isolated test suite. |
| `backend/API_DOCS.md` | Complete endpoint reference and response envelope documentation. |
| `frontend/` | React 19 + Vite 8 + TypeScript 7 + Tailwind CSS v4 dashboard (11 live pages). |
| `.env.example` | Environment variable template (auto-loaded from `.env` by `backend/config.py`). |

---

## Quick Start

### Prerequisites
- Python 3 (no third-party Python packages required)
- Node.js & npm (for the frontend)

### 1. Start the Backend
```bash
python3 -m backend.app
```
Runs at `http://127.0.0.1:8000` and applies safe, idempotent `CREATE TABLE IF NOT EXISTS` migrations for the 12 privacy tables on `shop.db` without altering existing seed rows.

### 2. Start the Frontend
```bash
cd frontend
npm install   # first time only
npm run dev
```
Runs at `http://localhost:5173/` and proxies all `/api/*` requests to `http://localhost:8000` (configurable via `VITE_BACKEND_URL`).

### 3. Production Frontend Build
```bash
cd frontend && npm run build
```

---

## Environment Configuration

Copy `.env.example` to `.env` if you want to override defaults (existing OS environment variables always take precedence):

| Variable | Default | Description |
| --- | --- | --- |
| `CONSENTGUARD_HOST` / `CONSENTGUARD_PORT` | `127.0.0.1` / `8000` | Backend bind address and port |
| `CONSENTGUARD_ALLOWED_ORIGINS` | `localhost/127.0.0.1:5173,4173` | Exact CORS origin allowlist |
| `CONSENTGUARD_API_KEY` | *(empty)* | Optional `X-API-Key` gate checked via `hmac.compare_digest` (pair with `VITE_CONSENTGUARD_API_KEY` in frontend) |
| `CONSENTGUARD_MAX_BODY_BYTES` | `1048576` | Request body size limit (1 MiB) |
| `CONSENTGUARD_BULK_EXPORT_THRESHOLD` | `50` | `RULE-01` bulk export record threshold |
| `CONSENTGUARD_EXPORT_VOLUME_THRESHOLD` | `200` | `RULE-02` unusual export volume threshold |
| `CONSENTGUARD_REPEATED_ACCESS_THRESHOLD` | `5` | `RULE-04` repeated access count threshold |
| `CONSENTGUARD_REPEATED_ACCESS_WINDOW_MIN` | `10` | `RULE-04` rolling time window (minutes) |
| `CONSENTGUARD_BLOCK_MINOR_MARKETING` | `true` | Require `parental_consent_verified: true` for users under 18 |
| `CONSENTGUARD_ENABLE_SCHEDULER` | `false` | Enable background retention sweep daemon |
| `VITE_BACKEND_URL` | `http://localhost:8000` | Vite `/api` proxy target |
| `VITE_CONSENTGUARD_API_KEY` | *(empty)* | Optional frontend `X-API-Key` header value |

---

## Dashboard Pages

1. **Overview** — Live SQLite KPIs, consent breakdown bar, grouped `user_402` storage footprint, recent hash-chained audit events, and quick scan/export actions.
2. **Customers** — Paginated search across all 500 synthetic customers (email/phone masked by default), minor filter, and profile drawer with Overview (plus logged raw `GET /api/users/<id>` fetch), Consent, Orders, Locations, and Erasure tabs.
3. **Consent** — Independent equal-friction `Grant` / `Withdraw` controls for all 5 purposes (`order_fulfilment`, `customer_support`, `marketing`, `analytics`, `third_party_sharing`), minor parental-consent gate, append-only history modal, purpose totals, and live `POST /api/marketing/send/<id>` enforcement tester (`403` vs `200`).
4. **Data discovery** — Live boundary-safe scan across all 10 seed stores (no name-only matching to prevent collisions across 126 duplicate names in `shop.db`) with click-to-filter findings.
5. **Data lineage** — Interactive SVG flow graph generated strictly from persisted `data_lineage` rows (omits `0`-match stores such as `analytics` for `user_402`).
6. **Erasure requests** — Plan, execute, verify, and track per-store erasure tasks (in-place SQLite anonymisation, marketing deletion, atomic log redaction, cache eviction, `MANUAL_REVIEW` for backups) and stream real PDF 1.4 certificates once verified.
7. **Retention** — Policy CRUD, expiry evaluation, read-only dry runs, live runs, and `GENERATED_NOT_DELIVERED` advance notice history.
8. **Breach monitor** — Rule thresholds (`RULE-01`–`RULE-05`), idempotent `logs/access.log` importer (deduplicated against live exports, UTC-normalized), live bulk export tester, and recorded `access_events`.
9. **Incidents** — Queue triage, status transitions (`DETECTED` → `INVESTIGATING` → `SCOPED` → `CONTAINED` → `RESOLVED`), real `users`-joined affected customer list, exposed fields, evidence JSON, and downloadable `.txt` **DRAFT** customer notice & regulator report.
10. **Audit log** — Searchable, paginated `privacy_audit` ledger with PII scrubbing (`[OMITTED_PII]`), chain-link visualizer, and server-side SHA-256 chain verification (`POST /api/privacy/audit/verify`).
11. **Settings** — Theme & contact-masking toggles, read-only breach rules & retention overview, live 10-store counts, backend health, and connected API inventory.

---

## Database & Storage

- **Original seed tables (preserved):** `users`, `orders`, `tickets`, `marketing_list`
- **Added governance tables (`CREATE TABLE IF NOT EXISTS`):** `consents`, `consent_events`, `data_lineage`, `erasure_requests`, `erasure_tasks`, `erasure_certificates`, `retention_policies`, `retention_events`, `access_events`, `security_incidents`, `incident_affected_customers`, `privacy_audit`
- **Safety:** `PRAGMA foreign_keys = ON`, `WAL` journal mode, `RLock`-serialized transactions, per-request thread connection cleanup, shared `FILE_MUTATION_LOCK` across log appends and atomic temp-file + `os.replace` rewrites.

See [backend/API_DOCS.md](backend/API_DOCS.md) for the full list of endpoints, query parameters, headers, and JSON envelopes.

---

## Testing

All backend tests run inside **isolated temporary copies** of `shop.db`, `logs/`, and `data/` so destructive erasure, retention, and audit-tampering checks never alter the original synthetic dataset:

```bash
python3 -m unittest discover -s backend/tests -v
```

Latest verified results:
- **Backend suite:** 19/19 tests passing (`1.475s`)
- **Frontend build (`tsc --noEmit && vite build`):** Passing cleanly (`172ms`)

---

## Known Limitations & Disclosures

- **Backup archives & external processors:** `data/backups/users_backup_2026-10-31.json` is never auto-deleted (flagged `MANUAL_REVIEW`). External third-party copies are out of scope.
- **No external delivery:** Retention advance notices are marked `GENERATED_NOT_DELIVERED`; incident notices and regulator filings are drafts marked `NOT SENT` / `NOT SUBMITTED`.
- **Hash-chain trust boundary:** SHA-256 chaining provides tamper-evidence relative to the stored chain; someone with direct filesystem write access to `shop.db` could still rewrite the chain from genesis unless anchored externally.
- **Local demo defaults:** `CONSENTGUARD_API_KEY` defaults to empty for frictionless local Vite proxying; set it before exposing the backend beyond `localhost`. Direct `<a href>` PDF/report downloads require browser/fetch-blob auth updates if `CONSENTGUARD_API_KEY` is turned on.
- **Header attribution:** `X-Actor-Id` and `X-Actor-Role` headers are trusted for local demos when no API key is configured.
