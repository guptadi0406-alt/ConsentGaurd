"""Phases 8 & 9 tests: deterministic breach rules, impact scoping, and access.log import."""
from __future__ import annotations

import unittest

from backend.middleware.access_monitor import AccessMonitor
from backend.services.audit_service import AuditService
from backend.services.breach_detection import BreachDetectionService
from backend.services.incident_service import IncidentService
from backend.tests.helpers import make_isolated_env


class TestPhase8And9BreachIncidents(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp, self.cfg, self.db = make_isolated_env()
        self.audit = AuditService(self.db)
        self.incidents = IncidentService(self.db, self.audit)
        self.breach = BreachDetectionService(self.db, self.audit, self.incidents, self.cfg)
        self.monitor = AccessMonitor(self.db, self.audit, self.breach)

    def tearDown(self) -> None:
        self.db.close_thread_connection()
        self.tmp.cleanup()

    def test_bulk_export_creates_accurately_scoped_incident(self) -> None:
        cids = [r["id"] for r in self.db.query_all("SELECT id FROM users LIMIT 120")]
        result = self.monitor.record_access(
            actor_id="staff_9",
            role="staff",
            action="EXPORT_TABLE",
            resource="/api/admin/export?table=users",
            table_name="users",
            records_accessed=len(cids),
            customer_ids=cids,
            exposed_fields=["id", "name", "email", "phone"],
            purpose="",
            outcome="ALLOWED",
            http_status=200,
        )
        self.assertEqual(len(result["incidents_triggered"]), 1)
        inc_id = result["incidents_triggered"][0]
        inc = self.incidents.get_incident(inc_id)
        self.assertEqual(inc["severity"], "CRITICAL")
        self.assertEqual(inc["status"], "SCOPED")
        self.assertEqual(inc["affected_count"], 120)
        self.assertEqual(inc["exposed_fields"], ["id", "name", "email", "phone"])

        affected = self.incidents.get_affected_customers(inc_id, page=1, limit=25)
        self.assertEqual(affected["pagination"]["total"], 120)
        self.assertEqual(len(affected["items"]), 25)

        # Lifecycle transition to RESOLVED
        updated = self.incidents.update_status(inc_id, "RESOLVED", actor="dpo")
        self.assertEqual(updated["status"], "RESOLVED")
        self.assertIsNotNone(updated["resolved_at"])

    def test_imports_real_access_log_export_line(self) -> None:
        res = self.breach.scan_access_log_exports()
        self.assertGreaterEqual(res["imported"], 1)
        self.assertGreaterEqual(res["incidents_created"], 1)
        # Re-running is idempotent
        res2 = self.breach.scan_access_log_exports()
        self.assertEqual(res2["imported"], 0)
        self.assertTrue(self.audit.verify_chain()["valid"])


if __name__ == "__main__":
    unittest.main()
