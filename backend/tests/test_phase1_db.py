"""Phase 1 tests: database connection, migration idempotency, FK integrity, seed preservation."""
from __future__ import annotations

import sqlite3
import unittest

from backend.database.migrations import REQUIRED_PRIVACY_TABLES, run_migrations
from backend.tests.helpers import make_isolated_env
from backend.utils.validators import (
    ValidationError,
    build_phone_regex,
    normalize_phone,
    safe_resolve_under,
)


class TestPhase1Database(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp, self.cfg, self.db = make_isolated_env()

    def tearDown(self) -> None:
        self.db.close_thread_connection()
        self.tmp.cleanup()

    def test_all_tables_exist_and_seed_counts_preserved(self) -> None:
        integrity = self.db.check_integrity()
        self.assertEqual(integrity["integrity_check"], "ok")
        self.assertTrue(integrity["foreign_keys_enabled"])
        self.assertEqual(integrity["foreign_key_violations"], [])
        for tbl in REQUIRED_PRIVACY_TABLES:
            self.assertIn(tbl, integrity["tables"])
        for seed_tbl, expected in [("users", 500), ("orders", 1037), ("tickets", 191), ("marketing_list", 361)]:
            cnt = self.db.query_one(f"SELECT COUNT(*) AS c FROM {seed_tbl}")["c"]
            self.assertEqual(cnt, expected)

    def test_migration_is_idempotent(self) -> None:
        res1 = run_migrations(self.db)
        res2 = run_migrations(self.db)
        self.assertEqual(res1["tables"], res2["tables"])
        u402 = self.db.query_one("SELECT * FROM users WHERE id=?", ("user_402",))
        self.assertIsNotNone(u402)
        self.assertEqual(u402["name"], "Ananya Kulkarni")

    def test_foreign_key_integrity_enforced(self) -> None:
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(
                "INSERT INTO consents (user_id, purpose, data_fields_json, status, updated_at) VALUES (?,?,?,?,?)",
                ("nonexistent_user_999", "marketing", "[]", "granted", "2026-12-20T00:00:00Z"),
            )

    def test_transaction_rollback_on_error(self) -> None:
        with self.assertRaises(RuntimeError):
            with self.db.transaction() as conn:
                conn.execute(
                    "INSERT INTO retention_policies (id, name, data_category, storage_type, storage_location, retention_days, action, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)",
                    ("RET-RB", "RollbackTest", "cat", "sqlite", "shop.db", 30, "DELETE", "2026-12-20T00:00:00Z", "2026-12-20T00:00:00Z"),
                )
                raise RuntimeError("boom")
        row = self.db.query_one("SELECT * FROM retention_policies WHERE id='RET-RB'")
        self.assertIsNone(row)

    def test_phone_and_path_validators(self) -> None:
        for variant in ["9999912402", "+91 99999 12402", "+91-9999912402", "099999-12402"]:
            self.assertEqual(normalize_phone(variant), "9999912402")
            rx = build_phone_regex("9999912402")
            self.assertIsNotNone(rx)
            self.assertIsNotNone(rx.search(f"phone={variant} ok"))
            self.assertIsNone(rx.search("phone=99999124021"))
        with self.assertRaises(ValidationError):
            safe_resolve_under(self.cfg.base_dir, "../../etc/passwd")


if __name__ == "__main__":
    unittest.main()
