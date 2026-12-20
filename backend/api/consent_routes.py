"""Consent management API routes (/api/privacy/consent/*)."""
from __future__ import annotations

from backend.api.router import HttpRequest, HttpResponse, ServiceContainer
from backend.utils.validators import parse_bool


def get_consent(ctx: ServiceContainer, _req: HttpRequest, parts: tuple[str, ...]) -> HttpResponse:
    return HttpResponse.ok(ctx.consents.get_user_consents(parts[3]), "Consent state retrieved")


def post_grant(ctx: ServiceContainer, req: HttpRequest, _parts: tuple[str, ...]) -> HttpResponse:
    body = req.body_json
    rec = ctx.consents.grant_consent(
        user_id=body.get("user_id", ""),
        purpose=body.get("purpose", ""),
        actor=req.actor("customer"),
        reason=body.get("reason"),
        data_fields=body.get("data_fields"),
        consent_version=body.get("consent_version"),
        parental_consent_verified=parse_bool(body.get("parental_consent_verified"), "parental_consent_verified", default=False),
    )
    return HttpResponse.ok(rec, "Consent granted")


def post_withdraw(ctx: ServiceContainer, req: HttpRequest, _parts: tuple[str, ...]) -> HttpResponse:
    body = req.body_json
    rec = ctx.consents.withdraw_consent(
        user_id=body.get("user_id", ""),
        purpose=body.get("purpose", ""),
        actor=req.actor("customer"),
        reason=body.get("reason"),
        consent_version=body.get("consent_version"),
    )
    return HttpResponse.ok(rec, "Consent withdrawn")


def get_history(ctx: ServiceContainer, req: HttpRequest, parts: tuple[str, ...]) -> HttpResponse:
    purpose = (req.query.get("purpose") or [None])[0]
    return HttpResponse.ok(ctx.consents.get_history(parts[4], purpose), "Consent history retrieved")


def get_summary(ctx: ServiceContainer, _req: HttpRequest, _parts: tuple[str, ...]) -> HttpResponse:
    return HttpResponse.ok(ctx.consents.summary(), "Consent summary retrieved")


def get_fairness_audit(ctx: ServiceContainer, _req: HttpRequest, _parts: tuple[str, ...]) -> HttpResponse:
    return HttpResponse.ok(ctx.consents.fairness_audit(), "Consent fairness audit computed")
