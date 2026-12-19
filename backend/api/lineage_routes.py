"""Data lineage API routes (/api/privacy/lineage/*)."""
from __future__ import annotations

from backend.api.router import HttpRequest, HttpResponse, ServiceContainer


def get_lineage(ctx: ServiceContainer, _req: HttpRequest, parts: tuple[str, ...]) -> HttpResponse:
    return HttpResponse.ok(ctx.lineage.get_user_lineage(parts[3]), "Lineage retrieved")


def get_summary(ctx: ServiceContainer, _req: HttpRequest, _parts: tuple[str, ...]) -> HttpResponse:
    return HttpResponse.ok(ctx.lineage.summary(), "Lineage summary retrieved")


def post_refresh(ctx: ServiceContainer, req: HttpRequest, parts: tuple[str, ...]) -> HttpResponse:
    return HttpResponse.ok(ctx.lineage.refresh_user_lineage(parts[4], actor=req.actor("dpo")), "Lineage refreshed")
