"""ConsentGuard HTTP Server entry point (Python 3 standard library only).

Runs on top of the existing CodeBharat PS6 seed database and files without
modifying root app.py, seed.py, or frontend/.

Usage:
    python3 -m backend.app
"""
from __future__ import annotations

import hmac
import json
import sqlite3
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Dict, List, Tuple

from backend.api import (
    audit_routes,
    breach_routes,
    consent_routes,
    customer_routes,
    dashboard_routes,
    discovery_routes,
    erasure_routes,
    incident_routes,
    lineage_routes,
    retention_routes,
)
from backend.api.router import HttpRequest, HttpResponse, ServiceContainer
from backend.config import AppConfig
from backend.database.db import Database
from backend.database.migrations import run_migrations
from backend.utils.validators import ValidationError


def _match_route(
    method: str,
    parts: Tuple[str, ...],
    ctx: ServiceContainer,
    req: HttpRequest,
) -> HttpResponse | None:
    n = len(parts)

    # Health check
    if method == "GET" and parts == ("api", "privacy", "health"):
        integrity = ctx.db.check_integrity()
        return HttpResponse.ok(
            {
                "status": "ok",
                "database": integrity["integrity_check"],
                "foreign_keys_enabled": integrity["foreign_keys_enabled"],
                "tables_count": len(integrity["tables"]),
                "scheduler_enabled": ctx.config.enable_scheduler,
                "api_key_enabled": bool(ctx.config.api_key),
            },
            "ConsentGuard backend is healthy",
        )

    # ---- Original seed application endpoints (preserving exact paths & shapes) ----
    if method == "GET" and n == 3 and parts[:2] == ("api", "users"):
        return customer_routes.get_seed_user(ctx, req, parts)
    if method == "GET" and n == 3 and parts[:2] == ("api", "orders"):
        return customer_routes.get_seed_orders(ctx, req, parts)
    if method == "GET" and parts == ("api", "admin", "export"):
        return customer_routes.get_admin_export(ctx, req, parts)
    if method == "POST" and n == 4 and parts[:3] == ("api", "marketing", "send"):
        return customer_routes.post_marketing_send(ctx, req, parts)

    # Privacy customer listing
    if method == "GET" and parts == ("api", "privacy", "customers"):
        return customer_routes.list_privacy_customers(ctx, req, parts)

    # ---- Consent Management ----
    if parts[:3] == ("api", "privacy", "consent"):
        if method == "GET" and parts == ("api", "privacy", "consent", "summary"):
            return consent_routes.get_summary(ctx, req, parts)
        if method == "GET" and parts == ("api", "privacy", "consent", "fairness-audit"):
            return consent_routes.get_fairness_audit(ctx, req, parts)
        if method == "POST" and parts == ("api", "privacy", "consent", "grant"):
            return consent_routes.post_grant(ctx, req, parts)
        if method == "POST" and parts == ("api", "privacy", "consent", "withdraw"):
            return consent_routes.post_withdraw(ctx, req, parts)
        if method == "GET" and n == 5 and parts[3] == "history":
            return consent_routes.get_history(ctx, req, parts)
        if method == "GET" and n == 4:
            return consent_routes.get_consent(ctx, req, parts)

    # ---- Data Discovery ----
    if parts[:3] == ("api", "privacy", "discovery"):
        if method == "GET" and parts == ("api", "privacy", "discovery", "summary"):
            return discovery_routes.get_summary(ctx, req, parts)
        if method == "POST" and n == 5 and parts[3] == "scan":
            return discovery_routes.post_scan(ctx, req, parts)
        if method == "GET" and n == 4:
            return discovery_routes.get_discovery(ctx, req, parts)

    # ---- Data Lineage ----
    if parts[:3] == ("api", "privacy", "lineage"):
        if method == "GET" and parts == ("api", "privacy", "lineage", "summary"):
            return lineage_routes.get_summary(ctx, req, parts)
        if method == "POST" and n == 5 and parts[3] == "refresh":
            return lineage_routes.post_refresh(ctx, req, parts)
        if method == "GET" and n == 4:
            return lineage_routes.get_lineage(ctx, req, parts)

    # ---- Erasure & Certificates ----
    if parts[:3] == ("api", "privacy", "erasure"):
        if method == "POST" and parts == ("api", "privacy", "erasure", "request"):
            return erasure_routes.post_request(ctx, req, parts)
        if method == "GET" and parts == ("api", "privacy", "erasure", "requests"):
            return erasure_routes.get_requests(ctx, req, parts)
        if method == "GET" and n == 5 and parts[3] == "certificate":
            return erasure_routes.get_certificate(ctx, req, parts)
        if method == "POST" and n == 5 and parts[4] == "execute":
            return erasure_routes.post_execute(ctx, req, parts)
        if method == "POST" and n == 5 and parts[4] == "restore-demo":
            return erasure_routes.post_restore_demo(ctx, req, parts)
        if method == "GET" and n == 4:
            return erasure_routes.get_request_detail(ctx, req, parts)

    # ---- Retention ----
    if parts[:3] == ("api", "privacy", "retention"):
        if method == "GET" and parts == ("api", "privacy", "retention", "policies"):
            return retention_routes.get_policies(ctx, req, parts)
        if method == "POST" and parts == ("api", "privacy", "retention", "policies"):
            return retention_routes.post_policy(ctx, req, parts)
        if method == "PUT" and n == 5 and parts[3] == "policies":
            return retention_routes.put_policy(ctx, req, parts)
        if method == "DELETE" and n == 5 and parts[3] == "policies":
            return retention_routes.delete_policy(ctx, req, parts)
        if method == "GET" and parts == ("api", "privacy", "retention", "expiring"):
            return retention_routes.get_expiring(ctx, req, parts)
        if method == "POST" and parts == ("api", "privacy", "retention", "run"):
            return retention_routes.post_run(ctx, req, parts)
        if method == "GET" and parts == ("api", "privacy", "retention", "history"):
            return retention_routes.get_history(ctx, req, parts)

    # ---- Breach Detection ----
    if parts[:3] == ("api", "privacy", "breach"):
        if method == "GET" and parts == ("api", "privacy", "breach", "rules"):
            return breach_routes.get_rules(ctx, req, parts)
        if method == "GET" and parts == ("api", "privacy", "breach", "events"):
            return breach_routes.get_events(ctx, req, parts)
        if method == "GET" and parts == ("api", "privacy", "breach", "summary"):
            return breach_routes.get_summary(ctx, req, parts)
        if method == "POST" and parts == ("api", "privacy", "breach", "scan-logs"):
            return breach_routes.post_scan_logs(ctx, req, parts)

    # ---- Incident Response & Reports ----
    if parts[:3] == ("api", "privacy", "incidents"):
        if method == "GET" and n == 3:
            return incident_routes.get_incidents(ctx, req, parts)
        if method == "POST" and n == 5 and parts[4] == "status":
            return incident_routes.post_status(ctx, req, parts)
        if method == "GET" and n == 5 and parts[4] == "affected-customers":
            return incident_routes.get_affected(ctx, req, parts)
        if method == "GET" and n == 5 and parts[4] == "report":
            return incident_routes.get_report(ctx, req, parts)
        if method == "GET" and n == 4:
            return incident_routes.get_incident(ctx, req, parts)

    # ---- Audit Chain ----
    if parts[:3] == ("api", "privacy", "audit"):
        if method == "GET" and n == 3:
            return audit_routes.get_audit(ctx, req, parts)
        if method == "GET" and parts == ("api", "privacy", "audit", "summary"):
            return audit_routes.get_summary(ctx, req, parts)
        if method == "POST" and parts == ("api", "privacy", "audit", "verify"):
            return audit_routes.post_verify(ctx, req, parts)
        if method == "POST" and parts == ("api", "privacy", "audit", "simulate-tamper"):
            return audit_routes.post_simulate_tamper(ctx, req, parts)
        if method == "POST" and parts == ("api", "privacy", "audit", "restore-tamper"):
            return audit_routes.post_restore_tamper(ctx, req, parts)

    # ---- Dashboard Stats ----
    if parts[:3] == ("api", "privacy", "dashboard") and method == "GET" and n == 4:
        action = parts[3]
        if action == "overview":
            return dashboard_routes.get_overview(ctx, req, parts)
        if action == "consent-stats":
            return dashboard_routes.get_consent_stats(ctx, req, parts)
        if action == "erasure-stats":
            return dashboard_routes.get_erasure_stats(ctx, req, parts)
        if action == "breach-stats":
            return dashboard_routes.get_breach_stats(ctx, req, parts)
        if action == "storage-stats":
            return dashboard_routes.get_storage_stats(ctx, req, parts)
        if action == "recent-activity":
            return dashboard_routes.get_recent_activity(ctx, req, parts)

    return None


def make_handler_class(ctx: ServiceContainer) -> type[BaseHTTPRequestHandler]:
    class ConsentGuardHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def _cors_headers(self) -> Dict[str, str]:
            origin = (self.headers.get("Origin") or "").rstrip("/")
            if origin and origin in ctx.config.allowed_origins:
                return {
                    "Access-Control-Allow-Origin": origin,
                    "Vary": "Origin",
                    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
                    "Access-Control-Allow-Headers": "Content-Type, X-API-Key, X-Actor-Id, X-Actor-Role, X-Purpose",
                    "Access-Control-Expose-Headers": "X-ConsentGuard-Incidents, X-ConsentGuard-Trace",
                    "Access-Control-Max-Age": "600",
                }
            return {}

        def _send(self, resp: HttpResponse) -> None:
            self.send_response(resp.status)
            self.send_header("Content-Type", resp.content_type)
            self.send_header("Content-Length", str(len(resp.body)))
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("Cache-Control", "no-store")
            for k, v in self._cors_headers().items():
                self.send_header(k, v)
            for k, v in resp.headers.items():
                self.send_header(k, v)
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(resp.body)

        def _check_api_key(self) -> bool:
            required = ctx.config.api_key
            if not required:
                return True
            if self.path.startswith("/api/privacy/health"):
                return True
            provided = self.headers.get("X-API-Key") or ""
            return hmac.compare_digest(provided, required)

        def _parse_body_json(self) -> Dict[str, object]:
            raw_len = self.headers.get("Content-Length")
            if not raw_len:
                return {}
            try:
                length = int(raw_len)
            except ValueError as exc:
                raise ValidationError("Invalid Content-Length header") from exc
            if length < 0:
                raise ValidationError("Invalid Content-Length header")
            if length > ctx.config.max_body_bytes:
                raise OverflowError(f"Request body exceeds limit of {ctx.config.max_body_bytes} bytes")
            if length == 0:
                return {}
            raw = self.rfile.read(length)
            try:
                parsed = json.loads(raw.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError) as exc:
                raise ValidationError("Request body must be valid JSON") from exc
            if not isinstance(parsed, dict):
                raise ValidationError("JSON request body must be an object")
            return parsed

        def _dispatch(self, method: str) -> None:
            parsed_url = urllib.parse.urlsplit(self.path)
            raw_path = urllib.parse.unquote(parsed_url.path)
            if ".." in raw_path or "\x00" in raw_path:
                self._send(HttpResponse.err(400, "Invalid request path", code="INVALID_PATH"))
                return

            if not self._check_api_key():
                self._send(HttpResponse.err(401, "Missing or invalid X-API-Key", code="UNAUTHORISED"))
                return

            parts = tuple(p for p in raw_path.strip("/").split("/") if p)
            query: Dict[str, List[str]] = urllib.parse.parse_qs(parsed_url.query, keep_blank_values=True)
            headers_lower = {k.lower(): v for k, v in self.headers.items()}

            try:
                body = self._parse_body_json() if method in ("POST", "PUT", "PATCH") else {}
                req = HttpRequest(
                    method=method,
                    path=raw_path,
                    query=query,
                    headers=headers_lower,
                    body_json=body,
                    client_ip=self.client_address[0] if self.client_address else "",
                )
                resp = _match_route(method, parts, ctx, req)
                if resp is None:
                    self._send(HttpResponse.err(404, "Endpoint not found", code="NOT_FOUND"))
                else:
                    self._send(resp)
            except OverflowError as exc:
                self._send(HttpResponse.err(413, str(exc), code="PAYLOAD_TOO_LARGE"))
            except ValidationError as exc:
                self._send(HttpResponse.err(400, str(exc), code="VALIDATION_ERROR"))
            except LookupError as exc:
                self._send(HttpResponse.err(404, str(exc), code="NOT_FOUND"))
            except sqlite3.IntegrityError:
                self._send(HttpResponse.err(409, "Resource conflict or constraint violation", code="CONFLICT"))
            except ValueError as exc:
                self._send(HttpResponse.err(400, str(exc), code="BAD_REQUEST"))
            except Exception:
                # Never leak stack traces or PII in error payloads
                self._send(HttpResponse.err(500, "Internal server error", code="INTERNAL_ERROR"))
            finally:
                ctx.db.close_thread_connection()

        def do_OPTIONS(self) -> None:
            origin = (self.headers.get("Origin") or "").rstrip("/")
            if origin and origin not in ctx.config.allowed_origins:
                self._send(HttpResponse.err(403, "Origin not permitted by CORS policy", code="CORS_DENIED"))
                return
            self._send(HttpResponse(status=204, body=b"", content_type="text/plain"))

        def do_GET(self) -> None:
            self._dispatch("GET")

        def do_POST(self) -> None:
            self._dispatch("POST")

        def do_PUT(self) -> None:
            self._dispatch("PUT")

        def do_DELETE(self) -> None:
            self._dispatch("DELETE")

        def log_message(self, _format: str, *_args: object) -> None:
            # Silence default stderr logs that could expose query strings/paths
            return

    return ConsentGuardHandler


def create_server(config: AppConfig | None = None) -> tuple[ThreadingHTTPServer, ServiceContainer]:
    cfg = config or AppConfig.from_env()
    cfg.ensure_runtime_dirs()
    db = Database(cfg.db_path)
    run_migrations(db)
    ctx = ServiceContainer(cfg, db)
    if cfg.enable_scheduler:
        ctx.scheduler.start()
    server = ThreadingHTTPServer((cfg.host, cfg.port), make_handler_class(ctx))
    return server, ctx


def main() -> None:
    server, ctx = create_server()
    host, port = server.server_address[0], server.server_address[1]
    print(f"ConsentGuard backend running on http://{host}:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        ctx.scheduler.stop()
        server.server_close()
        ctx.db.close_all()


if __name__ == "__main__":
    main()
