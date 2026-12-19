"""Shared request/response types and service container for API route handlers."""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, List, Tuple

from backend.config import AppConfig
from backend.database.db import Database
from backend.middleware.access_monitor import AccessMonitor
from backend.middleware.audit_middleware import AuditMiddleware
from backend.middleware.consent_middleware import ConsentMiddleware
from backend.services.audit_service import AuditService
from backend.services.breach_detection import BreachDetectionService
from backend.services.certificate_service import CertificateService
from backend.services.consent_service import ConsentService
from backend.services.dashboard_service import DashboardService
from backend.services.discovery_service import DiscoveryService
from backend.services.erasure_service import ErasureService
from backend.services.incident_service import IncidentService
from backend.services.lineage_service import LineageService
from backend.services.report_service import ReportService
from backend.services.retention_service import RetentionScheduler, RetentionService
from backend.utils.responses import error_payload, success_payload
from backend.utils.validators import validate_actor


@dataclass
class HttpResponse:
    status: int
    body: bytes
    content_type: str = "application/json; charset=utf-8"
    headers: Dict[str, str] = field(default_factory=dict)

    @classmethod
    def json_raw(cls, status: int, obj: Any, headers: Dict[str, str] | None = None) -> "HttpResponse":
        return cls(
            status=status,
            body=json.dumps(obj, indent=1, ensure_ascii=False, default=str).encode("utf-8"),
            content_type="application/json; charset=utf-8",
            headers=headers or {},
        )

    @classmethod
    def ok(
        cls,
        data: Any = None,
        message: str = "Operation completed",
        *,
        status: int = 200,
        meta: Dict[str, Any] | None = None,
    ) -> "HttpResponse":
        return cls.json_raw(status, success_payload(data, message, meta))

    @classmethod
    def err(
        cls,
        status: int,
        message: str,
        *,
        code: str = "BAD_REQUEST",
        details: Any = None,
    ) -> "HttpResponse":
        return cls.json_raw(status, error_payload(message, code, details))

    @classmethod
    def binary(
        cls,
        status: int,
        data: bytes,
        *,
        content_type: str,
        filename: str,
    ) -> "HttpResponse":
        return cls(
            status=status,
            body=data,
            content_type=content_type,
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )


@dataclass
class HttpRequest:
    method: str
    path: str
    query: Dict[str, List[str]]
    headers: Dict[str, str]
    body_json: Dict[str, Any]
    client_ip: str = ""

    def header(self, name: str, default: str = "") -> str:
        return self.headers.get(name.lower(), default)

    def actor(self, default: str = "system") -> str:
        body_actor = self.body_json.get("actor") if isinstance(self.body_json, dict) else None
        return validate_actor(self.header("x-actor-id") or body_actor, default=default)

    def role(self, default: str = "staff") -> str:
        return (self.header("x-actor-role") or default).strip().lower()[:32]

    def purpose(self) -> str:
        return (self.header("x-purpose") or (self.query.get("purpose") or [""])[0]).strip()[:80]


RouteHandler = Callable[["ServiceContainer", HttpRequest, Tuple[str, ...]], HttpResponse]


class ServiceContainer:
    """Wires all backend services and middlewares together."""

    def __init__(self, config: AppConfig, db: Database) -> None:
        self.config = config
        self.db = db
        self.audit = AuditService(db)
        self.audit_mw = AuditMiddleware(self.audit)
        self.consents = ConsentService(db, self.audit, config)
        self.consent_mw = ConsentMiddleware(self.consents, self.audit)
        self.discovery = DiscoveryService(db, self.audit, config)
        self.lineage = LineageService(db, self.discovery)
        self.erasure = ErasureService(db, self.audit, self.discovery, self.consents, config)
        self.certificates = CertificateService(db, self.erasure, self.audit, config)
        self.retention = RetentionService(db, self.audit, config)
        self.scheduler = RetentionScheduler(self.retention, config.scheduler_interval_seconds)
        self.incidents = IncidentService(db, self.audit)
        self.breach = BreachDetectionService(db, self.audit, self.incidents, config)
        self.access_monitor = AccessMonitor(db, self.audit, self.breach)
        self.reports = ReportService(self.incidents)
        self.dashboard = DashboardService(db, self.consents, self.discovery, self.breach, self.audit)
