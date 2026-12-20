"""Access event monitoring middleware wired to seed data read/export/send routes."""
from __future__ import annotations

import json
import uuid
from typing import Any, Dict, List

from backend.database.db import Database
from backend.services.audit_service import AuditService
from backend.services.breach_detection import BreachDetectionService
from backend.utils.validators import utc_now_iso, validate_actor


class AccessMonitor:
    """Persists structured access_events and evaluates breach-detection rules synchronously."""

    def __init__(self, db: Database, audit: AuditService, breach: BreachDetectionService) -> None:
        self.db = db
        self.audit = audit
        self.breach = breach

    def record_access(
        self,
        *,
        actor_id: str,
        role: str,
        action: str,
        resource: str,
        table_name: str | None = None,
        records_accessed: int = 0,
        customer_ids: List[str] | None = None,
        exposed_fields: List[str] | None = None,
        purpose: str = "",
        outcome: str = "ALLOWED",
        http_status: int = 200,
        ip_address: str = "",
        evaluate_breach: bool = True,
    ) -> Dict[str, Any]:
        ev_id = f"ACC-{uuid.uuid4().hex[:10].upper()}"
        clean_actor = validate_actor(actor_id, default="unknown")
        cids = list(dict.fromkeys(customer_ids or []))
        fields = list(dict.fromkeys(exposed_fields or []))
        now = utc_now_iso()

        self.db.execute(
            """
            INSERT INTO access_events
            (id, actor_id, role, action, resource, table_name, records_accessed,
             customer_ids_json, exposed_fields_json, purpose, outcome, http_status, ip_address, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                ev_id,
                clean_actor,
                (role or "staff").strip().lower()[:32],
                action.strip().upper()[:48],
                resource[:200],
                table_name,
                int(records_accessed),
                json.dumps(cids),
                json.dumps(fields),
                (purpose or "").strip()[:80],
                outcome.strip().upper()[:32],
                int(http_status),
                ip_address[:64],
                now,
            ),
        )

        event = {
            "id": ev_id,
            "actor_id": clean_actor,
            "role": (role or "staff").strip().lower()[:32],
            "action": action.strip().upper()[:48],
            "resource": resource[:200],
            "table_name": table_name,
            "records_accessed": int(records_accessed),
            "customer_ids": cids,
            "exposed_fields": fields,
            "purpose": (purpose or "").strip()[:80],
            "outcome": outcome.strip().upper()[:32],
            "http_status": int(http_status),
            "ip_address": ip_address[:64],
            "created_at": now,
        }

        audit_type = "BULK_EXPORT" if "EXPORT" in event["action"] else "DATA_ACCESS"
        audit_ev = self.audit.record(
            event_type=audit_type,
            actor=clean_actor,
            payload={
                "access_event_id": ev_id,
                "action": event["action"],
                "resource": event["resource"],
                "table_name": table_name,
                "records_accessed": event["records_accessed"],
                "affected_customers_count": len(cids),
                "outcome": event["outcome"],
                "http_status": int(http_status),
            },
        )

        incidents = self.breach.evaluate_access_event(event) if evaluate_breach else []
        return {
            "access_event": event,
            "audit_event_id": audit_ev["event_id"],
            "incidents_triggered": [i["id"] for i in incidents],
            "rules_triggered": sorted(
                {
                    r["rule_id"]
                    for i in incidents
                    for r in ((i.get("evidence") or {}).get("matched_rules") or [{"rule_id": i["rule_id"]}])
                }
            ),
        }
