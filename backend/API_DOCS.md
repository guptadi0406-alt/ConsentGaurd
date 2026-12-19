# ConsentGuard Backend API Documentation

Base URL: `http://127.0.0.1:8000` (configurable via `CONSENTGUARD_HOST` / `CONSENTGUARD_PORT`)

## Response Envelope

All `/api/privacy/*` endpoints return:
```json
{
  "success": true,
  "data": {},
  "message": "Operation completed"
}
```
List endpoints include `"meta": { "page": 1, "limit": 50, "total": 100 }`.

Errors return:
```json
{
  "success": false,
  "error": { "code": "VALIDATION_ERROR", "message": "..." },
  "message": "..."
}
```

## Optional Headers
- `X-API-Key`: Checked via constant-time `hmac.compare_digest` when `CONSENTGUARD_API_KEY` is set.
- `X-Actor-Id`: Attribution actor recorded in `access_events`, `consent_events`, and `privacy_audit`.
- `X-Actor-Role`: Actor role checked by breach detection rules (`dpo`, `privacy_admin`, `security_admin`, `support`, `staff`).
- `X-Purpose`: Declared processing purpose checked by `RULE-05`.

---

## Endpoints

### Original Seed Endpoints (Backwards-Compatible + Middleware Hooks)
| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/api/users/<id>` | Returns raw user row (or `{}`). Logs to `logs/access.log`, `access_events`, and `privacy_audit`. |
| `GET` | `/api/orders/<id>` | Read-only list of orders for `<id>` (matches seed contract). |
| `GET` | `/api/admin/export?table=users\|orders\|tickets` | Dumps allowlisted table. Logs `access_events`, evaluates breach rules, sets `X-ConsentGuard-Incidents` header when incidents fire. |
| `POST` | `/api/marketing/send/<id>` | **Enforces `marketing` consent server-side.** Returns `403` when missing/withdrawn; `200` and appends `logs/app.log` only when granted. |

### Health & Customers
| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/api/privacy/health` | SQLite integrity, FK status, table count, scheduler/API-key state. |
| `GET` | `/api/privacy/customers` | Paginated search (`?search=&minor=true&mask=true&page=1&limit=25`). PII masked by default. |

### Consent Management
| Method | Path | Body / Params |
| --- | --- | --- |
| `GET` | `/api/privacy/consent/<user_id>` | All 5 purposes + status + minor flag. |
| `POST` | `/api/privacy/consent/grant` | `{ user_id, purpose, reason?, consent_version?, parental_consent_verified? }` |
| `POST` | `/api/privacy/consent/withdraw` | `{ user_id, purpose, reason?, consent_version? }` |
| `GET` | `/api/privacy/consent/history/<user_id>` | Optional `?purpose=` filter. |
| `GET` | `/api/privacy/consent/summary` | Live SQL aggregation by status and purpose. |

### Data Discovery & Lineage
| Method | Path | Notes |
| --- | --- | --- |
| `POST` | `/api/privacy/discovery/scan/<user_id>` | Real scan across SQLite (4 tables), logs (2 files), cache, analytics (11 files), exports, backups. Persists lineage. |
| `GET` | `/api/privacy/discovery/<user_id>` | Cached lineage discovery results (scans on first request if empty). |
| `GET` | `/api/privacy/discovery/summary` | Live record counts across all 10 seed storage locations. |
| `GET` | `/api/privacy/lineage/<user_id>` | Graph-ready `{ nodes, edges }` + lineage records. |
| `GET` | `/api/privacy/lineage/summary` | Aggregated lineage stats by storage type. |
| `POST` | `/api/privacy/lineage/refresh/<user_id>` | Re-runs discovery and replaces user's lineage rows. |

### Erasure & PDF Certificates
| Method | Path | Notes |
| --- | --- | --- |
| `POST` | `/api/privacy/erasure/request` | `{ user_id, reason? }` → discovers data, creates per-store plan & tasks (`201`). |
| `GET` | `/api/privacy/erasure/requests` | Optional `?status=&user_id=`. |
| `GET` | `/api/privacy/erasure/<request_id>` | Full request + task list + verification outcome. |
| `POST` | `/api/privacy/erasure/<request_id>/execute` | Atomic idempotent erasure across mutable stores, `MANUAL_REVIEW` for backups, rescan verification. |
| `GET` | `/api/privacy/erasure/certificate/<request_id>` | Streams real PDF (`application/pdf`); `?format=json` returns metadata. Returns `400` if execution/verification incomplete or failed. |

### Retention Policies
| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/api/privacy/retention/policies` | List all configured policies. |
| `POST` | `/api/privacy/retention/policies` | `{ name, data_category, storage_type, storage_location, retention_days, advance_notice_days, action }` (`201`). |
| `PUT` | `/api/privacy/retention/policies/<policy_id>` | Update policy fields. |
| `DELETE` | `/api/privacy/retention/policies/<policy_id>` | Remove policy. |
| `GET` | `/api/privacy/retention/expiring` | Optional `?as_of=YYYY-MM-DD`. |
| `POST` | `/api/privacy/retention/run` | `{ policy_id?, as_of?, dry_run? }`. |
| `GET` | `/api/privacy/retention/history` | Notice & execution events (`notification_state: GENERATED_NOT_DELIVERED`). |

### Breach Detection & Incident Response
| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/api/privacy/breach/rules` | All 5 explainable rules and live thresholds. |
| `GET` | `/api/privacy/breach/events` | Recent `access_events` (optional `?actor=`). |
| `GET` | `/api/privacy/breach/summary` | Access event & incident counts by severity. |
| `POST` | `/api/privacy/breach/scan-logs` | Idempotently parses historical export lines from `logs/access.log`. |
| `GET` | `/api/privacy/incidents` | Paginated (`?status=&severity=&page=&limit=`). |
| `GET` | `/api/privacy/incidents/<incident_id>` | Detailed incident record + matched rules evidence. |
| `POST` | `/api/privacy/incidents/<incident_id>/status` | `{ status: DETECTED\|INVESTIGATING\|SCOPED\|CONTAINED\|RESOLVED }`. |
| `GET` | `/api/privacy/incidents/<incident_id>/affected-customers` | Paginated real affected customer rows from `users` JOIN. |
| `GET` | `/api/privacy/incidents/<incident_id>/report` | Dynamic customer + regulator **DRAFT** reports; `?download=customer\|regulator` returns `.txt` attachment. |

### Audit Trail & Dashboard
| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/api/privacy/audit` | Paginated SHA-256 chain events (`?event_type=&actor=&search=&page=&limit=`). |
| `GET` | `/api/privacy/audit/summary` | Event totals + live integrity check + honest limitation note. |
| `POST` | `/api/privacy/audit/verify` | Full chain recomputation from genesis (`200` valid, `409` tampered). |
| `GET` | `/api/privacy/dashboard/overview` | Live SQL aggregation of customers, minors, consents, erasures, incidents, audit. |
| `GET` | `/api/privacy/dashboard/consent-stats` | Live consent stats. |
| `GET` | `/api/privacy/dashboard/erasure-stats` | Live erasure stats. |
| `GET` | `/api/privacy/dashboard/breach-stats` | Live breach stats. |
| `GET` | `/api/privacy/dashboard/storage-stats` | Live record counts across all 10 stores. |
| `GET` | `/api/privacy/dashboard/recent-activity` | Latest audit events (`?limit=20`). |
