"""Deterministic, explainable breach detection rules operating on real access events."""
from __future__ import annotations

import datetime as dt
import json
import re
import uuid
from typing import Any, Dict, List

from backend.config import AppConfig
from backend.database.db import Database
from backend.services.audit_service import AuditService
from backend.services.incident_service import IncidentService
from backend.utils.validators import utc_now_iso


class BreachDetectionService:
    """Evaluates explainable rules against actual access_events rows."""

    def __init__(
        self,
        db: Database,
        audit: AuditService,
        incidents: IncidentService,
        config: AppConfig,
    ) -> None:
        self.db = db
        self.audit = audit
        self.incidents = incidents
        self.config = config

    def get_rules(self) -> List[Dict[str, Any]]:
        return [
            {
                "rule_id": "RULE-01",
                "name": "Unauthorised Bulk Export",
                "severity": "CRITICAL",
                "threshold": f"> {self.config.bulk_export_threshold} records",
                "description": "Triggers when an export returns more records than the configured bulk-export threshold.",
            },
            {
                "rule_id": "RULE-02",
                "name": "Unusual Export Volume",
                "severity": "HIGH",
                "threshold": f"> {self.config.unusual_export_volume_threshold} records",
                "description": "Triggers when a single export accesses an unusually high share of the table.",
            },
            {
                "rule_id": "RULE-03",
                "name": "Unauthorised Role Access",
                "severity": "CRITICAL",
                "threshold": f"allowed export roles: {', '.join(self.config.allowed_export_roles)}",
                "description": "Triggers when an actor calls a privileged export or read endpoint without an authorised role.",
            },
            {
                "rule_id": "RULE-04",
                "name": "Repeated Suspicious Access",
                "severity": "MEDIUM",
                "threshold": f">= {self.config.repeated_access_threshold} events / {self.config.repeated_access_window_minutes}m",
                "description": "Triggers when the same actor repeatedly accesses personal records in a short window.",
            },
            {
                "rule_id": "RULE-05",
                "name": "Access Without Required Purpose",
                "severity": "HIGH",
                "threshold": "purpose missing or consent blocked",
                "description": "Triggers when personal data access lacks a declared lawful purpose or violates consent.",
            },
        ]

    def evaluate_access_event(self, event: Dict[str, Any]) -> List[Dict[str, Any]]:
        """Evaluate all 5 rules against a real persisted access_event and create incidents."""
        triggered_rules: List[Dict[str, Any]] = []
        action = (event.get("action") or "").upper()
        table_name = event.get("table_name")
        role = (event.get("role") or "unknown").lower()
        actor = event.get("actor_id") or "unknown"
        records_count = int(event.get("records_accessed") or 0)
        purpose = (event.get("purpose") or "").strip()
        outcome = (event.get("outcome") or "").upper()
        is_export = "EXPORT" in action or "/api/admin/export" in (event.get("resource") or "")

        # RULE-01: Unauthorised bulk export
        if is_export and records_count > self.config.bulk_export_threshold:
            triggered_rules.append(
                {
                    "rule_id": "RULE-01",
                    "rule_name": "Unauthorised Bulk Export",
                    "severity": "CRITICAL",
                    "reason": (
                        f"Actor '{actor}' (role='{role}') exported {records_count} rows from "
                        f"'{table_name or event.get('resource')}', exceeding threshold {self.config.bulk_export_threshold}."
                    ),
                }
            )

        # RULE-02: Unusual export volume
        if is_export and records_count > self.config.unusual_export_volume_threshold:
            triggered_rules.append(
                {
                    "rule_id": "RULE-02",
                    "rule_name": "Unusual Export Volume",
                    "severity": "HIGH",
                    "reason": (
                        f"Export volume ({records_count} records) exceeded the unusual-volume threshold "
                        f"of {self.config.unusual_export_volume_threshold}."
                    ),
                }
            )

        # RULE-03: Unauthorised role access
        if is_export and role not in self.config.allowed_export_roles:
            triggered_rules.append(
                {
                    "rule_id": "RULE-03",
                    "rule_name": "Unauthorised Role Access",
                    "severity": "CRITICAL",
                    "reason": (
                        f"Actor '{actor}' attempted privileged export with unauthorised role '{role}'. "
                        f"Allowed: {', '.join(self.config.allowed_export_roles)}."
                    ),
                }
            )
        elif not is_export and role not in self.config.allowed_user_read_roles:
            triggered_rules.append(
                {
                    "rule_id": "RULE-03",
                    "rule_name": "Unauthorised Role Access",
                    "severity": "HIGH",
                    "reason": f"Actor '{actor}' accessed '{event.get('resource')}' with unauthorised role '{role}'.",
                }
            )

        # RULE-04: Repeated suspicious access within rolling window anchored to event time
        raw_ts = event.get("created_at") or ""
        try:
            event_dt = dt.datetime.fromisoformat(raw_ts.replace("Z", "+00:00"))
            if event_dt.tzinfo is None:
                event_dt = event_dt.replace(tzinfo=dt.timezone.utc)
        except ValueError:
            event_dt = dt.datetime.now(dt.timezone.utc)
        cutoff_iso = (
            (event_dt - dt.timedelta(minutes=self.config.repeated_access_window_minutes))
            .replace(microsecond=0)
            .isoformat()
            .replace("+00:00", "Z")
        )
        event_iso = event_dt.replace(microsecond=0).isoformat().replace("+00:00", "Z")
        recent_row = self.db.query_one(
            """
            SELECT COUNT(*) AS c FROM access_events
            WHERE actor_id = ? AND created_at >= ? AND created_at <= ? AND outcome != 'BLOCKED_CONSENT'
            """,
            (actor, cutoff_iso, event_iso),
        )
        recent_count = int(recent_row["c"]) if recent_row else 0
        if recent_count >= self.config.repeated_access_threshold:
            triggered_rules.append(
                {
                    "rule_id": "RULE-04",
                    "rule_name": "Repeated Suspicious Access",
                    "severity": "MEDIUM",
                    "reason": (
                        f"Actor '{actor}' performed {recent_count} access events within "
                        f"{self.config.repeated_access_window_minutes} minutes "
                        f"(threshold: {self.config.repeated_access_threshold})."
                    ),
                }
            )

        # RULE-05: Missing purpose or blocked consent violation
        if (is_export and not purpose) or outcome == "BLOCKED_CONSENT":
            triggered_rules.append(
                {
                    "rule_id": "RULE-05",
                    "rule_name": "Access Without Required Purpose",
                    "severity": "HIGH",
                    "reason": (
                        f"Blocked consent violation during '{action}' by '{actor}'."
                        if outcome == "BLOCKED_CONSENT"
                        else f"Bulk export '{event.get('resource')}' performed without a declared lawful purpose."
                    ),
                }
            )

        if not triggered_rules:
            return []

        # Create a single scoped incident citing the primary (highest-severity) rule plus all matched rules
        severity_rank = {"CRITICAL": 4, "HIGH": 3, "MEDIUM": 2, "LOW": 1}
        triggered_rules.sort(key=lambda r: severity_rank.get(r["severity"], 0), reverse=True)
        primary = triggered_rules[0]

        incident = self.incidents.create_scoped_incident(
            access_event=event,
            rule_id=primary["rule_id"],
            rule_name=primary["rule_name"],
            severity=primary["severity"],
            reason=primary["reason"],
            evidence={
                "access_event_id": event["id"],
                "matched_rules": triggered_rules,
                "resource": event.get("resource"),
                "table_name": table_name,
                "records_accessed": records_count,
                "purpose": purpose or None,
                "outcome": outcome,
            },
        )
        return [incident]

    def scan_access_log_exports(self) -> Dict[str, Any]:
        """Parse real historical export entries from logs/access.log into access_events (idempotent)."""
        if not self.config.access_log_path.exists():
            return {"imported": 0, "incidents_created": 0}

        imported = 0
        incidents_created = 0
        pat = re.compile(
            r"^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})\s+admin=(\S+)\s+GET\s+(/api/admin/export\?table=(users|orders|tickets))\s+rows=(\d+)$"
        )
        with self.config.access_log_path.open("r", encoding="utf-8", errors="replace") as handle:
            for line_no, raw in enumerate(handle, 1):
                m = pat.match(raw.strip())
                if not m:
                    continue
                ts_str, actor, resource, table_name, rows_str = m.groups()
                ev_id = f"ACC-LOG-L{line_no}"
                if self.db.query_one("SELECT id FROM access_events WHERE id = ?", (ev_id,)):
                    continue
                row_count = int(rows_str)
                # Resolve actual customer IDs from shop.db matching the table exported
                if table_name == "users":
                    cids = [r["id"] for r in self.db.query_all("SELECT id FROM users ORDER BY id")]
                    fields = ["id", "name", "email", "phone", "dob", "city", "pincode", "address"]
                elif table_name == "orders":
                    cids = sorted({r["user_id"] for r in self.db.query_all("SELECT user_id FROM orders")})
                    fields = ["order_id", "user_id", "item", "amount", "ship_address", "ship_phone"]
                else:
                    cids = sorted({r["user_id"] for r in self.db.query_all("SELECT user_id FROM tickets")})
                    fields = ["ticket_id", "user_id", "subject", "message"]

                # Convert local wall-clock timestamp written by time.strftime() to UTC ISO
                local_dt = dt.datetime.strptime(ts_str, "%Y-%m-%d %H:%M:%S").astimezone()
                utc_dt = local_dt.astimezone(dt.timezone.utc).replace(microsecond=0)
                iso_ts = utc_dt.isoformat().replace("+00:00", "Z")

                # Deduplicate against live access_events already captured for the same export
                existing_exports = self.db.query_all(
                    """
                    SELECT created_at FROM access_events
                    WHERE actor_id = ? AND resource = ? AND records_accessed = ? AND action = 'EXPORT_TABLE'
                    """,
                    (actor, resource, row_count),
                )
                is_dup = False
                for ex in existing_exports:
                    try:
                        ex_dt = dt.datetime.fromisoformat((ex["created_at"] or "").replace("Z", "+00:00"))
                        if ex_dt.tzinfo is None:
                            ex_dt = ex_dt.replace(tzinfo=dt.timezone.utc)
                        if abs((ex_dt - utc_dt).total_seconds()) <= 5:
                            is_dup = True
                            break
                    except ValueError:
                        continue
                if is_dup:
                    continue

                self.db.execute(
                    """
                    INSERT INTO access_events
                    (id, actor_id, role, action, resource, table_name, records_accessed,
                     customer_ids_json, exposed_fields_json, purpose, outcome, http_status, ip_address, created_at)
                    VALUES (?, ?, 'staff', 'EXPORT_TABLE', ?, ?, ?, ?, ?, '', 'ALLOWED_LEGACY_SEED', 200, 'access.log', ?)
                    """,
                    (ev_id, actor, resource, table_name, row_count, json.dumps(cids), json.dumps(fields), iso_ts),
                )
                ev = {
                    "id": ev_id,
                    "actor_id": actor,
                    "role": "staff",
                    "action": "EXPORT_TABLE",
                    "resource": resource,
                    "table_name": table_name,
                    "records_accessed": row_count,
                    "customer_ids": cids,
                    "exposed_fields": fields,
                    "purpose": "",
                    "outcome": "ALLOWED_LEGACY_SEED",
                    "created_at": iso_ts,
                }
                created = self.evaluate_access_event(ev)
                imported += 1
                incidents_created += len(created)

        return {"imported": imported, "incidents_created": incidents_created}

    def list_access_events(self, *, actor: str | None = None, limit: int = 100) -> List[Dict[str, Any]]:
        if actor:
            rows = self.db.query_all(
                "SELECT * FROM access_events WHERE actor_id = ? ORDER BY created_at DESC LIMIT ?",
                (actor.strip(), limit),
            )
        else:
            rows = self.db.query_all(
                "SELECT * FROM access_events ORDER BY created_at DESC LIMIT ?", (limit,)
            )
        for r in rows:
            cids = json.loads(r["customer_ids_json"] or "[]")
            r["affected_customers_count"] = len(cids)
            r["customer_ids_sample"] = cids[:10]
            r["exposed_fields"] = json.loads(r["exposed_fields_json"] or "[]")
            r.pop("customer_ids_json", None)
            r.pop("exposed_fields_json", None)
        return rows

    def summary(self) -> Dict[str, Any]:
        total_events = int((self.db.query_one("SELECT COUNT(*) AS c FROM access_events") or {"c": 0})["c"])
        total_incidents = int((self.db.query_one("SELECT COUNT(*) AS c FROM security_incidents") or {"c": 0})["c"])
        sev_rows = self.db.query_all(
            "SELECT severity, COUNT(*) AS c FROM security_incidents GROUP BY severity"
        )
        by_severity = {k: 0 for k in ("CRITICAL", "HIGH", "MEDIUM", "LOW")}
        for r in sev_rows:
            if r["severity"] in by_severity:
                by_severity[r["severity"]] = int(r["c"])
        affected = int(
            (self.db.query_one("SELECT COUNT(DISTINCT user_id) AS c FROM incident_affected_customers") or {"c": 0})["c"]
        )
        return {
            "total_access_events": total_events,
            "total_incidents": total_incidents,
            "by_severity": by_severity,
            "distinct_affected_customers": affected,
            "rules": self.get_rules(),
        }
