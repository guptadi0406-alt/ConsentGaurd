"""Live SQL-aggregated dashboard statistics service (zero hardcoded metrics)."""
from __future__ import annotations

from typing import Any, Dict

from backend.database.db import Database
from backend.services.audit_service import AuditService
from backend.utils.validators import minor_dob_cutoff
from backend.services.breach_detection import BreachDetectionService
from backend.services.consent_service import ConsentService
from backend.services.discovery_service import DiscoveryService


class DashboardService:
    """Computes real-time dashboard metrics strictly from database and storage files."""

    def __init__(
        self,
        db: Database,
        consents: ConsentService,
        discovery: DiscoveryService,
        breach: BreachDetectionService,
        audit: AuditService,
    ) -> None:
        self.db = db
        self.consents = consents
        self.discovery = discovery
        self.breach = breach
        self.audit = audit

    def consent_stats(self) -> Dict[str, Any]:
        return self.consents.summary()

    def erasure_stats(self) -> Dict[str, Any]:
        rows = self.db.query_all("SELECT status, COUNT(*) AS c FROM erasure_requests GROUP BY status")
        by_status = {r["status"]: int(r["c"]) for r in rows}
        total = sum(by_status.values())
        completed = by_status.get("COMPLETED", 0)
        partial = by_status.get("PARTIAL_MANUAL_REVIEW", 0)
        pending = by_status.get("REQUESTED", 0) + by_status.get("PLANNED", 0) + by_status.get("EXECUTING", 0)
        failed = by_status.get("FAILED", 0)
        certs = int((self.db.query_one("SELECT COUNT(*) AS c FROM erasure_certificates") or {"c": 0})["c"])
        return {
            "total_requests": total,
            "completed": completed,
            "partial_manual_review": partial,
            "pending": pending,
            "failed": failed,
            "certificates_issued": certs,
            "by_status": by_status,
        }

    def breach_stats(self) -> Dict[str, Any]:
        return self.breach.summary()

    def storage_stats(self) -> Dict[str, Any]:
        return self.discovery.global_summary()

    def recent_activity(self, limit: int = 20) -> Dict[str, Any]:
        return self.audit.list_events(page=1, limit=limit)

    def overview(self) -> Dict[str, Any]:
        total_customers = int((self.db.query_one("SELECT COUNT(*) AS c FROM users") or {"c": 0})["c"])
        minors = int(
            (self.db.query_one("SELECT COUNT(*) AS c FROM users WHERE dob > ?", (minor_dob_cutoff(),)) or {"c": 0})["c"]
        )
        c_stats = self.consent_stats()
        e_stats = self.erasure_stats()
        b_stats = self.breach_stats()
        s_stats = self.storage_stats()
        audit_sum = self.audit.summary()

        return {
            "total_customers": total_customers,
            "minors_count": minors,
            "active_consents": c_stats["granted"],
            "withdrawn_consents": c_stats["withdrawn"],
            "pending_consents": c_stats["pending"],
            "pending_erasure_requests": e_stats["pending"],
            "completed_erasures": e_stats["completed"],
            "partial_manual_review_erasures": e_stats["partial_manual_review"],
            "failed_erasures": e_stats["failed"],
            "security_incidents": b_stats["total_incidents"],
            "incidents_by_severity": b_stats["by_severity"],
            "affected_customers": b_stats["distinct_affected_customers"],
            "audit_events_total": audit_sum["total_events"],
            "audit_integrity_valid": audit_sum["integrity_valid"],
            "storage_stores_count": len(s_stats["stores"]),
        }
