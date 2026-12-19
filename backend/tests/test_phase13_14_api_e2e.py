"""Phases 13 & 14: End-to-end HTTP integration, contract, and security tests."""
from __future__ import annotations

import json
import threading
import unittest
import urllib.error
import urllib.request
from dataclasses import replace

from backend.app import create_server
from backend.tests.helpers import make_isolated_env


def _http_call(
    base_url: str,
    method: str,
    path: str,
    *,
    body: dict | None = None,
    headers: dict | None = None,
) -> tuple[int, dict | list | bytes, dict]:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req_headers = {"Accept": "application/json", **(headers or {})}
    if data is not None:
        req_headers["Content-Type"] = "application/json"
    req = urllib.request.Request(f"{base_url}{path}", data=data, headers=req_headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            raw = resp.read()
            ctype = resp.headers.get("Content-Type", "")
            parsed = json.loads(raw.decode("utf-8")) if "json" in ctype else raw
            return resp.status, parsed, dict(resp.headers.items())
    except urllib.error.HTTPError as err:
        with err:
            raw = err.read()
            ctype = err.headers.get("Content-Type", "")
            parsed = json.loads(raw.decode("utf-8")) if "json" in ctype else raw
            return err.code, parsed, dict(err.headers.items())


class TestPhase13And14HttpE2E(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp, base_cfg, _db = make_isolated_env()
        _db.close_thread_connection()
        self.cfg = replace(base_cfg, host="127.0.0.1", port=0, max_body_bytes=2048)
        self.server, self.ctx = create_server(self.cfg)
        port = self.server.server_address[1]
        self.base_url = f"http://127.0.0.1:{port}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        self.ctx.scheduler.stop()
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)
        self.ctx.db.close_all()
        self.tmp.cleanup()

    def test_health_and_security_headers_and_cors(self) -> None:
        code, body, hdrs = _http_call(
            self.base_url, "GET", "/api/privacy/health", headers={"Origin": "http://localhost:5173"}
        )
        self.assertEqual(code, 200)
        self.assertTrue(body["success"])
        self.assertEqual(hdrs.get("Access-Control-Allow-Origin"), "http://localhost:5173")
        self.assertEqual(hdrs.get("X-Content-Type-Options"), "nosniff")
        self.assertEqual(hdrs.get("X-Frame-Options"), "DENY")

        # Disallowed CORS origin gets no Allow-Origin header
        _, _, hdrs2 = _http_call(
            self.base_url, "GET", "/api/privacy/health", headers={"Origin": "https://evil.example"}
        )
        self.assertNotIn("Access-Control-Allow-Origin", hdrs2)

        # Oversized body rejected with 413
        code_big, body_big, _ = _http_call(
            self.base_url, "POST", "/api/privacy/consent/grant", body={"pad": "x" * 3000}
        )
        self.assertEqual(code_big, 413)
        self.assertFalse(body_big["success"])

        # Path traversal rejected with 400
        code_trav, _, _ = _http_call(self.base_url, "GET", "/api/users/..%2Fetc%2Fpasswd")
        self.assertEqual(code_trav, 400)

        # SQL injection attempt rejected cleanly via table allowlist
        code_sqli, _, _ = _http_call(self.base_url, "GET", "/api/admin/export?table=users;DROP%20TABLE%20users")
        self.assertEqual(code_sqli, 400)

    def test_seed_compat_consent_enforcement_breach_erasure_pdf_audit_dashboard(self) -> None:
        # 1. Existing read endpoints preserve original JSON format
        code, orders, _ = _http_call(self.base_url, "GET", "/api/orders/user_402")
        self.assertEqual(code, 200)
        self.assertIsInstance(orders, list)
        self.assertEqual(len(orders), 5)

        code, user, _ = _http_call(self.base_url, "GET", "/api/users/user_402")
        self.assertEqual(code, 200)
        self.assertEqual(user["name"], "Ananya Kulkarni")

        # 2. Marketing blocked before grant -> 403
        code, err_b, _ = _http_call(self.base_url, "POST", "/api/marketing/send/user_402")
        self.assertEqual(code, 403)
        self.assertFalse(err_b["success"])

        # 3. Grant marketing -> 200 allowed
        code, granted, _ = _http_call(
            self.base_url,
            "POST",
            "/api/privacy/consent/grant",
            body={"user_id": "user_402", "purpose": "marketing"},
            headers={"X-Actor-Id": "user_402"},
        )
        self.assertEqual(code, 200)
        self.assertEqual(granted["data"]["status"], "granted")

        code, sent, _ = _http_call(self.base_url, "POST", "/api/marketing/send/user_402")
        self.assertEqual(code, 200)
        self.assertIn("sent_to", sent)

        # 4. Withdraw marketing -> immediately 403 again
        code, _, _ = _http_call(
            self.base_url,
            "POST",
            "/api/privacy/consent/withdraw",
            body={"user_id": "user_402", "purpose": "marketing"},
            headers={"X-Actor-Id": "user_402"},
        )
        self.assertEqual(code, 200)
        code, _, _ = _http_call(self.base_url, "POST", "/api/marketing/send/user_402")
        self.assertEqual(code, 403)

        # 5. Discovery & Lineage APIs
        code, scan, _ = _http_call(self.base_url, "POST", "/api/privacy/discovery/scan/user_402")
        self.assertEqual(code, 200)
        self.assertGreater(scan["data"]["total_records_matched"], 15)

        code, lin, _ = _http_call(self.base_url, "GET", "/api/privacy/lineage/user_402")
        self.assertEqual(code, 200)
        self.assertIn("graph", lin["data"])

        # 6. Bulk export triggers real scoped incident & draft reports
        code, exported, hdrs = _http_call(self.base_url, "GET", "/api/admin/export?table=users")
        self.assertEqual(code, 200)
        self.assertEqual(len(exported), 500)
        self.assertIn("X-ConsentGuard-Incidents", hdrs)
        inc_id = hdrs["X-ConsentGuard-Incidents"].split(",")[0]

        code, rep, _ = _http_call(self.base_url, "GET", f"/api/privacy/incidents/{inc_id}/report")
        self.assertEqual(code, 200)
        self.assertIn("DRAFT FOR REVIEW", rep["data"]["label"])
        self.assertEqual(rep["data"]["regulator_report_draft"]["affected_individuals_count"], 500)

        code, txt_bytes, txt_hdrs = _http_call(
            self.base_url, "GET", f"/api/privacy/incidents/{inc_id}/report?download=regulator"
        )
        self.assertEqual(code, 200)
        self.assertIn(b"DRAFT FOR REVIEW", txt_bytes)
        self.assertIn("attachment;", txt_hdrs.get("Content-Disposition", ""))

        # 7. Erasure workflow & PDF certificate download
        code, req_er, _ = _http_call(
            self.base_url,
            "POST",
            "/api/privacy/erasure/request",
            body={"user_id": "user_402", "reason": "Full HTTP erasure test"},
        )
        self.assertEqual(code, 201)
        rid = req_er["data"]["id"]

        code, ex_er, _ = _http_call(self.base_url, "POST", f"/api/privacy/erasure/{rid}/execute")
        self.assertEqual(code, 200)
        self.assertEqual(ex_er["data"]["status"], "PARTIAL_MANUAL_REVIEW")

        code, pdf_bytes, pdf_hdrs = _http_call(
            self.base_url, "GET", f"/api/privacy/erasure/certificate/{rid}"
        )
        self.assertEqual(code, 200)
        self.assertTrue(pdf_bytes.startswith(b"%PDF-1.4"))
        self.assertIn("application/pdf", pdf_hdrs.get("Content-Type", ""))

        # 8. Dashboard & Audit verification
        code, ov, _ = _http_call(self.base_url, "GET", "/api/privacy/dashboard/overview")
        self.assertEqual(code, 200)
        self.assertEqual(ov["data"]["total_customers"], 500)
        self.assertGreaterEqual(ov["data"]["security_incidents"], 1)
        self.assertTrue(ov["data"]["audit_integrity_valid"])

        code, verify, _ = _http_call(self.base_url, "POST", "/api/privacy/audit/verify")
        self.assertEqual(code, 200)
        self.assertTrue(verify["data"]["valid"])


if __name__ == "__main__":
    unittest.main()
