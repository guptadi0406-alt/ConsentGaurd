"""Incident response and draft report routes (/api/privacy/incidents/*)."""
from __future__ import annotations

from backend.api.router import HttpRequest, HttpResponse, ServiceContainer
from backend.utils.responses import parse_pagination


def get_incidents(ctx: ServiceContainer, req: HttpRequest, _parts: tuple[str, ...]) -> HttpResponse:
    page, limit = parse_pagination(req.query, default_limit=25, max_limit=200)
    status = (req.query.get("status") or [None])[0]
    severity = (req.query.get("severity") or [None])[0]
    res = ctx.incidents.list_incidents(status=status, severity=severity, page=page, limit=limit)
    return HttpResponse.ok(res["items"], "Incidents retrieved", meta=res["pagination"])


def get_incident(ctx: ServiceContainer, _req: HttpRequest, parts: tuple[str, ...]) -> HttpResponse:
    return HttpResponse.ok(ctx.incidents.get_incident(parts[3]), "Incident retrieved")


def post_status(ctx: ServiceContainer, req: HttpRequest, parts: tuple[str, ...]) -> HttpResponse:
    updated = ctx.incidents.update_status(
        parts[3], req.body_json.get("status", ""), actor=req.actor("dpo")
    )
    return HttpResponse.ok(updated, "Incident status updated")


def get_affected(ctx: ServiceContainer, req: HttpRequest, parts: tuple[str, ...]) -> HttpResponse:
    page, limit = parse_pagination(req.query, default_limit=50, max_limit=200)
    res = ctx.incidents.get_affected_customers(parts[3], page=page, limit=limit)
    return HttpResponse.ok(res, "Affected customers retrieved", meta=res["pagination"])


def get_report(ctx: ServiceContainer, req: HttpRequest, parts: tuple[str, ...]) -> HttpResponse:
    reports = ctx.reports.generate_incident_reports(parts[3])
    download = ((req.query.get("download") or [""])[0]).lower()
    if download == "customer":
        return HttpResponse.binary(
            200,
            reports["customer_notification_draft"]["text"].encode("utf-8"),
            content_type="text/plain; charset=utf-8",
            filename=f"{parts[3]}-customer-notice-DRAFT.txt",
        )
    if download == "customer_hi":
        return HttpResponse.binary(
            200,
            reports["customer_notification_draft_hi"]["text"].encode("utf-8"),
            content_type="text/plain; charset=utf-8",
            filename=f"{parts[3]}-customer-notice-HI-DRAFT.txt",
        )
    if download == "regulator":
        return HttpResponse.binary(
            200,
            reports["regulator_report_draft"]["text"].encode("utf-8"),
            content_type="text/plain; charset=utf-8",
            filename=f"{parts[3]}-regulator-report-DRAFT.txt",
        )
    return HttpResponse.ok(reports, "Draft incident reports generated")
