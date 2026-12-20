"""Original seed endpoints (hooked with consent & access monitoring) + customer listing."""
from __future__ import annotations

import json
import time
from typing import Any, Dict, List

from backend.api.router import HttpRequest, HttpResponse, ServiceContainer
from backend.utils.file_ops import FILE_MUTATION_LOCK
from backend.utils.responses import mask_email, mask_phone, parse_pagination
from backend.utils.validators import calculate_age, minor_dob_cutoff, validate_seed_table, validate_user_id


def _append_legacy_log(path, line: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with FILE_MUTATION_LOCK:
        with path.open("a", encoding="utf-8") as handle:
            handle.write(time.strftime("%Y-%m-%d %H:%M:%S ") + line + "\n")


def get_seed_user(ctx: ServiceContainer, req: HttpRequest, parts: tuple[str, ...]) -> HttpResponse:
    uid = validate_user_id(parts[2])
    row = ctx.db.query_one("SELECT * FROM users WHERE id = ?", (uid,))
    actor = req.actor("staff_1")
    role = req.role("staff")
    _append_legacy_log(ctx.config.access_log_path, f"admin={actor} GET /api/users/{uid} rows={1 if row else 0}")

    ctx.access_monitor.record_access(
        actor_id=actor,
        role=role,
        action="READ_USER",
        resource=f"/api/users/{uid}",
        table_name="users",
        records_accessed=1 if row else 0,
        customer_ids=[uid] if row else [],
        exposed_fields=list(row.keys()) if row else [],
        purpose=req.purpose() or "customer_support",
        outcome="ALLOWED" if row else "NOT_FOUND",
        http_status=200,
        ip_address=req.client_ip,
    )
    return HttpResponse.json_raw(200, row if row else {})


def get_seed_orders(ctx: ServiceContainer, req: HttpRequest, parts: tuple[str, ...]) -> HttpResponse:
    uid = validate_user_id(parts[2])
    rows = ctx.db.query_all("SELECT * FROM orders WHERE user_id = ?", (uid,))
    # Read-only orders endpoint matches original app.py contract (does not spam access.log)
    return HttpResponse.json_raw(200, rows)


def get_admin_export(ctx: ServiceContainer, req: HttpRequest, _parts: tuple[str, ...]) -> HttpResponse:
    t0 = time.perf_counter()
    raw_table = (req.query.get("table") or ["users"])[0]
    table = validate_seed_table(raw_table)
    rows = ctx.db.query_all(f"SELECT * FROM {table}")  # table strictly allowlisted
    t_db = time.perf_counter()
    actor = req.actor("staff_9")
    role = req.role("staff")
    _append_legacy_log(
        ctx.config.access_log_path, f"admin={actor} GET /api/admin/export?table={table} rows={len(rows)}"
    )

    if table == "users":
        cids = [r["id"] for r in rows if r.get("id")]
    else:
        cids = sorted({r["user_id"] for r in rows if r.get("user_id")})
    fields = list(rows[0].keys()) if rows else []

    t_mon = time.perf_counter()
    monitor_res = ctx.access_monitor.record_access(
        actor_id=actor,
        role=role,
        action="EXPORT_TABLE",
        resource=f"/api/admin/export?table={table}",
        table_name=table,
        records_accessed=len(rows),
        customer_ids=cids,
        exposed_fields=fields,
        purpose=req.purpose(),
        outcome="ALLOWED",
        http_status=200,
        ip_address=req.client_ip,
    )
    t_end = time.perf_counter()
    trace = {
        "endpoint": f"GET /api/admin/export?table={table}",
        "actor": actor,
        "role": role,
        "http_status": 200,
        "total_ms": round((t_end - t0) * 1000, 1),
        "steps": [
            {"stage": "Incoming Request", "decision": f"table={table}", "status": "ok", "ms": 0.1},
            {"stage": "SQLite Query", "decision": f"{len(rows)} rows", "status": "ok", "ms": round((t_db - t0) * 1000, 1)},
            {
                "stage": "AccessMonitor + RULE-01..05",
                "decision": (
                    f"ALERT: {', '.join(monitor_res['rules_triggered'])}"
                    if monitor_res["rules_triggered"]
                    else "PASS"
                ),
                "status": "alert" if monitor_res["incidents_triggered"] else "ok",
                "ms": round((t_end - t_mon) * 1000, 1),
            },
            {
                "stage": "SHA-256 Audit Chain",
                "decision": monitor_res["audit_event_id"],
                "status": "ok",
                "ms": 0.0,
            },
        ],
        "incidents": monitor_res["incidents_triggered"],
    }
    headers = {"X-ConsentGuard-Trace": json.dumps(trace, separators=(",", ":"))}
    if monitor_res["incidents_triggered"]:
        headers["X-ConsentGuard-Incidents"] = ",".join(monitor_res["incidents_triggered"])
    return HttpResponse.json_raw(200, rows, headers=headers)


def post_marketing_send(ctx: ServiceContainer, req: HttpRequest, parts: tuple[str, ...]) -> HttpResponse:
    t0 = time.perf_counter()
    uid = validate_user_id(parts[3])
    actor = req.actor("marketing_service")
    role = req.role("service")

    # CRITICAL: Server-side consent enforcement middleware
    gate = ctx.consent_mw.check_or_block(
        user_id=uid,
        purpose="marketing",
        action=f"POST /api/marketing/send/{uid}",
        actor=actor,
    )
    t_gate = time.perf_counter()
    if not gate["allowed"]:
        mon = ctx.access_monitor.record_access(
            actor_id=actor,
            role=role,
            action="MARKETING_SEND",
            resource=f"/api/marketing/send/{uid}",
            table_name="users",
            records_accessed=0,
            customer_ids=[uid] if gate["http_status"] != 404 else [],
            exposed_fields=[],
            purpose="marketing",
            outcome="BLOCKED_CONSENT",
            http_status=gate["http_status"],
            ip_address=req.client_ip,
        )
        _append_legacy_log(
            ctx.config.app_log_path,
            f"INFO marketing_sms_blocked user={uid} reason={gate['reason']}",
        )
        t_end = time.perf_counter()
        trace = {
            "endpoint": f"POST /api/marketing/send/{uid}",
            "actor": actor,
            "role": role,
            "http_status": gate["http_status"],
            "total_ms": round((t_end - t0) * 1000, 1),
            "steps": [
                {"stage": "Incoming Request", "decision": f"purpose=marketing", "status": "ok", "ms": 0.1},
                {
                    "stage": "ConsentMiddleware",
                    "decision": gate["reason"],
                    "status": "blocked",
                    "ms": round((t_gate - t0) * 1000, 1),
                },
                {
                    "stage": "AccessMonitor + Audit",
                    "decision": f"BLOCKED ({mon['audit_event_id']})",
                    "status": "alert" if mon["incidents_triggered"] else "ok",
                    "ms": round((t_end - t_gate) * 1000, 1),
                },
                {"stage": "SMS Gateway", "decision": "SKIPPED (never sent)", "status": "blocked", "ms": 0.0},
            ],
            "incidents": mon["incidents_triggered"],
        }
        return HttpResponse.json_raw(
            gate["http_status"],
            {
                "success": False,
                "error": {
                    "code": gate["reason"],
                    "message": gate["message"],
                    "details": {"user_id": uid, "purpose": "marketing", "consent_status": gate["detail"].get("status")},
                },
                "message": gate["message"],
            },
            headers={"X-ConsentGuard-Trace": json.dumps(trace, separators=(",", ":"))},
        )

    user = ctx.db.query_one("SELECT id, name, phone FROM users WHERE id = ?", (uid,))
    if not user:
        return HttpResponse.json_raw(404, {})

    _append_legacy_log(
        ctx.config.app_log_path,
        f"INFO marketing_sms_sent user={uid} name={user['name']} phone={user['phone']}",
    )
    mon = ctx.access_monitor.record_access(
        actor_id=actor,
        role=role,
        action="MARKETING_SEND",
        resource=f"/api/marketing/send/{uid}",
        table_name="users",
        records_accessed=1,
        customer_ids=[uid],
        exposed_fields=["name", "phone"],
        purpose="marketing",
        outcome="ALLOWED",
        http_status=200,
        ip_address=req.client_ip,
    )
    t_end = time.perf_counter()
    trace = {
        "endpoint": f"POST /api/marketing/send/{uid}",
        "actor": actor,
        "role": role,
        "http_status": 200,
        "total_ms": round((t_end - t0) * 1000, 1),
        "steps": [
            {"stage": "Incoming Request", "decision": "purpose=marketing", "status": "ok", "ms": 0.1},
            {"stage": "ConsentMiddleware", "decision": "CONSENT_GRANTED", "status": "ok", "ms": round((t_gate - t0) * 1000, 1)},
            {"stage": "SMS Gateway", "decision": "ALLOWED (logged)", "status": "ok", "ms": 0.2},
            {
                "stage": "AccessMonitor + Audit",
                "decision": mon["audit_event_id"],
                "status": "ok",
                "ms": round((t_end - t_gate) * 1000, 1),
            },
        ],
        "incidents": mon["incidents_triggered"],
    }
    return HttpResponse.json_raw(
        200,
        {"sent_to": user["phone"], "message": "Festive offer for you!"},
        headers={"X-ConsentGuard-Trace": json.dumps(trace, separators=(",", ":"))},
    )


def list_privacy_customers(ctx: ServiceContainer, req: HttpRequest, _parts: tuple[str, ...]) -> HttpResponse:
    page, limit = parse_pagination(req.query, default_limit=25, max_limit=200)
    search = (req.query.get("search") or [""])[0].strip()
    minor_only = (req.query.get("minor") or [""])[0].lower() in ("1", "true", "yes")
    mask_pii = (req.query.get("mask") or ["true"])[0].lower() not in ("0", "false", "no")

    where: List[str] = []
    params: List[Any] = []
    if search:
        like = f"%{search}%"
        where.append("(id LIKE ? OR name LIKE ? OR email LIKE ? OR city LIKE ?)")
        params.extend([like, like, like, like])
    if minor_only:
        where.append("dob > ?")
        params.append(minor_dob_cutoff())

    clause = ("WHERE " + " AND ".join(where)) if where else ""
    total = int((ctx.db.query_one(f"SELECT COUNT(*) AS c FROM users {clause}", params) or {"c": 0})["c"])
    offset = (page - 1) * limit
    rows = ctx.db.query_all(
        f"SELECT id, name, email, phone, dob, city, pincode, created_at FROM users {clause} ORDER BY id ASC LIMIT ? OFFSET ?",
        [*params, limit, offset],
    )
    items = []
    for r in rows:
        age = calculate_age(r.get("dob"))
        items.append(
            {
                "id": r["id"],
                "name": r["name"],
                "email": mask_email(r["email"]) if mask_pii else r["email"],
                "phone": mask_phone(r["phone"]) if mask_pii else r["phone"],
                "city": r["city"],
                "pincode": r["pincode"],
                "age": age,
                "is_minor": age is not None and age < 18,
                "created_at": r["created_at"],
            }
        )
    return HttpResponse.ok(
        items,
        "Customers retrieved",
        meta={"page": page, "limit": limit, "total": total},
    )
