"""Cross-storage personal data discovery engine for ConsentGuard.

Searches actual seed SQLite tables, flat logs, and JSON files using strict
boundary-safe identifiers (user_id, email, normalised phone variants).
Never matches solely by name or address to avoid collisions observed in shop.db.
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Dict, List

from backend.config import AppConfig
from backend.database.db import Database
from backend.services.audit_service import AuditService
from backend.utils.file_ops import safe_read_json
from backend.utils.validators import (
    build_phone_variants,
    build_subject_matchers,
    normalize_phone,
    relative_storage_path,
    utc_now_iso,
    validate_user_id,
)

ERASURE_CAPABILITY_BY_TYPE = {
    "sqlite_users": "ANONYMISE_IN_PLACE",
    "sqlite_orders": "ANONYMISE_PII_RETAIN_TX",
    "sqlite_tickets": "ANONYMISE_MESSAGE",
    "sqlite_marketing": "DELETE_ROW",
    "app_log": "LINE_REDACTION",
    "access_log": "SUBJECT_TOKENISATION",
    "cache": "DELETE_KEY",
    "analytics": "PSEUDONYMISE_RECORD",
    "exports": "ANONYMISE_EXPORT_ROW",
    "backups": "MANUAL_REVIEW",
}

RETENTION_BY_TYPE = {
    "sqlite_users": "Account lifetime + 90 days",
    "sqlite_orders": "7 years (financial records; PII redacted on erasure)",
    "sqlite_tickets": "180 days",
    "sqlite_marketing": "Until consent withdrawal",
    "app_log": "90 days",
    "access_log": "365 days (security audit)",
    "cache": "30 days",
    "analytics": "365 days",
    "exports": "45 days",
    "backups": "180 days (immutable archive)",
}

PURPOSE_BY_TYPE = {
    "sqlite_users": "order_fulfilment",
    "sqlite_orders": "order_fulfilment",
    "sqlite_tickets": "customer_support",
    "sqlite_marketing": "marketing",
    "app_log": "operational_logging",
    "access_log": "security_audit",
    "cache": "session_management",
    "analytics": "analytics",
    "exports": "reporting_export",
    "backups": "disaster_recovery",
}


class DiscoveryService:
    """Reusable discovery engine across SQLite, flat logs, and JSON layers."""

    def __init__(self, db: Database, audit: AuditService, config: AppConfig) -> None:
        self.db = db
        self.audit = audit
        self.config = config

    def _canonical_stores(self) -> List[tuple[str, str]]:
        return [
            ("sqlite_users", "shop.db:users"),
            ("sqlite_orders", "shop.db:orders"),
            ("sqlite_tickets", "shop.db:tickets"),
            ("sqlite_marketing", "shop.db:marketing_list"),
            ("app_log", self._rel(self.config.app_log_path)),
            ("access_log", self._rel(self.config.access_log_path)),
            ("cache", self._rel(self.config.cache_path)),
            ("analytics", self._rel(self.config.analytics_dir)),
            ("exports", self._rel(self.config.exports_dir)),
            ("backups", self._rel(self.config.backups_dir)),
        ]

    def _build_matchers(
        self,
        user_id: str,
        email: str | None = None,
        phone: str | None = None,
    ) -> Dict[str, Any]:
        return build_subject_matchers(user_id, email, phone)

    def _rel(self, path: Path) -> str:
        return relative_storage_path(path, self.config.base_dir)

    def _collision_shield(self, uid: str, user_row: Dict[str, Any] | None, email: str | None, phone: str | None) -> Dict[str, Any]:
        """Compute live collision-safety stats showing why strict ID/email/phone matching matters."""
        dup_names_row = self.db.query_one(
            "SELECT COUNT(*) AS c FROM (SELECT lower(name) AS k FROM users WHERE name != 'ERASED_USER' GROUP BY k HAVING COUNT(*) > 1)"
        )
        dup_addrs_row = self.db.query_one(
            "SELECT COUNT(*) AS c FROM (SELECT lower(address) AS k FROM users WHERE address != 'REDACTED' GROUP BY k HAVING COUNT(*) > 1)"
        )
        same_name_count = 0
        same_addr_count = 0
        if user_row:
            uname = (user_row.get("name") or "").strip()
            uaddr = (user_row.get("address") or "").strip()
            if uname and uname != "ERASED_USER":
                r = self.db.query_one(
                    "SELECT COUNT(*) AS c FROM users WHERE id != ? AND lower(name) = lower(?)",
                    (uid, uname),
                )
                same_name_count = int(r["c"]) if r else 0
            if uaddr and uaddr != "REDACTED":
                r = self.db.query_one(
                    "SELECT COUNT(*) AS c FROM users WHERE id != ? AND lower(address) = lower(?)",
                    (uid, uaddr),
                )
                same_addr_count = int(r["c"]) if r else 0
        clean_phone = phone if phone and phone != "REDACTED" else ""
        variants = build_phone_variants(clean_phone) if len(normalize_phone(clean_phone)) >= 10 else []
        return {
            "match_policy": "strict_id_email_phone_only",
            "same_name_count": same_name_count,
            "same_address_count": same_addr_count,
            "global_duplicate_names": int(dup_names_row["c"]) if dup_names_row else 0,
            "global_duplicate_addresses": int(dup_addrs_row["c"]) if dup_addrs_row else 0,
            "phone_variants_checked": variants,
            "false_positives_avoided_note": (
                f"Matched strictly on user_id, exact email, and normalized 10-digit phone — "
                f"never on name ({same_name_count} other user(s) share this name) or address ({same_addr_count} share this address)."
            ),
        }

    def scan_user(
        self,
        user_id: str,
        *,
        actor: str = "system",
        persist_lineage: bool = True,
        record_audit: bool = True,
        override_email: str | None = None,
        override_phone: str | None = None,
        ignore_anonymised_user_row: bool = False,
    ) -> Dict[str, Any]:
        uid = validate_user_id(user_id)
        scanned_at = utc_now_iso()
        user_row = self.db.query_one("SELECT * FROM users WHERE id = ?", (uid,))

        email = override_email if override_email is not None else (user_row["email"] if user_row else None)
        phone = override_phone if override_phone is not None else (user_row["phone"] if user_row else None)
        matchers = self._build_matchers(uid, email, phone)

        findings: List[Dict[str, Any]] = []
        storage_summary: Dict[str, Dict[str, Any]] = {}

        def add_finding(
            storage_type: str,
            storage_location: str,
            record_ref: str,
            data_fields: List[str],
            match_method: str,
            purpose: str | None = None,
            verification_status: str = "discovered",
        ) -> None:
            for field_name in data_fields:
                findings.append(
                    {
                        "user_id": uid,
                        "data_field": field_name,
                        "storage_type": storage_type,
                        "storage_location": storage_location,
                        "record_ref": record_ref,
                        "processing_purpose": purpose or PURPOSE_BY_TYPE.get(storage_type, "unknown"),
                        "retention_period": RETENTION_BY_TYPE.get(storage_type, "Review required"),
                        "erasure_capability": ERASURE_CAPABILITY_BY_TYPE.get(storage_type, "MANUAL_REVIEW"),
                        "last_scanned_at": scanned_at,
                        "verification_status": verification_status,
                        "match_method": match_method,
                    }
                )
            bucket = storage_summary.setdefault(
                storage_type,
                {
                    "storage_type": storage_type,
                    "storage_location": storage_location,
                    "records_matched": 0,
                    "fields": [],
                    "purpose": purpose or PURPOSE_BY_TYPE.get(storage_type, "unknown"),
                    "erasure_capability": ERASURE_CAPABILITY_BY_TYPE.get(storage_type, "MANUAL_REVIEW"),
                    "record_refs": [],
                },
            )
            if record_ref not in bucket["record_refs"]:
                bucket["record_refs"].append(record_ref)
                bucket["records_matched"] += 1
            for f in data_fields:
                if f not in bucket["fields"]:
                    bucket["fields"].append(f)

        # ---- A. SQLite: users ----
        if user_row:
            pii_fields = []
            for f in ("name", "email", "phone", "dob", "city", "pincode", "address"):
                val = user_row.get(f)
                if val and str(val) not in ("REDACTED", "ERASED_USER") and not (
                    f == "email" and str(val).endswith("@redacted.invalid")
                ) and not (f == "dob" and str(val) == "1900-01-01") and not (
                    f == "pincode" and str(val) == "000000"
                ):
                    pii_fields.append(f)
            if pii_fields or not ignore_anonymised_user_row:
                if pii_fields:
                    add_finding("sqlite_users", "shop.db:users", f"users:{uid}", pii_fields, "primary_key")

        # ---- A2. SQLite: orders ----
        orders = self.db.query_all("SELECT id, ship_address, ship_phone FROM orders WHERE user_id = ?", (uid,))
        for o in orders:
            fields = []
            if o.get("ship_address") and o["ship_address"] != "REDACTED":
                fields.append("ship_address")
            if o.get("ship_phone") and o["ship_phone"] != "REDACTED":
                fields.append("ship_phone")
            if fields:
                add_finding("sqlite_orders", "shop.db:orders", f"orders:{o['id']}", fields, "foreign_key:user_id")

        # ---- A3. SQLite: tickets ----
        tickets = self.db.query_all("SELECT id, message FROM tickets WHERE user_id = ?", (uid,))
        for t in tickets:
            msg = t.get("message") or ""
            if msg and msg != "[REDACTED_BY_ERASURE]":
                fields = ["ticket_message"]
                if matchers["email_re"] and matchers["email_re"].search(msg):
                    fields.append("email_in_message")
                if matchers["phone_re"] and matchers["phone_re"].search(msg):
                    fields.append("phone_in_message")
                add_finding("sqlite_tickets", "shop.db:tickets", f"tickets:{t['id']}", fields, "foreign_key:user_id")

        # ---- A4. SQLite: marketing_list ----
        mkt_rows = self.db.query_all("SELECT rowid, email, phone, segment FROM marketing_list")
        for m in mkt_rows:
            m_email = (m.get("email") or "").strip().lower()
            m_phone = normalize_phone(m.get("phone"))
            matched_by = None
            if matchers["email"] and not matchers["email"].endswith("@redacted.invalid") and m_email == matchers["email"]:
                matched_by = "exact_email"
            elif matchers["norm_phone"] and m_phone == matchers["norm_phone"]:
                matched_by = "normalized_phone"
            if matched_by:
                add_finding(
                    "sqlite_marketing",
                    "shop.db:marketing_list",
                    f"marketing_list:rowid={m['rowid']}",
                    ["name", "email", "phone", "segment"],
                    matched_by,
                )

        # ---- B1. logs/app.log ----
        if self.config.app_log_path.exists():
            app_rel = self._rel(self.config.app_log_path)
            with self.config.app_log_path.open("r", encoding="utf-8", errors="replace") as handle:
                for line_no, line in enumerate(handle, 1):
                    if "[REDACTED_USER]" in line and not (
                        (matchers["email_re"] and matchers["email_re"].search(line))
                        or (matchers["phone_re"] and matchers["phone_re"].search(line))
                    ):
                        continue
                    methods = []
                    if matchers["uid_re"].search(line):
                        methods.append("user_id")
                    if matchers["email_re"] and matchers["email_re"].search(line):
                        methods.append("exact_email")
                    if matchers["phone_re"] and matchers["phone_re"].search(line):
                        methods.append("normalized_phone")
                    if methods:
                        fields = []
                        if "name=" in line:
                            fields.append("name")
                        if "phone=" in line or (matchers["phone_re"] and matchers["phone_re"].search(line)):
                            fields.append("phone")
                        if "email=" in line or (matchers["email_re"] and matchers["email_re"].search(line)):
                            fields.append("email")
                        if "address=" in line:
                            fields.append("address")
                        if "ip=" in line:
                            fields.append("ip_address")
                        if "msg=" in line:
                            fields.append("ticket_message")
                        if not fields:
                            fields.append("user_id")
                        add_finding("app_log", app_rel, f"app.log:L{line_no}", fields, "+".join(methods))

        # ---- B2. logs/access.log ----
        if self.config.access_log_path.exists():
            acc_rel = self._rel(self.config.access_log_path)
            with self.config.access_log_path.open("r", encoding="utf-8", errors="replace") as handle:
                for line_no, line in enumerate(handle, 1):
                    if matchers["uid_re"].search(line):
                        add_finding("access_log", acc_rel, f"access.log:L{line_no}", ["user_id", "access_path"], "user_id")

        # ---- B3. data/cache/session_cache.json ----
        cache = safe_read_json(self.config.cache_path, default={})
        if isinstance(cache, dict):
            cache_rel = self._rel(self.config.cache_path)
            for key, entry in cache.items():
                if not isinstance(entry, dict):
                    continue
                c_email = (entry.get("email") or "").strip().lower()
                method = None
                if key == uid:
                    method = "cache_key:user_id"
                elif matchers["email"] and not matchers["email"].endswith("@redacted.invalid") and c_email == matchers["email"]:
                    method = "exact_email"
                if method:
                    add_finding("cache", cache_rel, f"cache:{key}", ["name", "email", "cart"], method)

        # ---- B4. data/analytics/*.json ----
        if self.config.analytics_dir.exists():
            for path in sorted(self.config.analytics_dir.glob("*.json")):
                events = safe_read_json(path, default=[])
                if not isinstance(events, list):
                    continue
                rel = self._rel(path)
                for idx, ev in enumerate(events):
                    if not isinstance(ev, dict):
                        continue
                    methods = []
                    if ev.get("user") == uid:
                        methods.append("user_id")
                    hint = normalize_phone(ev.get("phone_hash_hint"))
                    if matchers["norm_phone"] and hint == matchers["norm_phone"]:
                        methods.append("normalized_phone")
                    if methods:
                        fields = [f for f in ("user", "phone_hash_hint", "device", "city") if ev.get(f) and ev.get(f) != "REDACTED"]
                        add_finding("analytics", rel, f"{path.name}[{idx}]", fields or ["user"], "+".join(methods))

        # ---- B5. data/exports/*.json ----
        if self.config.exports_dir.exists():
            for path in sorted(self.config.exports_dir.glob("*.json")):
                rows = safe_read_json(path, default=[])
                if not isinstance(rows, list):
                    continue
                rel = self._rel(path)
                for idx, row in enumerate(rows):
                    if not isinstance(row, dict):
                        continue
                    r_uid = row.get("user_id")
                    r_phone = normalize_phone(row.get("ship_phone"))
                    methods = []
                    if r_uid == uid:
                        methods.append("user_id")
                    if matchers["norm_phone"] and r_phone == matchers["norm_phone"]:
                        methods.append("normalized_phone")
                    if methods:
                        fields = [f for f in ("user_id", "ship_address", "ship_phone") if row.get(f) and row.get(f) != "REDACTED"]
                        if fields:
                            oid = row.get("order_id", idx)
                            add_finding("exports", rel, f"{path.name}:order_id={oid}", fields, "+".join(methods))

        # ---- B6. data/backups/*.json ----
        if self.config.backups_dir.exists():
            for path in sorted(self.config.backups_dir.glob("*.json")):
                rows = safe_read_json(path, default=[])
                if not isinstance(rows, list):
                    continue
                rel = self._rel(path)
                for idx, row in enumerate(rows):
                    if not isinstance(row, dict):
                        continue
                    methods = []
                    if row.get("id") == uid:
                        methods.append("user_id")
                    b_email = (row.get("email") or "").strip().lower()
                    if matchers["email"] and not matchers["email"].endswith("@redacted.invalid") and b_email == matchers["email"]:
                        methods.append("exact_email")
                    if matchers["norm_phone"] and normalize_phone(row.get("phone")) == matchers["norm_phone"]:
                        methods.append("normalized_phone")
                    if methods:
                        fields = [f for f in ("id", "name", "email", "phone", "dob", "city", "pincode", "address") if row.get(f)]
                        add_finding("backups", rel, f"{path.name}:{row.get('id', idx)}", fields, "+".join(methods))

        # Ensure every canonical storage type is represented (with 0 matches if absent)
        summary_list: List[Dict[str, Any]] = []
        all_types = self._canonical_stores()
        total_records = 0
        for stype, default_loc in all_types:
            if stype in storage_summary:
                entry = storage_summary[stype]
                total_records += entry["records_matched"]
                summary_list.append(
                    {
                        "storage_type": stype,
                        "storage_location": entry["storage_location"],
                        "records_matched": entry["records_matched"],
                        "fields": entry["fields"],
                        "purpose": entry["purpose"],
                        "erasure_capability": entry["erasure_capability"],
                        "sample_refs": entry["record_refs"][:10],
                    }
                )
            else:
                summary_list.append(
                    {
                        "storage_type": stype,
                        "storage_location": default_loc,
                        "records_matched": 0,
                        "fields": [],
                        "purpose": PURPOSE_BY_TYPE[stype],
                        "erasure_capability": ERASURE_CAPABILITY_BY_TYPE[stype],
                        "sample_refs": [],
                    }
                )

        if persist_lineage and user_row is not None:
            with self.db.transaction() as conn:
                conn.execute("DELETE FROM data_lineage WHERE user_id = ?", (uid,))
                for f in findings:
                    conn.execute(
                        """
                        INSERT OR REPLACE INTO data_lineage
                        (user_id, data_field, storage_type, storage_location, record_ref,
                         processing_purpose, retention_period, erasure_capability,
                         last_scanned_at, verification_status, match_method)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            f["user_id"],
                            f["data_field"],
                            f["storage_type"],
                            f["storage_location"],
                            f["record_ref"],
                            f["processing_purpose"],
                            f["retention_period"],
                            f["erasure_capability"],
                            f["last_scanned_at"],
                            f["verification_status"],
                            f["match_method"],
                        ),
                    )

        if record_audit:
            self.audit.record(
                event_type="DATA_DISCOVERED",
                actor=actor,
                payload={
                    "user_id": uid,
                    "storage_layers_matched": sum(1 for s in summary_list if s["records_matched"] > 0),
                    "total_record_hits": total_records,
                    "total_field_findings": len(findings),
                },
            )

        return {
            "user_id": uid,
            "user_exists": user_row is not None,
            "scanned_at": scanned_at,
            "storage_layers_matched": sum(1 for s in summary_list if s["records_matched"] > 0),
            "total_records_matched": total_records,
            "total_field_findings": len(findings),
            "storage_summary": summary_list,
            "findings": findings,
            "collision_shield": self._collision_shield(uid, user_row, email, phone),
        }

    def get_cached_discovery(self, user_id: str) -> Dict[str, Any]:
        uid = validate_user_id(user_id)
        rows = self.db.query_all(
            "SELECT * FROM data_lineage WHERE user_id = ? ORDER BY storage_type, record_ref, data_field",
            (uid,),
        )
        if not rows:
            return self.scan_user(uid, actor="system", persist_lineage=True, record_audit=False)
        by_type: Dict[str, Dict[str, Any]] = {}
        for r in rows:
            b = by_type.setdefault(
                r["storage_type"],
                {
                    "storage_type": r["storage_type"],
                    "storage_location": r["storage_location"],
                    "records": set(),
                    "fields": set(),
                    "purpose": r["processing_purpose"],
                    "erasure_capability": r["erasure_capability"],
                },
            )
            b["records"].add(r["record_ref"])
            b["fields"].add(r["data_field"])
        summary_list: List[Dict[str, Any]] = []
        for stype, default_loc in self._canonical_stores():
            if stype in by_type:
                v = by_type[stype]
                summary_list.append(
                    {
                        "storage_type": v["storage_type"],
                        "storage_location": v["storage_location"],
                        "records_matched": len(v["records"]),
                        "fields": sorted(v["fields"]),
                        "purpose": v["purpose"],
                        "erasure_capability": v["erasure_capability"],
                        "sample_refs": sorted(v["records"])[:10],
                    }
                )
            else:
                summary_list.append(
                    {
                        "storage_type": stype,
                        "storage_location": default_loc,
                        "records_matched": 0,
                        "fields": [],
                        "purpose": PURPOSE_BY_TYPE[stype],
                        "erasure_capability": ERASURE_CAPABILITY_BY_TYPE[stype],
                        "sample_refs": [],
                    }
                )
        user_row = self.db.query_one("SELECT * FROM users WHERE id = ?", (uid,))
        return {
            "user_id": uid,
            "last_scanned_at": rows[0]["last_scanned_at"],
            "storage_layers_matched": sum(1 for s in summary_list if s["records_matched"] > 0),
            "total_records_matched": sum(s["records_matched"] for s in summary_list),
            "total_field_findings": len(rows),
            "storage_summary": summary_list,
            "findings": rows,
            "collision_shield": self._collision_shield(
                uid,
                user_row,
                user_row["email"] if user_row else None,
                user_row["phone"] if user_row else None,
            ),
        }

    def global_summary(self) -> Dict[str, Any]:
        users_cnt = int((self.db.query_one("SELECT COUNT(*) AS c FROM users") or {"c": 0})["c"])
        orders_cnt = int((self.db.query_one("SELECT COUNT(*) AS c FROM orders") or {"c": 0})["c"])
        tickets_cnt = int((self.db.query_one("SELECT COUNT(*) AS c FROM tickets") or {"c": 0})["c"])
        mkt_cnt = int((self.db.query_one("SELECT COUNT(*) AS c FROM marketing_list") or {"c": 0})["c"])

        app_lines = 0
        if self.config.app_log_path.exists():
            with self.config.app_log_path.open("r", encoding="utf-8", errors="replace") as handle:
                app_lines = sum(1 for _ in handle)
        acc_lines = 0
        if self.config.access_log_path.exists():
            with self.config.access_log_path.open("r", encoding="utf-8", errors="replace") as handle:
                acc_lines = sum(1 for _ in handle)

        cache_obj = safe_read_json(self.config.cache_path, default={})
        cache_cnt = len(cache_obj) if isinstance(cache_obj, dict) else 0

        def _count_json_list_rows(files: List[Path]) -> int:
            total = 0
            for p in files:
                parsed = safe_read_json(p, default=[])
                if isinstance(parsed, list):
                    total += len(parsed)
            return total

        an_files = sorted(self.config.analytics_dir.glob("*.json")) if self.config.analytics_dir.exists() else []
        an_events = _count_json_list_rows(an_files)

        exp_files = sorted(self.config.exports_dir.glob("*.json")) if self.config.exports_dir.exists() else []
        exp_rows = _count_json_list_rows(exp_files)

        bak_files = sorted(self.config.backups_dir.glob("*.json")) if self.config.backups_dir.exists() else []
        bak_rows = _count_json_list_rows(bak_files)

        scanned_users = int(
            (self.db.query_one("SELECT COUNT(DISTINCT user_id) AS c FROM data_lineage") or {"c": 0})["c"]
        )
        return {
            "scanned_users": scanned_users,
            "stores": [
                {"storage_type": "sqlite_users", "location": "shop.db:users", "records": users_cnt},
                {"storage_type": "sqlite_orders", "location": "shop.db:orders", "records": orders_cnt},
                {"storage_type": "sqlite_tickets", "location": "shop.db:tickets", "records": tickets_cnt},
                {"storage_type": "sqlite_marketing", "location": "shop.db:marketing_list", "records": mkt_cnt},
                {"storage_type": "app_log", "location": self._rel(self.config.app_log_path), "records": app_lines},
                {"storage_type": "access_log", "location": self._rel(self.config.access_log_path), "records": acc_lines},
                {"storage_type": "cache", "location": self._rel(self.config.cache_path), "records": cache_cnt},
                {"storage_type": "analytics", "location": self._rel(self.config.analytics_dir), "records": an_events, "files": len(an_files)},
                {"storage_type": "exports", "location": self._rel(self.config.exports_dir), "records": exp_rows, "files": len(exp_files)},
                {"storage_type": "backups", "location": self._rel(self.config.backups_dir), "records": bak_rows, "files": len(bak_files)},
            ],
        }
