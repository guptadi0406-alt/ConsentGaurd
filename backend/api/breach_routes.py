"""Breach detection routes (/api/privacy/breach/*)."""
from __future__ import annotations

from backend.api.router import HttpRequest, HttpResponse, ServiceContainer


def get_rules(ctx: ServiceContainer, _req: HttpRequest, _parts: tuple[str, ...]) -> HttpResponse:
    return HttpResponse.ok(ctx.breach.get_rules(), "Detection rules retrieved")


def get_events(ctx: ServiceContainer, req: HttpRequest, _parts: tuple[str, ...]) -> HttpResponse:
    actor = (req.query.get("actor") or [None])[0]
    return HttpResponse.ok(ctx.breach.list_access_events(actor=actor), "Access events retrieved")


def get_summary(ctx: ServiceContainer, _req: HttpRequest, _parts: tuple[str, ...]) -> HttpResponse:
    return HttpResponse.ok(ctx.breach.summary(), "Breach summary retrieved")


def post_scan_logs(ctx: ServiceContainer, _req: HttpRequest, _parts: tuple[str, ...]) -> HttpResponse:
    res = ctx.breach.scan_access_log_exports()
    return HttpResponse.ok(res, "Access log scan completed")
