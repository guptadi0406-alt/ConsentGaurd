"""Configurable data retention policy engine, expiry detector, and lightweight scheduler."""
from __future__ import annotations

import datetime as dt
import json
import threading
import uuid
from typing import Any, Dict, List

from backend.config import AppConfig
from backend.database.db import Database
from backend.services.audit_service import AuditService
from backend.utils.file_ops import FILE_MUTATION_LOCK, atomic_write_json, safe_read_json
from backend.utils.validators import (
    parse_bool,
    utc_now_iso,
    validate_actor,
    validate_non_empty_str,
    validate_positive_int,
    validate_retention_action,
    validate_safe_id,
)

ALLOWED_RETENTION_STORAGE_TYPES = (
    "sqlite_tickets",
    "sqlite_orders",
    "sqlite_marketing",
    "cache",
    "analytics",
    "exports",
    "app_log",
    "backups",
)


def _parse_iso_date(raw: str | None) -> dt.date | None:
    if not raw:
        return None
    try:
        return dt.date.fromisoformat(str(raw).replace(" ", "T")[:10])
    except ValueError:
        return None


class RetentionService:
    """Evaluates expiry dates, emits draft advance notices, and executes retention actions."""

    def __init__(self, db: Database, audit: AuditService, config: AppConfig) -> None:
        self.db = db
        self.audit = audit
        self.config = config

    def _validate_storage_type(self, st: str) -> str:
        val = (st or "").strip().lower()
        if val not in ALLOWED_RETENTION_STORAGE_TYPES:
            raise ValueError(
                f"Unsupported storage_type '{val}'. Allowed: {', '.join(ALLOWED_RETENTION_STORAGE_TYPES)}"
            )
        return val

    def create_policy(self, data: Dict[str, Any], *, actor: str = "dpo") -> Dict[str, Any]:
        name = validate_non_empty_str(data.get("name"), "name", max_len=120)
        data_category = validate_non_empty_str(data.get("data_category", "general"), "data_category", max_len=80)
        storage_type = self._validate_storage_type(str(data.get("storage_type", "")))
        storage_location = validate_non_empty_str(
            data.get("storage_location") or storage_type, "storage_location", max_len=160
        )
        retention_days = validate_positive_int(data.get("retention_days"), "retention_days", allow_zero=True)
        advance_notice_days = validate_positive_int(
            data.get("advance_notice_days", 7), "advance_notice_days", allow_zero=True
        )
        action = validate_retention_action(data.get("action", "ANONYMISE"))
        active = 1 if parse_bool(data.get("active"), "active", default=True) else 0

        pid = data.get("id")
        policy_id = validate_safe_id(pid, "policy_id") if pid else f"RET-{uuid.uuid4().hex[:8].upper()}"
        now = utc_now_iso()

        self.db.execute(
            """
            INSERT INTO retention_policies
            (id, name, data_category, storage_type, storage_location, retention_days,
             advance_notice_days, action, active, last_run_at, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
            """,
            (
                policy_id,
                name,
                data_category,
                storage_type,
                storage_location,
                retention_days,
                advance_notice_days,
                action,
                active,
                now,
                now,
            ),
        )
        self.audit.record(
            event_type="RETENTION_POLICY_CREATED",
            actor=validate_actor(actor, default="dpo"),
            payload={"policy_id": policy_id, "storage_type": storage_type, "retention_days": retention_days, "action": action},
        )
        return self.get_policy(policy_id)

    def list_policies(self) -> List[Dict[str, Any]]:
        rows = self.db.query_all("SELECT * FROM retention_policies ORDER BY created_at DESC")
        for r in rows:
            r["active"] = bool(r["active"])
        return rows

    def get_policy(self, policy_id: str) -> Dict[str, Any]:
        pid = validate_safe_id(policy_id, "policy_id")
        row = self.db.query_one("SELECT * FROM retention_policies WHERE id = ?", (pid,))
        if row is None:
            raise LookupError(f"Retention policy '{pid}' not found")
        row["active"] = bool(row["active"])
        return row

    def update_policy(self, policy_id: str, data: Dict[str, Any], *, actor: str = "dpo") -> Dict[str, Any]:
        curr = self.get_policy(policy_id)
        name = validate_non_empty_str(data.get("name", curr["name"]), "name", max_len=120)
        category = validate_non_empty_str(data.get("data_category", curr["data_category"]), "data_category", max_len=80)
        retention_days = validate_positive_int(
            data.get("retention_days", curr["retention_days"]), "retention_days", allow_zero=True
        )
        notice_days = validate_positive_int(
            data.get("advance_notice_days", curr["advance_notice_days"]), "advance_notice_days", allow_zero=True
        )
        action = validate_retention_action(data.get("action", curr["action"]))
        active = 1 if parse_bool(data.get("active"), "active", default=bool(curr["active"])) else 0
        now = utc_now_iso()

        self.db.execute(
            """
            UPDATE retention_policies
            SET name = ?, data_category = ?, retention_days = ?, advance_notice_days = ?,
                action = ?, active = ?, updated_at = ?
            WHERE id = ?
            """,
            (name, category, retention_days, notice_days, action, active, now, curr["id"]),
        )
        self.audit.record(
            event_type="RETENTION_POLICY_UPDATED",
            actor=validate_actor(actor, default="dpo"),
            payload={"policy_id": curr["id"], "retention_days": retention_days, "action": action, "active": bool(active)},
        )
        return self.get_policy(curr["id"])

    def delete_policy(self, policy_id: str, *, actor: str = "dpo") -> Dict[str, Any]:
        curr = self.get_policy(policy_id)
        self.db.execute("DELETE FROM retention_policies WHERE id = ?", (curr["id"],))
        self.audit.record(
            event_type="RETENTION_POLICY_DELETED",
            actor=validate_actor(actor, default="dpo"),
            payload={"policy_id": curr["id"]},
        )
        return {"deleted": True, "policy_id": curr["id"]}

    def _inspect_store_for_expiry(
        self,
        policy: Dict[str, Any],
        as_of: dt.date,
    ) -> Dict[str, Any]:
        cutoff_expired = as_of - dt.timedelta(days=int(policy["retention_days"]))
        cutoff_notice = as_of - dt.timedelta(days=max(0, int(policy["retention_days"]) - int(policy["advance_notice_days"])))
        st = policy["storage_type"]
        expired = 0
        upcoming = 0

        if st == "sqlite_tickets":
            for r in self.db.query_all("SELECT created_at, message FROM tickets"):
                if r["message"] == "[REDACTED_BY_ERASURE]":
                    continue
                d = _parse_iso_date(r["created_at"])
                if d and d <= cutoff_expired:
                    expired += 1
                elif d and d <= cutoff_notice:
                    upcoming += 1

        elif st == "sqlite_orders":
            for r in self.db.query_all("SELECT created_at, ship_phone FROM orders"):
                if r["ship_phone"] == "REDACTED":
                    continue
                d = _parse_iso_date(r["created_at"])
                if d and d <= cutoff_expired:
                    expired += 1
                elif d and d <= cutoff_notice:
                    upcoming += 1

        elif st == "sqlite_marketing":
            cnt = int((self.db.query_one("SELECT COUNT(*) AS c FROM marketing_list") or {"c": 0})["c"])
            if int(policy["retention_days"]) == 0:
                expired = cnt
            elif int(policy["retention_days"]) <= int(policy["advance_notice_days"]):
                upcoming = cnt

        elif st == "cache":
            cache = safe_read_json(self.config.cache_path, default={})
            cnt = len(cache) if isinstance(cache, dict) else 0
            if int(policy["retention_days"]) == 0:
                expired = cnt
            elif int(policy["retention_days"]) <= int(policy["advance_notice_days"]):
                upcoming = cnt

        elif st == "analytics":
            if self.config.analytics_dir.exists():
                for path in sorted(self.config.analytics_dir.glob("*.json")):
                    arr = safe_read_json(path, default=[])
                    if not isinstance(arr, list):
                        continue
                    for ev in arr:
                        if ev.get("phone_hash_hint") == "REDACTED":
                            continue
                        d = _parse_iso_date(ev.get("ts"))
                        if d and d <= cutoff_expired:
                            expired += 1
                        elif d and d <= cutoff_notice:
                            upcoming += 1

        elif st == "exports":
            if self.config.exports_dir.exists():
                for path in sorted(self.config.exports_dir.glob("*.json")):
                    arr = safe_read_json(path, default=[])
                    if not isinstance(arr, list):
                        continue
                    for row in arr:
                        if row.get("ship_phone") == "REDACTED":
                            continue
                        d = _parse_iso_date(row.get("created_at"))
                        if d and d <= cutoff_expired:
                            expired += 1
                        elif d and d <= cutoff_notice:
                            upcoming += 1

        elif st == "backups":
            if self.config.backups_dir.exists():
                for path in sorted(self.config.backups_dir.glob("*.json")):
                    arr = safe_read_json(path, default=[])
                    if isinstance(arr, list):
                        # Extract date from filename if present (e.g. users_backup_2026-10-31.json)
                        part = path.stem.split("_")[-1]
                        d = _parse_iso_date(part)
                        if d and d <= cutoff_expired:
                            expired += len(arr)
                        elif d and d <= cutoff_notice:
                            upcoming += len(arr)

        elif st == "app_log":
            if self.config.app_log_path.exists():
                with self.config.app_log_path.open("r", encoding="utf-8", errors="replace") as handle:
                    for line in handle:
                        if "[REDACTED_USER]" in line:
                            continue
                        d = _parse_iso_date(line[:10])
                        if d and d <= cutoff_expired:
                            expired += 1
                        elif d and d <= cutoff_notice:
                            upcoming += 1

        return {
            "policy_id": policy["id"],
            "policy_name": policy["name"],
            "storage_type": st,
            "storage_location": policy["storage_location"],
            "retention_days": policy["retention_days"],
            "advance_notice_days": policy["advance_notice_days"],
            "action": policy["action"],
            "as_of": as_of.isoformat(),
            "expired_cutoff": cutoff_expired.isoformat(),
            "notice_cutoff": cutoff_notice.isoformat(),
            "expired_records": expired,
            "upcoming_notice_records": upcoming,
        }

    def get_expiring(self, *, as_of_date: str | None = None) -> Dict[str, Any]:
        as_of = _parse_iso_date(as_of_date) or dt.date.today()
        items = [
            self._inspect_store_for_expiry(p, as_of)
            for p in self.list_policies()
            if p["active"]
        ]
        return {
            "as_of": as_of.isoformat(),
            "policies_checked": len(items),
            "total_expired_records": sum(i["expired_records"] for i in items),
            "total_upcoming_records": sum(i["upcoming_notice_records"] for i in items),
            "items": items,
        }

    def _record_event(
        self,
        *,
        policy_id: str,
        event_type: str,
        target_ref: str,
        records_affected: int,
        status: str,
        notification_state: str,
        detail: Dict[str, Any],
    ) -> None:
        self.db.execute(
            """
            INSERT INTO retention_events
            (policy_id, event_type, target_ref, records_affected, status, notification_state, detail_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (policy_id, event_type, target_ref, records_affected, status, notification_state, json.dumps(detail), utc_now_iso()),
        )

    def run_policies(
        self,
        *,
        policy_id: str | None = None,
        as_of_date: str | None = None,
        dry_run: bool = False,
        actor: str = "retention_scheduler",
    ) -> Dict[str, Any]:
        as_of = _parse_iso_date(as_of_date) or dt.date.today()
        clean_actor = validate_actor(actor, default="retention_scheduler")
        policies = [self.get_policy(policy_id)] if policy_id else [p for p in self.list_policies() if p["active"]]

        results: List[Dict[str, Any]] = []
        for p in policies:
            scan = self._inspect_store_for_expiry(p, as_of)
            cutoff = dt.date.fromisoformat(scan["expired_cutoff"])
            st = p["storage_type"]
            action = p["action"]

            # 1. Generate advance notice event only on live runs (dry_run must stay read-only)
            if not dry_run and scan["upcoming_notice_records"] > 0:
                self._record_event(
                    policy_id=p["id"],
                    event_type="ADVANCE_NOTICE_GENERATED",
                    target_ref=p["storage_location"],
                    records_affected=scan["upcoming_notice_records"],
                    status="GENERATED",
                    notification_state="GENERATED_NOT_DELIVERED",
                    detail={
                        "message": (
                            f"Advance notice generated for {scan['upcoming_notice_records']} records "
                            f"under policy '{p['name']}'. No external email/SMS delivery integration configured."
                        ),
                        "as_of": as_of.isoformat(),
                    },
                )

            affected = 0
            outcome = "NO_EXPIRED_RECORDS"
            note = "No records past cutoff date."

            if scan["expired_records"] > 0:
                if dry_run:
                    outcome = "DRY_RUN_MATCHED"
                    affected = scan["expired_records"]
                    note = f"Dry run matched {affected} expired records; no data modified."
                elif st == "backups" or action in ("ARCHIVE_REVIEW", "MANUAL_REVIEW"):
                    outcome = "MANUAL_REVIEW"
                    affected = scan["expired_records"]
                    note = "Archive/manual policy flagged for human DPO review; no automated deletion performed."
                elif st == "sqlite_tickets":
                    with self.db.transaction() as conn:
                        rows = conn.execute("SELECT id, created_at, message FROM tickets").fetchall()
                        for r in rows:
                            d = _parse_iso_date(r["created_at"])
                            if d and d <= cutoff and r["message"] != "[REDACTED_BY_ERASURE]":
                                conn.execute(
                                    "UPDATE tickets SET message = '[REDACTED_BY_ERASURE]' WHERE id = ?",
                                    (r["id"],),
                                )
                                affected += 1
                    outcome = "COMPLETED"
                    note = "Expired ticket messages anonymised."
                elif st == "sqlite_orders":
                    with self.db.transaction() as conn:
                        rows = conn.execute("SELECT id, created_at, ship_phone FROM orders").fetchall()
                        for r in rows:
                            d = _parse_iso_date(r["created_at"])
                            if d and d <= cutoff and r["ship_phone"] != "REDACTED":
                                conn.execute(
                                    "UPDATE orders SET ship_address = 'REDACTED', ship_phone = 'REDACTED' WHERE id = ?",
                                    (r["id"],),
                                )
                                affected += 1
                    outcome = "COMPLETED"
                    note = "Expired order shipping PII anonymised; amounts retained."
                elif st == "analytics":
                    with FILE_MUTATION_LOCK:
                        if self.config.analytics_dir.exists():
                            for path in sorted(self.config.analytics_dir.glob("*.json")):
                                arr = safe_read_json(path, default=[])
                                if not isinstance(arr, list):
                                    continue
                                changed = False
                                for ev in arr:
                                    d = _parse_iso_date(ev.get("ts"))
                                    if d and d <= cutoff and ev.get("phone_hash_hint") != "REDACTED":
                                        ev["user"] = "anon_retention"
                                        ev["phone_hash_hint"] = "REDACTED"
                                        ev["city"] = "REDACTED"
                                        affected += 1
                                        changed = True
                                if changed:
                                    atomic_write_json(path, arr)
                    outcome = "COMPLETED"
                    note = "Expired analytics events pseudonymised."
                elif st == "exports":
                    with FILE_MUTATION_LOCK:
                        if self.config.exports_dir.exists():
                            for path in sorted(self.config.exports_dir.glob("*.json")):
                                arr = safe_read_json(path, default=[])
                                if not isinstance(arr, list):
                                    continue
                                changed = False
                                for row in arr:
                                    d = _parse_iso_date(row.get("created_at"))
                                    if d and d <= cutoff and row.get("ship_phone") != "REDACTED":
                                        row["user_id"] = "anon_retention"
                                        row["ship_address"] = "REDACTED"
                                        row["ship_phone"] = "REDACTED"
                                        affected += 1
                                        changed = True
                                if changed:
                                    atomic_write_json(path, arr)
                    outcome = "COMPLETED"
                    note = "Expired export rows anonymised."
                elif st == "cache" and int(p["retention_days"]) == 0:
                    with FILE_MUTATION_LOCK:
                        cache = safe_read_json(self.config.cache_path, default={})
                        if isinstance(cache, dict) and cache:
                            affected = len(cache)
                            atomic_write_json(self.config.cache_path, {})
                    outcome = "COMPLETED"
                    note = "Expired session cache cleared."
                elif st == "sqlite_marketing" and int(p["retention_days"]) == 0:
                    with self.db.transaction() as conn:
                        affected = conn.execute("DELETE FROM marketing_list").rowcount
                    outcome = "COMPLETED"
                    note = "Expired marketing rows deleted."
                else:
                    outcome = "MANUAL_REVIEW"
                    affected = scan["expired_records"]
                    note = f"Automated execution not enabled for storage_type='{st}'; manual review required."

                # Verify post-run residual count
                verify = self._inspect_store_for_expiry(p, as_of)
                self._record_event(
                    policy_id=p["id"],
                    event_type="RETENTION_EXECUTED" if not dry_run else "RETENTION_DRY_RUN",
                    target_ref=p["storage_location"],
                    records_affected=affected,
                    status=outcome,
                    notification_state="NOT_APPLICABLE",
                    detail={"note": note, "remaining_expired_after_run": verify["expired_records"]},
                )
                if not dry_run:
                    self.db.execute(
                        "UPDATE retention_policies SET last_run_at = ?, updated_at = ? WHERE id = ?",
                        (utc_now_iso(), utc_now_iso(), p["id"]),
                    )
                self.audit.record(
                    event_type="RETENTION_EXPIRY",
                    actor=clean_actor,
                    payload={
                        "policy_id": p["id"],
                        "storage_type": st,
                        "action": action,
                        "dry_run": dry_run,
                        "records_affected": affected,
                        "outcome": outcome,
                    },
                )
                results.append(
                    {
                        "policy_id": p["id"],
                        "policy_name": p["name"],
                        "storage_type": st,
                        "records_affected": affected,
                        "outcome": outcome,
                        "note": note,
                        "remaining_expired_after_run": verify["expired_records"],
                        "upcoming_notice_records": scan["upcoming_notice_records"],
                    }
                )
            else:
                if not dry_run:
                    self.db.execute(
                        "UPDATE retention_policies SET last_run_at = ?, updated_at = ? WHERE id = ?",
                        (utc_now_iso(), utc_now_iso(), p["id"]),
                    )
                results.append(
                    {
                        "policy_id": p["id"],
                        "policy_name": p["name"],
                        "storage_type": st,
                        "records_affected": 0,
                        "outcome": outcome,
                        "note": note,
                        "remaining_expired_after_run": 0,
                        "upcoming_notice_records": scan["upcoming_notice_records"],
                    }
                )

        return {"as_of": as_of.isoformat(), "dry_run": dry_run, "results": results}

    def list_history(self, *, policy_id: str | None = None, limit: int = 100) -> List[Dict[str, Any]]:
        if policy_id:
            rows = self.db.query_all(
                "SELECT * FROM retention_events WHERE policy_id = ? ORDER BY id DESC LIMIT ?",
                (validate_safe_id(policy_id, "policy_id"), limit),
            )
        else:
            rows = self.db.query_all("SELECT * FROM retention_events ORDER BY id DESC LIMIT ?", (limit,))
        for r in rows:
            if r.get("detail_json"):
                try:
                    r["detail"] = json.loads(r["detail_json"])
                except json.JSONDecodeError:
                    r["detail"] = None
            else:
                r["detail"] = None
            r.pop("detail_json", None)
        return rows


class RetentionScheduler:
    """Lightweight opt-in background daemon thread running retention sweeps."""

    def __init__(self, service: RetentionService, interval_seconds: int = 60) -> None:
        self.service = service
        self.interval_seconds = max(5, interval_seconds)
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        if self._thread is not None and self._thread.is_alive():
            return
        self._stop.clear()
        self._thread = threading.Thread(target=self._loop, name="cg-retention-scheduler", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join(timeout=2.0)

    def _loop(self) -> None:
        while not self._stop.wait(self.interval_seconds):
            try:
                self.service.run_policies(actor="retention_scheduler")
            except Exception:
                pass
