"""Convenience middleware helper for writing structured privacy audit events."""
from __future__ import annotations

from typing import Any, Dict

from backend.services.audit_service import AuditService


class AuditMiddleware:
    def __init__(self, audit_service: AuditService) -> None:
        self.audit = audit_service

    def log_event(self, event_type: str, actor: str, payload: Dict[str, Any] | None = None) -> Dict[str, Any]:
        return self.audit.record(event_type=event_type, actor=actor, payload=payload)
