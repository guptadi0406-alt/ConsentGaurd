"""Retention policy management routes (/api/privacy/retention/*)."""
from __future__ import annotations

from backend.api.router import HttpRequest, HttpResponse, ServiceContainer
from backend.utils.validators import parse_bool


def get_policies(ctx: ServiceContainer, _req: HttpRequest, _parts: tuple[str, ...]) -> HttpResponse:
    return HttpResponse.ok(ctx.retention.list_policies(), "Retention policies retrieved")


def post_policy(ctx: ServiceContainer, req: HttpRequest, _parts: tuple[str, ...]) -> HttpResponse:
    pol = ctx.retention.create_policy(req.body_json, actor=req.actor("dpo"))
    return HttpResponse.ok(pol, "Retention policy created", status=201)


def put_policy(ctx: ServiceContainer, req: HttpRequest, parts: tuple[str, ...]) -> HttpResponse:
    pol = ctx.retention.update_policy(parts[4], req.body_json, actor=req.actor("dpo"))
    return HttpResponse.ok(pol, "Retention policy updated")


def delete_policy(ctx: ServiceContainer, req: HttpRequest, parts: tuple[str, ...]) -> HttpResponse:
    return HttpResponse.ok(ctx.retention.delete_policy(parts[4], actor=req.actor("dpo")), "Retention policy deleted")


def get_expiring(ctx: ServiceContainer, req: HttpRequest, _parts: tuple[str, ...]) -> HttpResponse:
    as_of = (req.query.get("as_of") or [None])[0]
    return HttpResponse.ok(ctx.retention.get_expiring(as_of_date=as_of), "Expiring records evaluated")


def post_run(ctx: ServiceContainer, req: HttpRequest, _parts: tuple[str, ...]) -> HttpResponse:
    body = req.body_json
    res = ctx.retention.run_policies(
        policy_id=body.get("policy_id"),
        as_of_date=body.get("as_of"),
        dry_run=parse_bool(body.get("dry_run"), "dry_run", default=False),
        actor=req.actor("dpo"),
    )
    return HttpResponse.ok(res, "Retention run completed")


def get_history(ctx: ServiceContainer, req: HttpRequest, _parts: tuple[str, ...]) -> HttpResponse:
    policy_id = (req.query.get("policy_id") or [None])[0]
    return HttpResponse.ok(ctx.retention.list_history(policy_id=policy_id), "Retention history retrieved")
