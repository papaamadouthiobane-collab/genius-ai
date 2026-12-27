"""Cache léger basé sur l'empreinte des fichiers du projet et TTL Docker."""

from __future__ import annotations

import hashlib
import os
import threading
import time
from pathlib import Path
from typing import Any

from interface.test_engine.models import ProjectInspection

IGNORED_DIRS_FP: set[str] = {
    "node_modules",
    "vendor",
    ".git",
    "venv",
    ".venv",
    "__pycache__",
    ".next",
    "dist",
    "build",
    "storage",
}

_CACHE_LOCK = threading.RLock()
_INSPECTION_CACHE: dict[tuple[str, str, bool], ProjectInspection] = {}
_EXECUTION_CACHE: dict[tuple[str, str, str, str], dict[str, Any]] = {}
_DOCKER_CACHE: dict[str, Any] = {"checked_at": 0.0, "status": None}

MAX_CACHE_ENTRIES = 64
DEFAULT_DOCKER_CACHE_TTL = float(os.getenv("GENIUS_DOCKER_CACHE_TTL", "15"))


def compute_repo_fingerprint(
    repo_dir: Path,
    generated_dir: Path | None = None,
) -> str:
    """Calcule une empreinte SHA-256 rapide (chemins, tailles, mtime_ns) pour détecter tout changement."""
    hasher = hashlib.sha256()

    def _scan(base: Path, prefix: str) -> None:
        if not base.is_dir():
            return
        for current_dir, dirnames, filenames in os.walk(base):
            dirnames[:] = sorted(d for d in dirnames if d not in IGNORED_DIRS_FP)
            for filename in sorted(filenames):
                full_path = Path(current_dir) / filename
                try:
                    if full_path.is_symlink():
                        continue
                    st = full_path.stat()
                except OSError:
                    continue
                rel = full_path.relative_to(base).as_posix()
                hasher.update(f"{prefix}:{rel}:{st.st_size}:{st.st_mtime_ns}\n".encode("utf-8"))

    _scan(repo_dir, "repo")
    if generated_dir and generated_dir.is_dir():
        _scan(generated_dir, "gen")

    return hasher.hexdigest()[:24]


def get_cached_inspection(
    repo_id: str,
    fingerprint: str,
    *,
    include_security_scan: bool,
) -> ProjectInspection | None:
    with _CACHE_LOCK:
        return _INSPECTION_CACHE.get((repo_id, fingerprint, include_security_scan))


def set_cached_inspection(
    repo_id: str,
    fingerprint: str,
    *,
    include_security_scan: bool,
    inspection: ProjectInspection,
) -> None:
    with _CACHE_LOCK:
        if len(_INSPECTION_CACHE) >= MAX_CACHE_ENTRIES:
            _INSPECTION_CACHE.clear()
        _INSPECTION_CACHE[(repo_id, fingerprint, include_security_scan)] = inspection


def get_cached_execution(
    repo_id: str,
    fingerprint: str,
    mode: str,
    runner: str,
) -> dict[str, Any] | None:
    with _CACHE_LOCK:
        cached = _EXECUTION_CACHE.get((repo_id, fingerprint, mode, runner))
        return dict(cached) if cached else None


def set_cached_execution(
    repo_id: str,
    fingerprint: str,
    mode: str,
    runner: str,
    outcome: dict[str, Any],
) -> None:
    with _CACHE_LOCK:
        if len(_EXECUTION_CACHE) >= MAX_CACHE_ENTRIES:
            _EXECUTION_CACHE.clear()
        _EXECUTION_CACHE[(repo_id, fingerprint, mode, runner)] = dict(outcome)


def get_cached_docker_status(ttl_seconds: float = DEFAULT_DOCKER_CACHE_TTL) -> dict[str, Any] | None:
    with _CACHE_LOCK:
        status = _DOCKER_CACHE.get("status")
        checked_at = float(_DOCKER_CACHE.get("checked_at") or 0.0)
        if status is not None and (time.monotonic() - checked_at) < max(0.0, ttl_seconds):
            return dict(status)
        return None


def set_cached_docker_status(status: dict[str, Any]) -> None:
    with _CACHE_LOCK:
        _DOCKER_CACHE["checked_at"] = time.monotonic()
        _DOCKER_CACHE["status"] = dict(status)


def clear_all_caches() -> None:
    """Vide tous les caches en mémoire (utile pour les tests et réinitialisations)."""
    with _CACHE_LOCK:
        _INSPECTION_CACHE.clear()
        _EXECUTION_CACHE.clear()
        _DOCKER_CACHE["checked_at"] = 0.0
        _DOCKER_CACHE["status"] = None
