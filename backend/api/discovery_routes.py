"""Data discovery API routes (/api/privacy/discovery/*)."""
from __future__ import annotations

from backend.api.router import HttpRequest, HttpResponse, ServiceContainer


def post_scan(ctx: ServiceContainer, req: HttpRequest, parts: tuple[str, ...]) -> HttpResponse:
    res = ctx.discovery.scan_user(parts[4], actor=req.actor("dpo"), persist_lineage=True, record_audit=True)
    return HttpResponse.ok(res, "Data discovery scan completed")


def get_discovery(ctx: ServiceContainer, _req: HttpRequest, parts: tuple[str, ...]) -> HttpResponse:
    res = ctx.discovery.get_cached_discovery(parts[3])
    return HttpResponse.ok(res, "Discovery results retrieved")


def get_summary(ctx: ServiceContainer, _req: HttpRequest, _parts: tuple[str, ...]) -> HttpResponse:
    return HttpResponse.ok(ctx.discovery.global_summary(), "Discovery summary retrieved")
