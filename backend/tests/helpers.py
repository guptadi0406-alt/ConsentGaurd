"""Shared isolated test fixture copying seed data into a temporary directory."""
from __future__ import annotations

import shutil
import tempfile
from pathlib import Path

from backend.config import AppConfig
from backend.database.db import Database
from backend.database.migrations import run_migrations

REPO_ROOT = Path(__file__).resolve().parent.parent.parent


def make_isolated_env() -> tuple[tempfile.TemporaryDirectory, AppConfig, Database]:
    tmp = tempfile.TemporaryDirectory(prefix="cg_test_")
    root = Path(tmp.name)
    shutil.copy2(REPO_ROOT / "shop.db", root / "shop.db")
    shutil.copytree(REPO_ROOT / "logs", root / "logs")
    shutil.copytree(REPO_ROOT / "data", root / "data")
    cfg = AppConfig.from_env(base_dir=root)
    cfg.ensure_runtime_dirs()
    db = Database(cfg.db_path)
    run_migrations(db)
    return tmp, cfg, db
