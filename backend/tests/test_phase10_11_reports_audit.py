"""Phases 10–12 tests: draft reports, hash-chain tamper detection, concurrency, and dashboard SQL stats."""
from __future__ import annotations

import threading
import unittest

from backend.middleware.access_monitor import AccessMonitor
from backend.services.audit_service import AuditService
from backend.services.breach_detection import BreachDetectionService
from backend.services.consent_service import ConsentService
from backend.services.dashboard_service import DashboardService
from backend.services.discovery_service import DiscoveryService
from backend.services.incident_service import IncidentService
from backend.services.report_service import DRAFT_BANNER, ReportService
from backend.tests.helpers import make_isolated_env


class TestPhase10To12ReportsAuditDashboard(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp, self.cfg, self.db = make_isolated_env()
        self.audit = AuditService(self.db)
        self.consents = ConsentService(self.db, self.audit, self.cfg)
        self.discovery = DiscoveryService(self.db, self.audit, self.cfg)
        self.incidents = IncidentService(self.db, self.audit)
        self.breach = BreachDetectionService(self.db, self.audit, self.incidents, self.cfg)
        self.monitor = AccessMonitor(self.db, self.audit, self.breach)
        self.reports = ReportService(self.incidents)
        self.dashboard = DashboardService(self.db, self.consents, self.discovery, self.breach, self.audit)

    def tearDown(self) -> None:
        self.db.close_thread_connection()
        self.tmp.cleanup()

    def test_draft_reports_contain_mandatory_label_and_real_scope(self) -> None:
        res = self.monitor.record_access(
            actor_id="staff_9",
            role="staff",
            action="EXPORT_TABLE",
            resource="/api/admin/export?table=tickets",
            table_name="tickets",
            records_accessed=60,
            customer_ids=["user_402", "user_001"],
            exposed_fields=["ticket_id", "message"],
            purpose="",
            outcome="ALLOWED",
            http_status=200,
        )
        inc_id = res["incidents_triggered"][0]
        rep = self.reports.generate_incident_reports(inc_id)
        self.assertEqual(rep["label"], DRAFT_BANNER)
        self.assertEqual(rep["delivery_status"], "NOT_SENT_DRAFT_ONLY")
        self.assertIn(DRAFT_BANNER, rep["customer_notification_draft"]["text"])
        self.assertIn(DRAFT_BANNER, rep["regulator_report_draft"]["text"])
        self.assertEqual(rep["regulator_report_draft"]["affected_individuals_count"], 2)

    def test_audit_scrubs_pii_handles_concurrency_and_detects_tampering(self) -> None:
        ev = self.audit.record(
            event_type="TEST_PII",
            actor="tester",
            payload={"user_id": "user_402", "email": "secret@example.com", "phone": "9999912402"},
        )
        self.assertEqual(ev["payload"]["email"], "[OMITTED_PII]")
        self.assertEqual(ev["payload"]["phone"], "[OMITTED_PII]")

        # Concurrent multi-threaded audit writes must maintain an unbroken chain
        errors = []

        def worker(idx: int) -> None:
            try:
                for j in range(5):
                    self.audit.record(event_type="CONCURRENT_TEST", actor=f"w{idx}", payload={"i": j})
            except Exception as exc:
                errors.append(exc)
            finally:
                self.db.close_thread_connection()

        threads = [threading.Thread(target=worker, args=(i,)) for i in range(4)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        self.assertEqual(errors, [])

        ok_check = self.audit.verify_chain()
        self.assertTrue(ok_check["valid"])
        self.assertEqual(ok_check["checked_events"], 21)

        # Tamper row #2 and verify detection
        self.db.execute("UPDATE privacy_audit SET payload_json = '{\"tampered\":true}' WHERE seq = 2")
        bad_check = self.audit.verify_chain()
        self.assertFalse(bad_check["valid"])
        self.assertEqual(bad_check["broken_at_seq"], 2)

    def test_dashboard_stats_are_live_db_aggregates(self) -> None:
        ov0 = self.dashboard.overview()
        self.assertEqual(ov0["total_customers"], 500)
        self.assertEqual(ov0["active_consents"], 0)

        self.consents.grant_consent(user_id="user_402", purpose="marketing", actor="user_402")
        ov1 = self.dashboard.overview()
        self.assertEqual(ov1["active_consents"], 1)
        self.assertGreaterEqual(ov1["audit_events_total"], 1)
        self.assertTrue(ov1["audit_integrity_valid"])


if __name__ == "__main__":
    unittest.main()
