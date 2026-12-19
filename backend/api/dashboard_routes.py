"""Dashboard SQL-aggregated statistics routes (/api/privacy/dashboard/*)."""
from __future__ import annotations

from backend.api.router import HttpRequest, HttpResponse, ServiceContainer


def get_overview(ctx: ServiceContainer, _req: HttpRequest, _parts: tuple[str, ...]) -> HttpResponse:
    return HttpResponse.ok(ctx.dashboard.overview(), "Dashboard overview retrieved")


def get_consent_stats(ctx: ServiceContainer, _req: HttpRequest, _parts: tuple[str, ...]) -> HttpResponse:
    return HttpResponse.ok(ctx.dashboard.consent_stats(), "Consent stats retrieved")


def get_erasure_stats(ctx: ServiceContainer, _req: HttpRequest, _parts: tuple[str, ...]) -> HttpResponse:
    return HttpResponse.ok(ctx.dashboard.erasure_stats(), "Erasure stats retrieved")


def get_breach_stats(ctx: ServiceContainer, _req: HttpRequest, _parts: tuple[str, ...]) -> HttpResponse:
    return HttpResponse.ok(ctx.dashboard.breach_stats(), "Breach stats retrieved")


def get_storage_stats(ctx: ServiceContainer, _req: HttpRequest, _parts: tuple[str, ...]) -> HttpResponse:
    return HttpResponse.ok(ctx.dashboard.storage_stats(), "Storage stats retrieved")


def get_recent_activity(ctx: ServiceContainer, req: HttpRequest, _parts: tuple[str, ...]) -> HttpResponse:
    raw_limit = (req.query.get("limit") or ["20"])[0]
    try:
        limit = max(1, min(100, int(raw_limit)))
    except ValueError:
        limit = 20
    res = ctx.dashboard.recent_activity(limit=limit)
    return HttpResponse.ok(res["items"], "Recent activity retrieved", meta=res["pagination"])
