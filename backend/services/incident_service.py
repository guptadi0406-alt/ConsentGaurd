"""Breach impact scoping and security incident lifecycle service."""
from __future__ import annotations

import json
import uuid
from typing import Any, Dict, List

from backend.database.db import Database
from backend.services.audit_service import AuditService
from backend.utils.validators import (
    utc_now_iso,
    validate_actor,
    validate_incident_status,
    validate_safe_id,
    validate_severity,
)


class IncidentService:
    """Persists accurately scoped security incidents derived strictly from real access events."""

    def __init__(self, db: Database, audit: AuditService) -> None:
        self.db = db
        self.audit = audit

    def create_scoped_incident(
        self,
        *,
        access_event: Dict[str, Any],
        rule_id: str,
        rule_name: str,
        severity: str,
        reason: str,
        evidence: Dict[str, Any],
    ) -> Dict[str, Any]:
        inc_id = f"INC-{uuid.uuid4().hex[:8].upper()}"
        now = utc_now_iso()
        raw_cids = list(dict.fromkeys(access_event.get("customer_ids") or []))
        exposed_fields = list(dict.fromkeys(access_event.get("exposed_fields") or []))

        # Keep ONLY customer IDs that actually exist in users table (never invent customers)
        valid_cids: List[str] = []
        if raw_cids:
            existing_rows = self.db.query_all("SELECT id FROM users")
            existing_set = {r["id"] for r in existing_rows}
            valid_cids = [cid for cid in raw_cids if cid in existing_set]

        status = "SCOPED" if valid_cids else "DETECTED"

        with self.db.transaction() as conn:
            conn.execute(
                """
                INSERT INTO security_incidents
                (id, access_event_id, rule_id, rule_name, reason, severity, actor_id,
                 status, exposed_fields_json, affected_count, evidence_json, detected_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    inc_id,
                    access_event.get("id"),
                    rule_id,
                    rule_name,
                    reason,
                    severity,
                    access_event.get("actor_id", "unknown"),
                    status,
                    json.dumps(exposed_fields),
                    len(valid_cids),
                    json.dumps(evidence),
                    access_event.get("created_at") or now,
                    now,
                ),
            )
            detail_json = json.dumps(
                {
                    "resource": access_event.get("resource"),
                    "table_name": access_event.get("table_name"),
                    "exposed_fields": exposed_fields,
                }
            )
            for cid in valid_cids:
                conn.execute(
                    """
                    INSERT OR IGNORE INTO incident_affected_customers
                    (incident_id, user_id, exposure_details_json)
                    VALUES (?, ?, ?)
                    """,
                    (inc_id, cid, detail_json),
                )

        self.audit.record(
            event_type="BREACH_DETECTED",
            actor=access_event.get("actor_id", "system"),
            payload={
                "incident_id": inc_id,
                "access_event_id": access_event.get("id"),
                "rule_id": rule_id,
                "severity": severity,
                "affected_customers_count": len(valid_cids),
                "exposed_fields": exposed_fields,
            },
        )
        return self.get_incident(inc_id)

    def _hydrate(self, row: Dict[str, Any]) -> Dict[str, Any]:
        return {
            "id": row["id"],
            "access_event_id": row["access_event_id"],
            "rule_id": row["rule_id"],
            "rule_name": row["rule_name"],
            "reason": row["reason"],
            "severity": row["severity"],
            "actor_id": row["actor_id"],
            "status": row["status"],
            "exposed_fields": json.loads(row["exposed_fields_json"] or "[]"),
            "affected_count": int(row["affected_count"]),
            "evidence": json.loads(row["evidence_json"] or "{}"),
            "detected_at": row["detected_at"],
            "updated_at": row["updated_at"],
            "resolved_at": row["resolved_at"],
        }

    def list_incidents(
        self,
        *,
        status: str | None = None,
        severity: str | None = None,
        page: int = 1,
        limit: int = 50,
    ) -> Dict[str, Any]:
        where: List[str] = []
        params: List[Any] = []
        if status:
            where.append("status = ?")
            params.append(validate_incident_status(status))
        if severity:
            where.append("severity = ?")
            params.append(validate_severity(severity))
        clause = ("WHERE " + " AND ".join(where)) if where else ""
        total = int((self.db.query_one(f"SELECT COUNT(*) AS c FROM security_incidents {clause}", params) or {"c": 0})["c"])
        offset = (page - 1) * limit
        rows = self.db.query_all(
            f"SELECT * FROM security_incidents {clause} ORDER BY detected_at DESC, id DESC LIMIT ? OFFSET ?",
            [*params, limit, offset],
        )
        return {
            "items": [self._hydrate(r) for r in rows],
            "pagination": {"page": page, "limit": limit, "total": total},
        }

    def get_incident(self, incident_id: str) -> Dict[str, Any]:
        iid = validate_safe_id(incident_id, "incident_id")
        row = self.db.query_one("SELECT * FROM security_incidents WHERE id = ?", (iid,))
        if row is None:
            raise LookupError(f"Incident '{iid}' not found")
        return self._hydrate(row)

    def update_status(self, incident_id: str, new_status: str, *, actor: str = "dpo") -> Dict[str, Any]:
        iid = validate_safe_id(incident_id, "incident_id")
        target = validate_incident_status(new_status)
        curr = self.get_incident(iid)
        now = utc_now_iso()
        resolved_at = now if target == "RESOLVED" else None

        self.db.execute(
            "UPDATE security_incidents SET status = ?, updated_at = ?, resolved_at = ? WHERE id = ?",
            (target, now, resolved_at, iid),
        )
        self.audit.record(
            event_type="INCIDENT_RESOLVED" if target == "RESOLVED" else "INCIDENT_STATUS_UPDATED",
            actor=validate_actor(actor, default="dpo"),
            payload={"incident_id": iid, "previous_status": curr["status"], "new_status": target},
        )
        return self.get_incident(iid)

    def get_affected_customers(self, incident_id: str, *, page: int = 1, limit: int = 50) -> Dict[str, Any]:
        iid = validate_safe_id(incident_id, "incident_id")
        self.get_incident(iid)  # ensures 404 when missing
        total = int(
            (self.db.query_one("SELECT COUNT(*) AS c FROM incident_affected_customers WHERE incident_id = ?", (iid,)) or {"c": 0})["c"]
        )
        offset = (page - 1) * limit
        rows = self.db.query_all(
            """
            SELECT ic.user_id, u.name, u.city, ic.exposure_details_json
            FROM incident_affected_customers ic
            JOIN users u ON u.id = ic.user_id
            WHERE ic.incident_id = ?
            ORDER BY ic.user_id ASC
            LIMIT ? OFFSET ?
            """,
            (iid, limit, offset),
        )
        items = [
            {
                "user_id": r["user_id"],
                "name": r["name"],
                "city": r["city"],
                "exposure_details": json.loads(r["exposure_details_json"] or "{}"),
            }
            for r in rows
        ]
        return {
            "incident_id": iid,
            "items": items,
            "pagination": {"page": page, "limit": limit, "total": total},
        }
