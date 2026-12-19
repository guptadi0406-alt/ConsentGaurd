"""Server-side consent enforcement middleware for protected actions."""
from __future__ import annotations

from typing import Any, Dict

from backend.services.audit_service import AuditService
from backend.services.consent_service import ConsentService


class ConsentMiddleware:
    """Enforces purpose-specific consent before allowing protected operations."""

    def __init__(self, consent_service: ConsentService, audit_service: AuditService) -> None:
        self.consents = consent_service
        self.audit = audit_service

    def check_or_block(
        self,
        *,
        user_id: str,
        purpose: str,
        action: str,
        actor: str = "system",
    ) -> Dict[str, Any]:
        result = self.consents.check_consent(user_id, purpose)
        if not result["allowed"]:
            self.audit.record(
                event_type="PROCESSING_BLOCKED",
                actor=actor,
                payload={
                    "user_id": user_id,
                    "purpose": purpose,
                    "action": action,
                    "reason": result["reason"],
                    "consent_status": result.get("status"),
                },
            )
            return {
                "allowed": False,
                "http_status": 404 if result["reason"] == "USER_NOT_FOUND" else 403,
                "reason": result["reason"],
                "message": (
                    f"Customer '{user_id}' not found."
                    if result["reason"] == "USER_NOT_FOUND"
                    else f"Operation blocked: active '{purpose}' consent is required ({result['reason']})."
                ),
                "detail": result,
            }
        return {
            "allowed": True,
            "http_status": 200,
            "reason": "CONSENT_GRANTED",
            "message": "Consent verified.",
            "detail": result,
        }
