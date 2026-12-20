"""Erasure workflow and PDF certificate routes (/api/privacy/erasure/*)."""
from __future__ import annotations

from pathlib import Path

from backend.api.router import HttpRequest, HttpResponse, ServiceContainer


def post_request(ctx: ServiceContainer, req: HttpRequest, _parts: tuple[str, ...]) -> HttpResponse:
    body = req.body_json
    res = ctx.erasure.create_request(
        user_id=body.get("user_id", ""),
        reason=body.get("reason") or "Customer right to erasure request",
        requested_by=req.actor("customer"),
    )
    return HttpResponse.ok(res, "Erasure request planned", status=201)


def get_requests(ctx: ServiceContainer, req: HttpRequest, _parts: tuple[str, ...]) -> HttpResponse:
    status = (req.query.get("status") or [None])[0]
    user_id = (req.query.get("user_id") or [None])[0]
    return HttpResponse.ok(ctx.erasure.list_requests(status=status, user_id=user_id), "Erasure requests retrieved")


def get_request_detail(ctx: ServiceContainer, _req: HttpRequest, parts: tuple[str, ...]) -> HttpResponse:
    return HttpResponse.ok(ctx.erasure.get_request(parts[3]), "Erasure request retrieved")


def post_execute(ctx: ServiceContainer, req: HttpRequest, parts: tuple[str, ...]) -> HttpResponse:
    res = ctx.erasure.execute_request(parts[3], actor=req.actor("dpo"))
    return HttpResponse.ok(res, f"Erasure executed with status {res['status']}")


def post_restore_demo(ctx: ServiceContainer, req: HttpRequest, parts: tuple[str, ...]) -> HttpResponse:
    res = ctx.erasure.restore_demo_all(parts[3], actor=req.actor("dpo"))
    return HttpResponse.ok(res, f"Demo snapshot restored for {res['user_id']} — request reset to PLANNED")


def get_certificate(ctx: ServiceContainer, req: HttpRequest, parts: tuple[str, ...]) -> HttpResponse:
    fmt = ((req.query.get("format") or ["pdf"])[0]).lower()
    cert = ctx.certificates.get_or_generate_certificate(parts[4], actor=req.actor("dpo"))
    if fmt == "json":
        return HttpResponse.ok(cert, "Erasure certificate metadata retrieved")
    pdf_bytes = Path(cert["pdf_path"]).read_bytes()
    return HttpResponse.binary(
        200,
        pdf_bytes,
        content_type="application/pdf",
        filename=f"{cert['id']}.pdf",
    )
