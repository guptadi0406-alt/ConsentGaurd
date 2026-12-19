"""Phase 7 tests: retention CRUD, expiry detection, advance notice, execution, and verification."""
from __future__ import annotations

import unittest

from backend.services.audit_service import AuditService
from backend.services.retention_service import RetentionService
from backend.tests.helpers import make_isolated_env


class TestPhase7Retention(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp, self.cfg, self.db = make_isolated_env()
        self.audit = AuditService(self.db)
        self.retention = RetentionService(self.db, self.audit, self.cfg)

    def tearDown(self) -> None:
        self.db.close_thread_connection()
        self.tmp.cleanup()

    def test_policy_lifecycle_notice_execution_and_verification(self) -> None:
        pol = self.retention.create_policy(
            {
                "name": "Short Ticket Retention",
                "data_category": "support_tickets",
                "storage_type": "sqlite_tickets",
                "storage_location": "shop.db:tickets",
                "retention_days": 180,
                "advance_notice_days": 60,
                "action": "ANONYMISE",
            },
            actor="dpo",
        )
        self.assertEqual(len(self.retention.list_policies()), 1)

        # Simulate expiry as of 2026-12-20
        exp = self.retention.get_expiring(as_of_date="2026-12-20")
        self.assertEqual(exp["policies_checked"], 1)
        self.assertGreater(exp["total_expired_records"], 0)

        # Dry run leaves DB untouched
        dry = self.retention.run_policies(policy_id=pol["id"], as_of_date="2026-12-20", dry_run=True)
        self.assertEqual(dry["results"][0]["outcome"], "DRY_RUN_MATCHED")

        # Execute real retention anonymisation
        run_res = self.retention.run_policies(policy_id=pol["id"], as_of_date="2026-12-20", dry_run=False)
        item = run_res["results"][0]
        self.assertEqual(item["outcome"], "COMPLETED")
        self.assertGreater(item["records_affected"], 0)
        self.assertEqual(item["remaining_expired_after_run"], 0)

        # Verify history records generated notices honestly as NOT delivered
        hist = self.retention.list_history(policy_id=pol["id"])
        self.assertGreaterEqual(len(hist), 1)
        notices = [h for h in hist if h["event_type"] == "ADVANCE_NOTICE_GENERATED"]
        for n in notices:
            self.assertEqual(n["notification_state"], "GENERATED_NOT_DELIVERED")

        # Update & delete policy cleanly
        updated = self.retention.update_policy(pol["id"], {"retention_days": 90})
        self.assertEqual(updated["retention_days"], 90)
        deleted = self.retention.delete_policy(pol["id"])
        self.assertTrue(deleted["deleted"])
        self.assertTrue(self.audit.verify_chain()["valid"])


if __name__ == "__main__":
    unittest.main()
