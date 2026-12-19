"""Phase 2 tests: purpose-specific consent, enforcement middleware, minors, idempotency."""
from __future__ import annotations

import unittest

from backend.middleware.consent_middleware import ConsentMiddleware
from backend.services.audit_service import AuditService
from backend.services.consent_service import ConsentService
from backend.tests.helpers import make_isolated_env
from backend.utils.validators import ValidationError


class TestPhase2Consent(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp, self.cfg, self.db = make_isolated_env()
        self.audit = AuditService(self.db)
        self.consents = ConsentService(self.db, self.audit, self.cfg)
        self.mw = ConsentMiddleware(self.consents, self.audit)

    def tearDown(self) -> None:
        self.db.close_thread_connection()
        self.tmp.cleanup()

    def test_grant_allows_and_withdraw_blocks_marketing_independently(self) -> None:
        # Initially missing -> blocked with 403
        blocked_initial = self.mw.check_or_block(
            user_id="user_402", purpose="marketing", action="POST /api/marketing/send/user_402", actor="marketing_svc"
        )
        self.assertFalse(blocked_initial["allowed"])
        self.assertEqual(blocked_initial["http_status"], 403)

        # Grant marketing & order_fulfilment
        g_mkt = self.consents.grant_consent(user_id="user_402", purpose="marketing", actor="user_402")
        g_ord = self.consents.grant_consent(user_id="user_402", purpose="order_fulfilment", actor="user_402")
        self.assertEqual(g_mkt["status"], "granted")
        self.assertEqual(g_ord["status"], "granted")

        # Marketing now allowed
        allowed = self.mw.check_or_block(
            user_id="user_402", purpose="marketing", action="POST /api/marketing/send/user_402", actor="marketing_svc"
        )
        self.assertTrue(allowed["allowed"])

        # Withdraw marketing -> immediately blocked, order_fulfilment unaffected
        w_mkt = self.consents.withdraw_consent(user_id="user_402", purpose="marketing", actor="user_402")
        self.assertEqual(w_mkt["status"], "withdrawn")
        self.assertIsNotNone(w_mkt["withdrawn_at"])

        blocked_after = self.mw.check_or_block(
            user_id="user_402", purpose="marketing", action="POST /api/marketing/send/user_402", actor="marketing_svc"
        )
        self.assertFalse(blocked_after["allowed"])
        self.assertEqual(blocked_after["http_status"], 403)
        self.assertEqual(blocked_after["reason"], "CONSENT_WITHDRAWN")

        order_check = self.mw.check_or_block(
            user_id="user_402", purpose="order_fulfilment", action="order_dispatch", actor="order_svc"
        )
        self.assertTrue(order_check["allowed"])

        # History contains all events
        hist = self.consents.get_history("user_402", "marketing")
        self.assertEqual(hist["total"], 2)
        self.assertEqual(hist["events"][0]["new_status"], "withdrawn")
        self.assertEqual(hist["events"][1]["new_status"], "granted")

    def test_repeated_requests_are_safe_and_minor_protected(self) -> None:
        self.consents.withdraw_consent(user_id="user_402", purpose="analytics", actor="user_402")
        again = self.consents.withdraw_consent(user_id="user_402", purpose="analytics", actor="user_402")
        self.assertEqual(again["status"], "withdrawn")

        minor = self.db.query_one("SELECT id FROM users WHERE dob > '2008-12-20' LIMIT 1")
        self.assertIsNotNone(minor)
        with self.assertRaises(ValidationError):
            self.consents.grant_consent(user_id=minor["id"], purpose="marketing", actor=minor["id"])
        ok = self.consents.grant_consent(
            user_id=minor["id"], purpose="marketing", actor="guardian", parental_consent_verified=True
        )
        self.assertEqual(ok["status"], "granted")

        # Audit chain stays valid throughout
        self.assertTrue(self.audit.verify_chain()["valid"])


if __name__ == "__main__":
    unittest.main()
