"""Phases 3 & 4 tests: cross-storage discovery accuracy, false-match guard, and lineage graph."""
from __future__ import annotations

import unittest

from backend.services.audit_service import AuditService
from backend.services.discovery_service import DiscoveryService
from backend.services.lineage_service import LineageService
from backend.tests.helpers import make_isolated_env


class TestPhase3And4DiscoveryLineage(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp, self.cfg, self.db = make_isolated_env()
        self.audit = AuditService(self.db)
        self.discovery = DiscoveryService(self.db, self.audit, self.cfg)
        self.lineage = LineageService(self.db, self.discovery)

    def tearDown(self) -> None:
        self.db.close_thread_connection()
        self.tmp.cleanup()

    def test_scan_user_402_matches_exact_seed_footprint(self) -> None:
        res = self.discovery.scan_user("user_402", actor="tester")
        by_type = {s["storage_type"]: s for s in res["storage_summary"]}

        self.assertEqual(by_type["sqlite_users"]["records_matched"], 1)
        self.assertEqual(by_type["sqlite_orders"]["records_matched"], 5)
        self.assertEqual(by_type["sqlite_tickets"]["records_matched"], 2)
        self.assertEqual(by_type["sqlite_marketing"]["records_matched"], 1)
        self.assertGreaterEqual(by_type["app_log"]["records_matched"], 8)
        self.assertGreaterEqual(by_type["access_log"]["records_matched"], 1)
        self.assertEqual(by_type["cache"]["records_matched"], 1)
        self.assertEqual(by_type["analytics"]["records_matched"], 0)
        self.assertEqual(by_type["exports"]["records_matched"], 5)
        self.assertEqual(by_type["backups"]["records_matched"], 1)

        # Ensure unrelated customer user_401 is never matched in user_402 findings
        for f in res["findings"]:
            self.assertNotIn("user_401", f["record_ref"])

    def test_duplicate_name_does_not_cause_false_matches(self) -> None:
        dup = self.db.query_one(
            "SELECT name, GROUP_CONCAT(id) AS ids, COUNT(*) AS c FROM users GROUP BY name HAVING c >= 2 LIMIT 1"
        )
        self.assertIsNotNone(dup)
        ids = dup["ids"].split(",")
        target_id, other_id = ids[0], ids[1]
        res = self.discovery.scan_user(target_id, actor="tester")
        for f in res["findings"]:
            self.assertNotIn(f"users:{other_id}", f["record_ref"])
            self.assertNotIn(f"cache:{other_id}", f["record_ref"])
            self.assertNotIn(f":{other_id}", f["record_ref"])

    def test_lineage_persists_and_builds_graph(self) -> None:
        data = self.lineage.refresh_user_lineage("user_402", actor="tester")
        self.assertGreater(data["total_lineage_rows"], 0)
        self.assertGreaterEqual(data["storage_nodes_count"], 8)
        node_ids = {n["id"] for n in data["graph"]["nodes"]}
        self.assertIn("subject:user_402", node_ids)
        self.assertIn("store:sqlite_users", node_ids)
        self.assertIn("store:exports", node_ids)
        self.assertIn("store:backups", node_ids)
        self.assertNotIn("store:analytics", node_ids)  # 0 actual hits -> must not invent!

        summary = self.lineage.summary()
        self.assertEqual(summary["users_mapped"], 1)
        self.assertTrue(self.audit.verify_chain()["valid"])


if __name__ == "__main__":
    unittest.main()
