"""Phases 5 & 6 tests: real cross-storage erasure, idempotency, preservation, and PDF certificate."""
from __future__ import annotations

import json
import unittest
from pathlib import Path

from backend.services.audit_service import AuditService
from backend.services.certificate_service import CertificateService
from backend.services.consent_service import ConsentService
from backend.services.discovery_service import DiscoveryService
from backend.services.erasure_service import ErasureService
from backend.tests.helpers import make_isolated_env


class TestPhase5And6ErasureAndCert(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp, self.cfg, self.db = make_isolated_env()
        self.audit = AuditService(self.db)
        self.consents = ConsentService(self.db, self.audit, self.cfg)
        self.discovery = DiscoveryService(self.db, self.audit, self.cfg)
        self.erasure = ErasureService(self.db, self.audit, self.discovery, self.consents, self.cfg)
        self.certs = CertificateService(self.db, self.erasure, self.audit, self.cfg)

    def tearDown(self) -> None:
        self.db.close_thread_connection()
        self.tmp.cleanup()

    def test_end_to_end_erasure_preserves_other_users_and_generates_valid_pdf(self) -> None:
        # Capture unrelated user_401 baseline
        u401_before = self.db.query_one("SELECT * FROM users WHERE id='user_401'")
        u402_before = self.db.query_one("SELECT * FROM users WHERE id='user_402'")
        cache_before = json.loads(self.cfg.cache_path.read_text())
        self.assertIn("user_402", cache_before)
        other_cache_key = next(k for k in cache_before if k != "user_402")

        # Create request while user_402 has active marketing consent
        self.consents.grant_consent(user_id="user_402", purpose="marketing", actor="user_402")
        req = self.erasure.create_request(user_id="user_402", reason="Right to erasure test", requested_by="user_402")
        self.assertEqual(req["status"], "PLANNED")

        # Certificate must NOT be issued before execution/verification
        with self.assertRaises(ValueError):
            self.certs.get_or_generate_certificate(req["id"])

        # Execute erasure
        executed = self.erasure.execute_request(req["id"], actor="dpo")
        # Backup stays MANUAL_REVIEW -> status must NOT claim fully COMPLETED
        self.assertEqual(executed["status"], "PARTIAL_MANUAL_REVIEW")
        self.assertEqual(
            executed["verification"]["verification_status"],
            "VERIFIED_MUTABLE_ONLY_BACKUP_MANUAL_REVIEW",
        )
        self.assertEqual(executed["verification"]["mutable_residuals"], [])
        self.assertEqual(executed["summary"]["tasks_failed"], 0)
        self.assertGreater(executed["summary"]["records_deleted"], 0)
        self.assertGreater(executed["summary"]["records_anonymised"], 0)

        # Verify SQLite: user_402 anonymised, FK integrity intact, user_401 untouched
        u402_after = self.db.query_one("SELECT * FROM users WHERE id='user_402'")
        self.assertEqual(u402_after["name"], "ERASED_USER")
        self.assertEqual(u402_after["phone"], "REDACTED")
        self.assertTrue(u402_after["email"].endswith("@redacted.invalid"))

        u401_after = self.db.query_one("SELECT * FROM users WHERE id='user_401'")
        self.assertEqual(u401_before, u401_after)

        # Marketing row deleted strictly for user_402
        mkt_402 = self.db.query_one("SELECT * FROM marketing_list WHERE email=?", (u402_before["email"],))
        self.assertIsNone(mkt_402)
        self.assertEqual(self.db.query_one("SELECT COUNT(*) AS c FROM marketing_list")["c"], 360)

        # Orders & tickets retained with PII redacted
        ords = self.db.query_all("SELECT ship_address, ship_phone FROM orders WHERE user_id='user_402'")
        self.assertEqual(len(ords), 5)
        self.assertTrue(all(o["ship_phone"] == "REDACTED" and o["ship_address"] == "REDACTED" for o in ords))
        tkts = self.db.query_all("SELECT message FROM tickets WHERE user_id='user_402'")
        self.assertTrue(all(t["message"] == "[REDACTED_BY_ERASURE]" for t in tkts))

        # Cache evicted for user_402 only
        cache_after = json.loads(self.cfg.cache_path.read_text())
        self.assertNotIn("user_402", cache_after)
        self.assertEqual(cache_after[other_cache_key], cache_before[other_cache_key])

        # Marketing consent auto-withdrawn
        self.assertFalse(self.consents.check_consent("user_402", "marketing")["allowed"])

        # App log contains zero raw user_402 PII
        app_log_text = self.cfg.app_log_path.read_text()
        self.assertNotIn("user_402", app_log_text)
        self.assertNotIn("12402", app_log_text)
        self.assertNotIn(u402_before["email"], app_log_text)

        # Exports anonymised for user_402 only
        exp_data = json.loads((self.cfg.exports_dir / "orders_export_2026-11.json").read_text())
        self.assertEqual(len(exp_data), 1037)
        self.assertEqual([r for r in exp_data if r["user_id"] == "user_402"], [])

        # FK integrity remains clean
        integrity = self.db.check_integrity()
        self.assertEqual(integrity["foreign_key_violations"], [])

        # Idempotent retry does not corrupt state
        retry = self.erasure.execute_request(req["id"], actor="dpo")
        self.assertEqual(retry["status"], "PARTIAL_MANUAL_REVIEW")

        # Generate real downloadable PDF certificate
        cert = self.certs.get_or_generate_certificate(req["id"], actor="dpo")
        pdf_bytes = Path(cert["pdf_path"]).read_bytes()
        self.assertTrue(pdf_bytes.startswith(b"%PDF-1.4"))
        self.assertIn(b"%%EOF", pdf_bytes)
        self.assertIn(b"MANUAL_REVIEW", pdf_bytes)
        self.assertIn(b"DRAFT FOR REVIEW", pdf_bytes)
        self.assertTrue(self.audit.verify_chain()["valid"])

        # Demo file restore works
        restored = self.erasure.restore_demo_snapshot(req["id"])
        self.assertGreaterEqual(len(restored["restored_paths"]), 3)


if __name__ == "__main__":
    unittest.main()
