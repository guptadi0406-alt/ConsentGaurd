"""Data lineage registry service building graph-ready structures from real discovery data."""
from __future__ import annotations

from typing import Any, Dict, List

from backend.database.db import Database
from backend.services.discovery_service import DiscoveryService
from backend.utils.validators import validate_user_id


class LineageService:
    """Maintains and serves structured data lineage records for customers."""

    def __init__(self, db: Database, discovery: DiscoveryService) -> None:
        self.db = db
        self.discovery = discovery

    def refresh_user_lineage(self, user_id: str, actor: str = "system") -> Dict[str, Any]:
        uid = validate_user_id(user_id)
        self.discovery.scan_user(uid, actor=actor, persist_lineage=True, record_audit=True)
        return self.get_user_lineage(uid)

    def get_user_lineage(self, user_id: str) -> Dict[str, Any]:
        uid = validate_user_id(user_id)
        rows = self.db.query_all(
            "SELECT * FROM data_lineage WHERE user_id = ? ORDER BY storage_type, record_ref, data_field",
            (uid,),
        )
        if not rows:
            user = self.db.query_one("SELECT id FROM users WHERE id = ?", (uid,))
            if user is None:
                raise LookupError(f"Customer '{uid}' not found")
            self.discovery.scan_user(uid, actor="system", persist_lineage=True, record_audit=False)
            rows = self.db.query_all(
                "SELECT * FROM data_lineage WHERE user_id = ? ORDER BY storage_type, record_ref, data_field",
                (uid,),
            )

        grouped: Dict[str, Dict[str, Any]] = {}
        for r in rows:
            st = r["storage_type"]
            g = grouped.setdefault(
                st,
                {
                    "id": st,
                    "storage_type": st,
                    "storage_location": r["storage_location"],
                    "purpose": r["processing_purpose"],
                    "retention_period": r["retention_period"],
                    "erasure_capability": r["erasure_capability"],
                    "last_scanned_at": r["last_scanned_at"],
                    "verification_status": r["verification_status"],
                    "fields": set(),
                    "record_refs": set(),
                },
            )
            g["fields"].add(r["data_field"])
            g["record_refs"].add(r["record_ref"])

        nodes: List[Dict[str, Any]] = [
            {"id": f"subject:{uid}", "kind": "subject", "label": uid, "records": 1},
            {"id": "hub:app_services", "kind": "service", "label": "Application Services", "records": len(grouped)},
        ]
        edges: List[Dict[str, str]] = [
            {"source": f"subject:{uid}", "target": "hub:app_services", "relation": "processed_by"}
        ]
        for st, g in grouped.items():
            node_id = f"store:{st}"
            nodes.append(
                {
                    "id": node_id,
                    "kind": "storage",
                    "storage_type": st,
                    "label": g["storage_location"],
                    "records": len(g["record_refs"]),
                    "fields": sorted(g["fields"]),
                    "purpose": g["purpose"],
                    "retention_period": g["retention_period"],
                    "erasure_capability": g["erasure_capability"],
                    "last_scanned_at": g["last_scanned_at"],
                    "verification_status": g["verification_status"],
                }
            )
            if st.startswith("sqlite_"):
                edges.append({"source": f"subject:{uid}", "target": node_id, "relation": "primary_record"})
            else:
                edges.append({"source": "hub:app_services", "target": node_id, "relation": "replicated_to"})

        return {
            "user_id": uid,
            "total_lineage_rows": len(rows),
            "storage_nodes_count": len(grouped),
            "graph": {"nodes": nodes, "edges": edges},
            "records": rows,
        }

    def summary(self) -> Dict[str, Any]:
        total = int((self.db.query_one("SELECT COUNT(*) AS c FROM data_lineage") or {"c": 0})["c"])
        users_cnt = int((self.db.query_one("SELECT COUNT(DISTINCT user_id) AS c FROM data_lineage") or {"c": 0})["c"])
        by_store = self.db.query_all(
            "SELECT storage_type, COUNT(DISTINCT record_ref) AS records, COUNT(*) AS field_entries "
            "FROM data_lineage GROUP BY storage_type ORDER BY field_entries DESC"
        )
        return {
            "total_lineage_entries": total,
            "users_mapped": users_cnt,
            "by_storage_type": by_store,
        }
