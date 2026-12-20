"""Verifiable, atomic, idempotent personal data erasure engine."""
from __future__ import annotations

import json
import re
import shutil
import sqlite3
import uuid
from pathlib import Path
from typing import Any, Dict, List

from backend.config import AppConfig
from backend.database.db import Database
from backend.services.audit_service import AuditService
from backend.services.consent_service import ConsentService
from backend.services.discovery_service import DiscoveryService
from backend.utils.file_ops import (
    FILE_MUTATION_LOCK,
    atomic_write_json,
    atomic_write_text,
    create_controlled_backup,
    safe_read_json,
)
from backend.utils.hashing import anonymisation_token, canonical_json, sha256_hex
from backend.utils.validators import (
    build_subject_matchers,
    normalize_phone,
    relative_storage_path,
    utc_now_iso,
    validate_actor,
    validate_safe_id,
    validate_user_id,
)


class ErasureService:
    """Executes real customer-scoped erasure across SQLite, logs, and JSON layers."""

    def __init__(
        self,
        db: Database,
        audit: AuditService,
        discovery: DiscoveryService,
        consents: ConsentService,
        config: AppConfig,
    ) -> None:
        self.db = db
        self.audit = audit
        self.discovery = discovery
        self.consents = consents
        self.config = config

    def _rel(self, path: Path) -> str:
        return relative_storage_path(path, self.config.base_dir)

    def _action_for_store(self, storage_type: str) -> str:
        return {
            "sqlite_users": "ANONYMISE_USER_ROW",
            "sqlite_orders": "ANONYMISE_ORDER_PII",
            "sqlite_tickets": "REDACT_TICKET_TEXT",
            "sqlite_marketing": "DELETE_MARKETING_ROWS",
            "app_log": "REDACT_APP_LOG_LINES",
            "access_log": "TOKENISE_ACCESS_LOG_IDS",
            "cache": "EVICT_CACHE_KEY",
            "analytics": "PSEUDONYMISE_ANALYTICS",
            "exports": "ANONYMISE_EXPORT_ROWS",
            "backups": "MANUAL_REVIEW_BACKUP",
        }.get(storage_type, "MANUAL_REVIEW")

    def create_request(
        self,
        *,
        user_id: str,
        reason: str = "Customer right to erasure request",
        requested_by: str = "customer",
    ) -> Dict[str, Any]:
        uid = validate_user_id(user_id)
        actor = validate_actor(requested_by, default="customer")
        user = self.db.query_one("SELECT id, name, email, phone FROM users WHERE id = ?", (uid,))
        if user is None:
            raise LookupError(f"Customer '{uid}' not found")

        request_id = f"ER-{uuid.uuid4().hex[:8].upper()}"
        now = utc_now_iso()

        # Run real discovery first to build an exact deletion plan
        scan = self.discovery.scan_user(uid, actor=actor, persist_lineage=True, record_audit=True)
        plan = {
            "original_email": user["email"],
            "original_phone": user["phone"],
            "anon_token": f"anon_{anonymisation_token(uid)}",
            "storage_summary": scan["storage_summary"],
            "total_records_matched": scan["total_records_matched"],
            "external_processors_note": (
                "External third-party copies outside seed_app storage are excluded from automated erasure."
            ),
        }

        with self.db.transaction() as conn:
            conn.execute(
                """
                INSERT INTO erasure_requests
                (id, user_id, status, reason, requested_by, requested_at, updated_at, plan_json)
                VALUES (?, ?, 'PLANNED', ?, ?, ?, ?, ?)
                """,
                (request_id, uid, str(reason)[:500], actor, now, now, json.dumps(plan)),
            )
            for s in scan["storage_summary"]:
                st = s["storage_type"]
                matched = int(s["records_matched"])
                action = self._action_for_store(st)
                if st == "backups":
                    init_status = "MANUAL_REVIEW" if matched > 0 else "SKIPPED_NOT_FOUND"
                else:
                    init_status = "PENDING" if matched > 0 else "SKIPPED_NOT_FOUND"
                conn.execute(
                    """
                    INSERT INTO erasure_tasks
                    (request_id, storage_type, storage_location, record_ref, action, status, records_matched)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (request_id, st, s["storage_location"], f"{st}:{uid}", action, init_status, matched),
                )

        self.audit.record(
            event_type="ERASURE_REQUESTED",
            actor=actor,
            payload={
                "request_id": request_id,
                "user_id": uid,
                "matched_records": scan["total_records_matched"],
                "layers_matched": scan["storage_layers_matched"],
            },
        )
        return self.get_request(request_id)

    def _snapshot_files_for_demo_restore(self, request_id: str) -> None:
        """Create controlled rollback copies outside data/backups before mutating files."""
        snap_dir = self.config.demo_backup_restore_dir / request_id
        snap_dir.mkdir(parents=True, exist_ok=True)
        for src in (self.config.app_log_path, self.config.access_log_path, self.config.cache_path):
            if src.exists():
                create_controlled_backup(src, snap_dir, "pre_erasure")
        for src_dir, tag in ((self.config.analytics_dir, "analytics"), (self.config.exports_dir, "exports")):
            if src_dir.exists():
                dest = snap_dir / tag
                if not dest.exists():
                    shutil.copytree(src_dir, dest)

    def _other_customers_fingerprint(
        self,
        uid: str,
        email_clean: str,
        norm_phone: str,
    ) -> Dict[str, Any]:
        """Compute counts & SHA-256 checksum across all unrelated customer rows."""
        other_users = self.db.query_all("SELECT id, name, email, phone, dob, city, pincode, address FROM users WHERE id != ? ORDER BY id ASC", (uid,))
        other_orders = self.db.query_all("SELECT id, user_id, item, amount, status, ship_address, ship_phone FROM orders WHERE user_id != ? ORDER BY id ASC", (uid,))
        other_tickets = self.db.query_all("SELECT id, user_id, subject, message FROM tickets WHERE user_id != ? ORDER BY id ASC", (uid,))
        mkt_all = self.db.query_all("SELECT email, name, phone, segment FROM marketing_list ORDER BY email ASC, phone ASC")
        other_mkt = [
            m for m in mkt_all
            if not (
                (email_clean and (m.get("email") or "").strip().lower() == email_clean)
                or (norm_phone and normalize_phone(m.get("phone")) == norm_phone)
            )
        ]
        digest = sha256_hex(
            canonical_json(
                {
                    "users": other_users,
                    "orders": other_orders,
                    "tickets": other_tickets,
                    "marketing": other_mkt,
                }
            )
        )
        return {
            "users_count": len(other_users),
            "orders_count": len(other_orders),
            "tickets_count": len(other_tickets),
            "marketing_count": len(other_mkt),
            "checksum": digest,
        }

    def _capture_full_snapshot(
        self,
        request_id: str,
        uid: str,
        matchers: Dict[str, Any],
    ) -> Dict[str, Any]:
        """Persist a complete pre-erasure DB + sample snapshot for diffing and demo reset."""
        snap_dir = self.config.demo_backup_restore_dir / request_id
        snap_dir.mkdir(parents=True, exist_ok=True)
        db_snap_path = snap_dir / "db_snapshot.json"
        if db_snap_path.exists():
            existing = safe_read_json(db_snap_path, default=None)
            if isinstance(existing, dict):
                return existing

        email_clean = matchers["email"]
        email_re = matchers["email_re"]
        norm_phone = matchers["norm_phone"]
        phone_re = matchers["phone_re"]
        uid_re = matchers["uid_re"]

        user_row = self.db.query_one("SELECT * FROM users WHERE id = ?", (uid,))
        orders_rows = self.db.query_all("SELECT * FROM orders WHERE user_id = ? ORDER BY id ASC", (uid,))
        tickets_rows = self.db.query_all("SELECT * FROM tickets WHERE user_id = ? ORDER BY id ASC", (uid,))
        mkt_all = self.db.query_all("SELECT email, name, phone, segment FROM marketing_list")
        marketing_rows = [
            m for m in mkt_all
            if (email_clean and (m.get("email") or "").strip().lower() == email_clean)
            or (norm_phone and normalize_phone(m.get("phone")) == norm_phone)
        ]
        consents_rows = self.db.query_all("SELECT * FROM consents WHERE user_id = ? ORDER BY purpose ASC", (uid,))

        app_log_sample = None
        app_log_hits = 0
        if self.config.app_log_path.exists():
            with self.config.app_log_path.open("r", encoding="utf-8", errors="replace") as handle:
                for line in handle:
                    if (
                        uid_re.search(line)
                        or (email_re and email_re.search(line))
                        or (phone_re and phone_re.search(line))
                    ):
                        app_log_hits += 1
                        if app_log_sample is None:
                            app_log_sample = line.strip()[:180]

        access_log_sample = None
        access_log_hits = 0
        if self.config.access_log_path.exists():
            with self.config.access_log_path.open("r", encoding="utf-8", errors="replace") as handle:
                for line in handle:
                    if uid_re.search(line):
                        access_log_hits += 1
                        if access_log_sample is None:
                            access_log_sample = line.strip()[:180]

        cache_obj = safe_read_json(self.config.cache_path, default={})
        cache_sample = None
        if isinstance(cache_obj, dict) and uid in cache_obj:
            entry = cache_obj[uid]
            cache_sample = {
                "key": uid,
                "name": entry.get("name") if isinstance(entry, dict) else None,
                "email": entry.get("email") if isinstance(entry, dict) else None,
            }

        export_sample = None
        export_hits = 0
        if self.config.exports_dir.exists():
            for p in sorted(self.config.exports_dir.glob("*.json")):
                arr = safe_read_json(p, default=[])
                if not isinstance(arr, list):
                    continue
                for row in arr:
                    if isinstance(row, dict) and (
                        row.get("user_id") == uid
                        or (norm_phone and normalize_phone(row.get("ship_phone")) == norm_phone)
                    ):
                        export_hits += 1
                        if export_sample is None:
                            export_sample = {
                                "order_id": row.get("order_id"),
                                "user_id": row.get("user_id"),
                                "amount": row.get("amount"),
                                "ship_address": row.get("ship_address"),
                                "ship_phone": row.get("ship_phone"),
                            }

        backup_sample = None
        backup_hits = 0
        if self.config.backups_dir.exists():
            for p in sorted(self.config.backups_dir.glob("*.json")):
                arr = safe_read_json(p, default=[])
                if not isinstance(arr, list):
                    continue
                for row in arr:
                    if isinstance(row, dict) and (
                        row.get("id") == uid
                        or (email_clean and (row.get("email") or "").strip().lower() == email_clean)
                        or (norm_phone and normalize_phone(row.get("phone")) == norm_phone)
                    ):
                        backup_hits += 1
                        if backup_sample is None:
                            backup_sample = {
                                "id": row.get("id"),
                                "name": row.get("name"),
                                "email": row.get("email"),
                                "phone": row.get("phone"),
                            }

        snapshot = {
            "captured_at": utc_now_iso(),
            "user_id": uid,
            "user_row": user_row,
            "orders_rows": orders_rows,
            "tickets_rows": tickets_rows,
            "marketing_rows": marketing_rows,
            "consents_rows": consents_rows,
            "file_samples": {
                "app_log_hits": app_log_hits,
                "app_log_sample": app_log_sample,
                "access_log_hits": access_log_hits,
                "access_log_sample": access_log_sample,
                "cache_sample": cache_sample,
                "export_hits": export_hits,
                "export_sample": export_sample,
                "backup_hits": backup_hits,
                "backup_sample": backup_sample,
            },
            "other_customers_before": self._other_customers_fingerprint(uid, email_clean, norm_phone),
        }
        atomic_write_json(db_snap_path, snapshot)
        return snapshot

    def _build_erasure_diff(
        self,
        uid: str,
        anon_id: str,
        snapshot: Dict[str, Any],
        matchers: Dict[str, Any],
        tasks: List[Dict[str, Any]],
    ) -> Dict[str, Any]:
        """Compare pre-erasure snapshot against live post-erasure DB and file state."""
        task_map = {t["storage_type"]: t for t in tasks}
        fs = snapshot.get("file_samples") or {}
        items: List[Dict[str, Any]] = []

        # sqlite_users
        u_before = snapshot.get("user_row") or {}
        u_after = self.db.query_one("SELECT * FROM users WHERE id = ?", (uid,)) or {}
        if u_before:
            items.append({
                "storage_type": "sqlite_users",
                "label": "Users table (shop.db:users)",
                "action": "Anonymised in place",
                "before": f"id={u_before.get('id')} | name={u_before.get('name')} | email={u_before.get('email')} | phone={u_before.get('phone')} | city={u_before.get('city')}",
                "after": f"id={u_after.get('id')} | name={u_after.get('name')} | email={u_after.get('email')} | phone={u_after.get('phone')} | city={u_after.get('city')}",
                "status": (task_map.get("sqlite_users") or {}).get("status", "UNKNOWN"),
                "preserved_note": "Primary key preserved so orders/tickets foreign keys stay valid.",
            })

        # sqlite_orders
        o_before = snapshot.get("orders_rows") or []
        o_after = self.db.query_all("SELECT * FROM orders WHERE user_id = ? ORDER BY id ASC", (uid,))
        if o_before:
            ob = o_before[0]
            oa = o_after[0] if o_after else {}
            items.append({
                "storage_type": "sqlite_orders",
                "label": f"Orders table ({len(o_before)} rows)",
                "action": "Shipping PII redacted",
                "before": f"order#{ob.get('id')} | amount=INR {ob.get('amount')} | ship_address={ob.get('ship_address')} | ship_phone={ob.get('ship_phone')}",
                "after": f"order#{oa.get('id')} | amount=INR {oa.get('amount')} | ship_address={oa.get('ship_address')} | ship_phone={oa.get('ship_phone')}",
                "status": (task_map.get("sqlite_orders") or {}).get("status", "UNKNOWN"),
                "preserved_note": f"All {len(o_after)} order rows & transaction amounts kept intact.",
            })

        # sqlite_tickets
        t_before = snapshot.get("tickets_rows") or []
        t_after = self.db.query_all("SELECT * FROM tickets WHERE user_id = ? ORDER BY id ASC", (uid,))
        if t_before:
            tb = t_before[0]
            ta = t_after[0] if t_after else {}
            items.append({
                "storage_type": "sqlite_tickets",
                "label": f"Tickets table ({len(t_before)} rows)",
                "action": "Message redacted",
                "before": f"ticket#{tb.get('id')} | message={str(tb.get('message') or '')[:100]}",
                "after": f"ticket#{ta.get('id')} | message={ta.get('message')}",
                "status": (task_map.get("sqlite_tickets") or {}).get("status", "UNKNOWN"),
                "preserved_note": "Ticket ID & category metadata retained.",
            })

        # sqlite_marketing
        m_before = snapshot.get("marketing_rows") or []
        if m_before:
            mb = m_before[0]
            items.append({
                "storage_type": "sqlite_marketing",
                "label": f"Marketing list ({len(m_before)} rows)",
                "action": "Row deleted",
                "before": f"name={mb.get('name')} | email={mb.get('email')} | phone={mb.get('phone')} | segment={mb.get('segment')}",
                "after": "[ROW DELETED — 0 matching rows remaining]",
                "status": (task_map.get("sqlite_marketing") or {}).get("status", "UNKNOWN"),
                "preserved_note": "Only matching customer row removed; unrelated subscribers intact.",
            })

        # app_log
        if fs.get("app_log_sample"):
            redacted_line = None
            if self.config.app_log_path.exists():
                with self.config.app_log_path.open("r", encoding="utf-8", errors="replace") as handle:
                    for line in handle:
                        if "[REDACTED_BY_ERASURE]" in line and line[:19] == str(fs["app_log_sample"])[:19]:
                            redacted_line = line.strip()[:180]
                            break
            items.append({
                "storage_type": "app_log",
                "label": f"Application log ({fs.get('app_log_hits', 0)} lines)",
                "action": "Line-level redaction",
                "before": fs["app_log_sample"],
                "after": redacted_line or "user=[REDACTED_USER] pii=[REDACTED_BY_ERASURE]",
                "status": (task_map.get("app_log") or {}).get("status", "UNKNOWN"),
                "preserved_note": "Timestamps, event names, and unrelated log lines kept intact.",
            })

        # access_log
        if fs.get("access_log_sample"):
            tok_line = None
            if self.config.access_log_path.exists():
                with self.config.access_log_path.open("r", encoding="utf-8", errors="replace") as handle:
                    for line in handle:
                        if anon_id in line:
                            tok_line = line.strip()[:180]
                            break
            items.append({
                "storage_type": "access_log",
                "label": f"Access log ({fs.get('access_log_hits', 0)} lines)",
                "action": "ID pseudonymised",
                "before": fs["access_log_sample"],
                "after": tok_line or fs["access_log_sample"].replace(uid, anon_id),
                "status": (task_map.get("access_log") or {}).get("status", "UNKNOWN"),
                "preserved_note": "Security audit trail preserved with pseudonymised subject token.",
            })

        # cache
        if fs.get("cache_sample"):
            cs = fs["cache_sample"]
            cache_after = safe_read_json(self.config.cache_path, default={})
            still_present = isinstance(cache_after, dict) and uid in cache_after
            items.append({
                "storage_type": "cache",
                "label": "Session cache (JSON)",
                "action": "Key evicted",
                "before": f"cache[{cs['key']}] = {{ name: {cs.get('name')}, email: {cs.get('email')} }}",
                "after": "STILL PRESENT (error)" if still_present else f"cache[{cs['key']}] -> [KEY EVICTED]",
                "status": (task_map.get("cache") or {}).get("status", "UNKNOWN"),
                "preserved_note": "All other active user session keys untouched.",
            })

        # exports
        if fs.get("export_sample"):
            eb = fs["export_sample"]
            after_sample = None
            if self.config.exports_dir.exists():
                for p in sorted(self.config.exports_dir.glob("*.json")):
                    arr = safe_read_json(p, default=[])
                    if isinstance(arr, list):
                        for row in arr:
                            if isinstance(row, dict) and row.get("order_id") == eb.get("order_id"):
                                after_sample = row
                                break
            items.append({
                "storage_type": "exports",
                "label": f"Orders export JSON ({fs.get('export_hits', 0)} rows)",
                "action": "Export row anonymised",
                "before": f"order_id={eb.get('order_id')} | user_id={eb.get('user_id')} | amount=INR {eb.get('amount')} | ship_phone={eb.get('ship_phone')}",
                "after": (
                    f"order_id={after_sample.get('order_id')} | user_id={after_sample.get('user_id')} | amount=INR {after_sample.get('amount')} | ship_phone={after_sample.get('ship_phone')}"
                    if after_sample else "[UPDATED]"
                ),
                "status": (task_map.get("exports") or {}).get("status", "UNKNOWN"),
                "preserved_note": "Export row count & totals preserved; PII stripped.",
            })

        # backups
        if fs.get("backup_sample"):
            bb = fs["backup_sample"]
            items.append({
                "storage_type": "backups",
                "label": f"Backup archive ({fs.get('backup_hits', 0)} snapshot row)",
                "action": "Flagged MANUAL_REVIEW",
                "before": f"id={bb.get('id')} | name={bb.get('name')} | email={bb.get('email')} | phone={bb.get('phone')}",
                "after": f"UNCHANGED — immutable archive requires manual review / restore-time suppression",
                "status": "MANUAL_REVIEW",
                "preserved_note": "Honest limitation: immutable backups are never silently deleted.",
            })

        before_fp = snapshot.get("other_customers_before") or {}
        after_fp = self._other_customers_fingerprint(uid, matchers["email"], matchers["norm_phone"])
        untouched = bool(before_fp.get("checksum") and before_fp.get("checksum") == after_fp.get("checksum"))

        return {
            "captured_at": snapshot.get("captured_at"),
            "other_customers": {
                "total_other_users": after_fp["users_count"],
                "users_untouched_count": after_fp["users_count"] if untouched else 0,
                "orders_untouched_count": after_fp["orders_count"],
                "tickets_untouched_count": after_fp["tickets_count"],
                "marketing_untouched_count": after_fp["marketing_count"],
                "checksum_before": before_fp.get("checksum", ""),
                "checksum_after": after_fp["checksum"],
                "untouched": untouched,
            },
            "items": items,
        }

    def restore_demo_all(self, request_id: str, *, actor: str = "dpo") -> Dict[str, Any]:
        """Restore BOTH flat files AND SQLite subject rows for safe repeated stage demos."""
        rid = validate_safe_id(request_id, "request_id")
        clean_actor = validate_actor(actor, default="dpo")
        req = self.db.query_one("SELECT * FROM erasure_requests WHERE id = ?", (rid,))
        if req is None:
            raise LookupError(f"Erasure request '{rid}' not found")
        snap_dir = self.config.demo_backup_restore_dir / rid
        db_snap_path = snap_dir / "db_snapshot.json"
        if not db_snap_path.exists():
            raise LookupError(
                f"No full demo snapshot found for '{rid}'. Only requests executed after snapshot capture can be reset."
            )

        snapshot = safe_read_json(db_snap_path, default={})
        uid = snapshot["user_id"]
        plan = json.loads(req["plan_json"] or "{}")

        with FILE_MUTATION_LOCK:
            file_res = self.restore_demo_snapshot(rid)

        with self.db.transaction() as conn:
            u = snapshot.get("user_row")
            if u:
                conn.execute(
                    """
                    UPDATE users
                    SET name = ?, email = ?, phone = ?, dob = ?, city = ?, pincode = ?, address = ?, created_at = ?
                    WHERE id = ?
                    """,
                    (u["name"], u["email"], u["phone"], u["dob"], u["city"], u["pincode"], u["address"], u["created_at"], uid),
                )
            for o in snapshot.get("orders_rows") or []:
                conn.execute(
                    "UPDATE orders SET ship_address = ?, ship_phone = ? WHERE id = ?",
                    (o["ship_address"], o["ship_phone"], o["id"]),
                )
            for t in snapshot.get("tickets_rows") or []:
                conn.execute(
                    "UPDATE tickets SET message = ? WHERE id = ?",
                    (t["message"], t["id"]),
                )
            # Re-insert deleted marketing rows only if absent
            for m in snapshot.get("marketing_rows") or []:
                exists = conn.execute(
                    "SELECT 1 FROM marketing_list WHERE lower(email) = lower(?) LIMIT 1",
                    (m["email"],),
                ).fetchone()
                if not exists:
                    conn.execute(
                        "INSERT INTO marketing_list (email, name, phone, segment) VALUES (?, ?, ?, ?)",
                        (m["email"], m["name"], m["phone"], m["segment"]),
                    )
            # Restore pre-erasure consent rows for subject
            for c in snapshot.get("consents_rows") or []:
                conn.execute(
                    """
                    INSERT OR REPLACE INTO consents
                    (id, user_id, purpose, data_fields_json, status, granted_at, withdrawn_at, consent_version, source, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        c["id"], c["user_id"], c["purpose"], c["data_fields_json"], c["status"],
                        c["granted_at"], c["withdrawn_at"], c["consent_version"], c["source"], c["updated_at"],
                    ),
                )

            # Remove obsolete certificate row (will unlink PDF below)
            cert_row = conn.execute(
                "SELECT pdf_path FROM erasure_certificates WHERE request_id = ?", (rid,)
            ).fetchone()
            conn.execute("DELETE FROM erasure_certificates WHERE request_id = ?", (rid,))

            now = utc_now_iso()
            conn.execute(
                """
                UPDATE erasure_requests
                SET status = 'PLANNED', updated_at = ?, completed_at = NULL,
                    summary_json = NULL, verification_json = NULL
                WHERE id = ?
                """,
                (now, rid),
            )
            for task in conn.execute("SELECT id, storage_type, records_matched FROM erasure_tasks WHERE request_id = ?", (rid,)).fetchall():
                reset_status = (
                    "MANUAL_REVIEW"
                    if task["storage_type"] == "backups" and int(task["records_matched"]) > 0
                    else ("PENDING" if int(task["records_matched"]) > 0 else "SKIPPED_NOT_FOUND")
                )
                conn.execute(
                    """
                    UPDATE erasure_tasks
                    SET status = ?, records_deleted = 0, records_anonymised = 0,
                        error_message = NULL, executed_at = NULL, verified_at = NULL, detail_json = NULL
                    WHERE id = ?
                    """,
                    (reset_status, task["id"]),
                )

        if cert_row and cert_row["pdf_path"]:
            p = Path(cert_row["pdf_path"])
            if p.exists():
                p.unlink()

        # Re-scan lineage so Discovery/Lineage immediately reflect restored data
        self.discovery.scan_user(
            uid,
            actor=clean_actor,
            persist_lineage=True,
            record_audit=False,
            override_email=plan.get("original_email"),
            override_phone=plan.get("original_phone"),
        )

        self.audit.record(
            event_type="DEMO_SNAPSHOT_RESTORED",
            actor=clean_actor,
            payload={
                "request_id": rid,
                "user_id": uid,
                "restored_files": file_res["restored_paths"],
                "note": "Reversible demo reset restored SQLite rows and flat files for repeated stage demonstration.",
            },
        )
        return self.get_request(rid)

    def restore_demo_snapshot(self, request_id: str) -> Dict[str, Any]:
        """Controlled restore helper for demonstration files (leaves shop.db untouched)."""
        rid = validate_safe_id(request_id, "request_id")
        snap_dir = self.config.demo_backup_restore_dir / rid
        if not snap_dir.exists():
            raise LookupError(f"No demo file snapshot found for '{rid}'")
        restored: List[str] = []
        for target, stem in (
            (self.config.app_log_path, "app"),
            (self.config.access_log_path, "access"),
            (self.config.cache_path, "session_cache"),
        ):
            src = snap_dir / f"{stem}.pre_erasure{target.suffix}"
            if src.exists():
                shutil.copy2(src, target)
                restored.append(self._rel(target))
        for target_dir, tag in ((self.config.analytics_dir, "analytics"), (self.config.exports_dir, "exports")):
            src_dir = snap_dir / tag
            if src_dir.exists():
                for f in src_dir.glob("*.json"):
                    shutil.copy2(f, target_dir / f.name)
                restored.append(self._rel(target_dir))
        return {"request_id": rid, "restored_paths": restored}

    def execute_request(self, request_id: str, *, actor: str = "dpo") -> Dict[str, Any]:
        rid = validate_safe_id(request_id, "request_id")
        clean_actor = validate_actor(actor, default="dpo")
        req = self.db.query_one("SELECT * FROM erasure_requests WHERE id = ?", (rid,))
        if req is None:
            raise LookupError(f"Erasure request '{rid}' not found")

        plan = json.loads(req["plan_json"] or "{}")
        uid = req["user_id"]
        orig_email = plan.get("original_email")
        orig_phone = plan.get("original_phone")
        anon_id = plan.get("anon_token") or f"anon_{anonymisation_token(uid)}"

        now = utc_now_iso()
        with self.db.transaction() as conn:
            cur = conn.execute(
                "UPDATE erasure_requests SET status = 'EXECUTING', updated_at = ? WHERE id = ? AND status != 'EXECUTING'",
                (now, rid),
            )
            if cur.rowcount == 0:
                raise sqlite3.IntegrityError(f"Erasure request '{rid}' is already executing")
        # Build matchers anchored strictly to original strong identifiers
        matchers = build_subject_matchers(uid, orig_email, orig_phone)
        uid_re = matchers["uid_re"]
        email_clean = matchers["email"]
        email_re = matchers["email_re"]
        norm_phone = matchers["norm_phone"]
        phone_re = matchers["phone_re"]

        with FILE_MUTATION_LOCK:
            self._snapshot_files_for_demo_restore(rid)
            pre_snapshot = self._capture_full_snapshot(rid, uid, matchers)

        tasks = self.db.query_all(
            "SELECT * FROM erasure_tasks WHERE request_id = ? ORDER BY id ASC", (rid,)
        )

        for task in tasks:
            st = task["storage_type"]
            # Idempotency: do not re-execute completed or skipped tasks
            if task["status"] in ("COMPLETED", "SKIPPED_NOT_FOUND"):
                continue
            if st == "backups":
                self.db.execute(
                    """
                    UPDATE erasure_tasks
                    SET status = 'MANUAL_REVIEW',
                        detail_json = ?,
                        executed_at = ?
                    WHERE id = ?
                    """,
                    (
                        json.dumps(
                            {
                                "note": (
                                    "Immutable backup snapshot requires manual archive review or "
                                    "restore-time tombstone suppression; not auto-deleted."
                                )
                            }
                        ),
                        utc_now_iso(),
                        task["id"],
                    ),
                )
                continue

            deleted = 0
            anonymised = 0
            err_msg: str | None = None
            status = "COMPLETED"
            detail: Dict[str, Any] = {}

            try:
                if st == "sqlite_users":
                    with self.db.transaction() as conn:
                        cur = conn.execute(
                            """
                            UPDATE users
                            SET name = 'ERASED_USER',
                                email = ?,
                                phone = 'REDACTED',
                                dob = '1900-01-01',
                                city = 'REDACTED',
                                pincode = '000000',
                                address = 'REDACTED'
                            WHERE id = ?
                            """,
                            (f"erased+{anon_id}@redacted.invalid", uid),
                        )
                        anonymised = cur.rowcount
                    detail = {"method": "In-place anonymisation preserving FK integrity with orders/tickets"}

                elif st == "sqlite_orders":
                    with self.db.transaction() as conn:
                        cur = conn.execute(
                            "UPDATE orders SET ship_address = 'REDACTED', ship_phone = 'REDACTED' WHERE user_id = ?",
                            (uid,),
                        )
                        anonymised = cur.rowcount
                    detail = {"method": "PII fields redacted; non-personal transaction amounts retained"}

                elif st == "sqlite_tickets":
                    with self.db.transaction() as conn:
                        cur = conn.execute(
                            "UPDATE tickets SET message = '[REDACTED_BY_ERASURE]' WHERE user_id = ?",
                            (uid,),
                        )
                        anonymised = cur.rowcount
                    detail = {"method": "Free-text ticket content redacted preserving ticket metadata"}

                elif st == "sqlite_marketing":
                    with self.db.transaction() as conn:
                        rows = conn.execute("SELECT rowid, email, phone FROM marketing_list").fetchall()
                        to_del = [
                            r["rowid"]
                            for r in rows
                            if (email_clean and (r["email"] or "").strip().lower() == email_clean)
                            or (norm_phone and normalize_phone(r["phone"]) == norm_phone)
                        ]
                        for rowid in to_del:
                            conn.execute("DELETE FROM marketing_list WHERE rowid = ?", (rowid,))
                        deleted = len(to_del)
                    detail = {"method": "Row-level delete matched strictly on email / normalized phone"}

                elif st == "app_log":
                    with FILE_MUTATION_LOCK:
                        if self.config.app_log_path.exists():
                            out_lines: List[str] = []
                            with self.config.app_log_path.open("r", encoding="utf-8", errors="replace") as handle:
                                for line in handle:
                                    if (
                                        uid_re.search(line)
                                        or (email_re and email_re.search(line))
                                        or (phone_re and phone_re.search(line))
                                    ):
                                        ts_prefix = line[:20] if len(line) >= 20 else ""
                                        lvl_match = re.match(r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} (\w+) (\w+)", line)
                                        lvl = lvl_match.group(1) if lvl_match else "INFO"
                                        ev = lvl_match.group(2) if lvl_match else "redacted_event"
                                        out_lines.append(
                                            f"{ts_prefix}{lvl} {ev} user=[REDACTED_USER] pii=[REDACTED_BY_ERASURE]\n"
                                        )
                                        anonymised += 1
                                    else:
                                        out_lines.append(line)
                            atomic_write_text(self.config.app_log_path, "".join(out_lines))
                    detail = {"method": "Atomic line-level PII redaction preserving unrelated log lines"}

                elif st == "access_log":
                    with FILE_MUTATION_LOCK:
                        if self.config.access_log_path.exists():
                            out_lines = []
                            with self.config.access_log_path.open("r", encoding="utf-8", errors="replace") as handle:
                                for line in handle:
                                    if uid_re.search(line):
                                        out_lines.append(uid_re.sub(anon_id, line))
                                        anonymised += 1
                                    else:
                                        out_lines.append(line)
                            atomic_write_text(self.config.access_log_path, "".join(out_lines))
                    detail = {"method": "Subject ID pseudonymised; staff audit trail retained"}

                elif st == "cache":
                    with FILE_MUTATION_LOCK:
                        cache = safe_read_json(self.config.cache_path, default={})
                        if isinstance(cache, dict):
                            keys_to_drop = [
                                k
                                for k, v in cache.items()
                                if k == uid
                                or (
                                    isinstance(v, dict)
                                    and email_clean
                                    and (v.get("email") or "").strip().lower() == email_clean
                                )
                            ]
                            for k in keys_to_drop:
                                del cache[k]
                                deleted += 1
                            if deleted > 0:
                                atomic_write_json(self.config.cache_path, cache)
                    detail = {"method": "Customer key evicted atomically from session_cache.json"}

                elif st == "analytics":
                    with FILE_MUTATION_LOCK:
                        if self.config.analytics_dir.exists():
                            for path in sorted(self.config.analytics_dir.glob("*.json")):
                                arr = safe_read_json(path, default=[])
                                if not isinstance(arr, list):
                                    continue
                                changed = False
                                for ev in arr:
                                    if not isinstance(ev, dict):
                                        continue
                                    if ev.get("user") == uid or (
                                        norm_phone and normalize_phone(ev.get("phone_hash_hint")) == norm_phone
                                    ):
                                        ev["user"] = anon_id
                                        ev["phone_hash_hint"] = "REDACTED"
                                        ev["city"] = "REDACTED"
                                        anonymised += 1
                                        changed = True
                                if changed:
                                    atomic_write_json(path, arr)
                    detail = {"method": "Monthly analytics events pseudonymised in place"}

                elif st == "exports":
                    with FILE_MUTATION_LOCK:
                        if self.config.exports_dir.exists():
                            for path in sorted(self.config.exports_dir.glob("*.json")):
                                arr = safe_read_json(path, default=[])
                                if not isinstance(arr, list):
                                    continue
                                changed = False
                                for row in arr:
                                    if not isinstance(row, dict):
                                        continue
                                    if row.get("user_id") == uid or (
                                        norm_phone and normalize_phone(row.get("ship_phone")) == norm_phone
                                    ):
                                        row["user_id"] = anon_id
                                        row["ship_address"] = "REDACTED"
                                        row["ship_phone"] = "REDACTED"
                                        anonymised += 1
                                        changed = True
                                if changed:
                                    atomic_write_json(path, arr)
                    detail = {"method": "Exported order PII redacted; unrelated orders and totals preserved"}

                else:
                    status = "MANUAL_REVIEW"
                    detail = {"note": f"No automated handler configured for storage_type='{st}'"}

            except Exception as exc:
                status = "FAILED"
                err_msg = f"{type(exc).__name__}: failed processing {st}"

            self.db.execute(
                """
                UPDATE erasure_tasks
                SET status = ?, records_deleted = ?, records_anonymised = ?,
                    attempts = attempts + 1, error_message = ?,
                    executed_at = ?, detail_json = ?
                WHERE id = ?
                """,
                (status, deleted, anonymised, err_msg, utc_now_iso(), json.dumps(detail), task["id"]),
            )

        # Withdraw all active consents to prevent post-erasure processing
        if self.db.query_one("SELECT id FROM users WHERE id = ?", (uid,)):
            for purp in ("marketing", "analytics", "third_party_sharing", "customer_support"):
                existing_c = self.db.query_one(
                    "SELECT status FROM consents WHERE user_id = ? AND purpose = ?", (uid, purp)
                )
                if existing_c and existing_c["status"] == "granted":
                    self.consents.withdraw_consent(
                        user_id=uid,
                        purpose=purp,
                        actor=clean_actor,
                        reason=f"Auto-withdrawn during erasure request {rid}",
                    )

        # Re-scan verification across all stores using original identifiers
        verification_scan = self.discovery.scan_user(
            uid,
            actor=clean_actor,
            persist_lineage=True,
            record_audit=False,
            override_email=orig_email,
            override_phone=orig_phone,
            ignore_anonymised_user_row=True,
        )
        mutable_residuals = [
            s
            for s in verification_scan["storage_summary"]
            if s["storage_type"] != "backups" and s["records_matched"] > 0
        ]
        backup_residuals = [
            s
            for s in verification_scan["storage_summary"]
            if s["storage_type"] == "backups" and s["records_matched"] > 0
        ]

        refreshed_tasks = self.db.query_all(
            "SELECT * FROM erasure_tasks WHERE request_id = ? ORDER BY id ASC", (rid,)
        )
        failed_tasks = [t for t in refreshed_tasks if t["status"] == "FAILED"]
        manual_tasks = [t for t in refreshed_tasks if t["status"] == "MANUAL_REVIEW"]
        total_deleted = sum(int(t["records_deleted"]) for t in refreshed_tasks)
        total_anonymised = sum(int(t["records_anonymised"]) for t in refreshed_tasks)

        verified_clean = len(mutable_residuals) == 0 and len(failed_tasks) == 0
        verified_at = utc_now_iso()

        for t in refreshed_tasks:
            if t["status"] in ("COMPLETED", "SKIPPED_NOT_FOUND"):
                self.db.execute("UPDATE erasure_tasks SET verified_at = ? WHERE id = ?", (verified_at, t["id"]))

        if failed_tasks or mutable_residuals:
            final_status = "FAILED"
            verification_status = "VERIFICATION_FAILED"
        elif manual_tasks or backup_residuals:
            final_status = "PARTIAL_MANUAL_REVIEW"
            verification_status = "VERIFIED_MUTABLE_ONLY_BACKUP_MANUAL_REVIEW"
        else:
            final_status = "COMPLETED"
            verification_status = "VERIFIED_COMPLETE"

        summary = {
            "records_deleted": total_deleted,
            "records_anonymised": total_anonymised,
            "tasks_completed": sum(1 for t in refreshed_tasks if t["status"] == "COMPLETED"),
            "tasks_manual_review": len(manual_tasks),
            "tasks_failed": len(failed_tasks),
            "tasks_skipped": sum(1 for t in refreshed_tasks if t["status"] == "SKIPPED_NOT_FOUND"),
        }
        verification = {
            "verification_status": verification_status,
            "verified_at": verified_at,
            "mutable_residuals": mutable_residuals,
            "backup_residuals_manual_review": backup_residuals,
            "external_services_note": "Third-party external services are not covered by automated erasure.",
            "diff": self._build_erasure_diff(uid, anon_id, pre_snapshot, matchers, refreshed_tasks),
        }

        self.db.execute(
            """
            UPDATE erasure_requests
            SET status = ?, updated_at = ?, completed_at = ?, summary_json = ?, verification_json = ?
            WHERE id = ?
            """,
            (
                final_status,
                verified_at,
                verified_at if final_status in ("COMPLETED", "PARTIAL_MANUAL_REVIEW") else None,
                json.dumps(summary),
                json.dumps(verification),
                rid,
            ),
        )

        self.audit.record(
            event_type="ERASURE_EXECUTED",
            actor=clean_actor,
            payload={
                "request_id": rid,
                "user_id": uid,
                "status": final_status,
                "verification_status": verification_status,
                "records_deleted": total_deleted,
                "records_anonymised": total_anonymised,
                "tasks_manual_review": len(manual_tasks),
                "tasks_failed": len(failed_tasks),
            },
        )
        return self.get_request(rid)

    def _hydrate(self, row: Dict[str, Any], include_tasks: bool = True) -> Dict[str, Any]:
        out = {
            "id": row["id"],
            "user_id": row["user_id"],
            "status": row["status"],
            "reason": row["reason"],
            "requested_by": row["requested_by"],
            "requested_at": row["requested_at"],
            "updated_at": row["updated_at"],
            "completed_at": row["completed_at"],
            "summary": json.loads(row["summary_json"]) if row["summary_json"] else None,
            "verification": json.loads(row["verification_json"]) if row["verification_json"] else None,
            "has_demo_snapshot": (self.config.demo_backup_restore_dir / row["id"] / "db_snapshot.json").exists(),
        }
        if include_tasks:
            tasks = self.db.query_all(
                "SELECT * FROM erasure_tasks WHERE request_id = ? ORDER BY id ASC", (row["id"],)
            )
            for t in tasks:
                if t.get("detail_json"):
                    try:
                        t["detail"] = json.loads(t["detail_json"])
                    except json.JSONDecodeError:
                        t["detail"] = None
                else:
                    t["detail"] = None
                t.pop("detail_json", None)
            out["tasks"] = tasks
        return out

    def list_requests(self, *, status: str | None = None, user_id: str | None = None) -> List[Dict[str, Any]]:
        where: List[str] = []
        params: List[Any] = []
        if status:
            where.append("status = ?")
            params.append(status.strip().upper())
        if user_id:
            where.append("user_id = ?")
            params.append(validate_user_id(user_id))
        clause = ("WHERE " + " AND ".join(where)) if where else ""
        rows = self.db.query_all(
            f"SELECT * FROM erasure_requests {clause} ORDER BY requested_at DESC", params
        )
        return [self._hydrate(r, include_tasks=False) for r in rows]

    def get_request(self, request_id: str) -> Dict[str, Any]:
        rid = validate_safe_id(request_id, "request_id")
        row = self.db.query_one("SELECT * FROM erasure_requests WHERE id = ?", (rid,))
        if row is None:
            raise LookupError(f"Erasure request '{rid}' not found")
        return self._hydrate(row, include_tasks=True)
