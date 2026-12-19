"""Hash-chained audit ledger routes (/api/privacy/audit/*)."""
from __future__ import annotations

from backend.api.router import HttpRequest, HttpResponse, ServiceContainer
from backend.utils.responses import parse_pagination


def get_audit(ctx: ServiceContainer, req: HttpRequest, _parts: tuple[str, ...]) -> HttpResponse:
    page, limit = parse_pagination(req.query, default_limit=50, max_limit=200)
    event_type = (req.query.get("event_type") or [None])[0]
    actor = (req.query.get("actor") or [None])[0]
    search = (req.query.get("search") or [None])[0]
    res = ctx.audit.list_events(event_type=event_type, actor=actor, search=search, page=page, limit=limit)
    return HttpResponse.ok(res["items"], "Audit events retrieved", meta=res["pagination"])


def get_summary(ctx: ServiceContainer, _req: HttpRequest, _parts: tuple[str, ...]) -> HttpResponse:
    return HttpResponse.ok(ctx.audit.summary(), "Audit summary retrieved")


def post_verify(ctx: ServiceContainer, _req: HttpRequest, _parts: tuple[str, ...]) -> HttpResponse:
    res = ctx.audit.verify_chain()
    status = 200 if res["valid"] else 409
    msg = "Audit chain integrity verified" if res["valid"] else "Audit chain tampering detected"
    return HttpResponse.ok(res, msg, status=status)
