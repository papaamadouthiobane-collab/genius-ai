"""Couche de persistance SQLite côté serveur pour GENIUS AI.

Stocke de manière durable dans ``indexes/genius_ai.db`` :
- Les projets importés et leurs métadonnées (avec lien vers l'archive ZIP et le dossier extrait)
- Les conversations par projet (questions, réponses, outils, sources, statut)
- Les analyses structurées des 6 onglets (résumé, qualité, erreurs, impact, tests)
- Les traitements asynchrones (``jobs``) pour survivre aux actualisations et éviter les doublons
"""

from __future__ import annotations

import hashlib
import json
import re
import sqlite3
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

# Dossiers de stockage existants (réutilisés sans introduire de nouvelle dépendance)
DOSSIER_INDEX = Path("indexes")
DOSSIER_UPLOADS = DOSSIER_INDEX / "uploads"
DOSSIER_DEMO_REPO = Path("demo-repo")
DB_PATH = DOSSIER_INDEX / "genius_ai.db"

DEFAULT_OWNER_ID = "default"
REGEX_OWNER_ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
REGEX_REPO_ID = re.compile(r"^[A-Za-z0-9_-]{1,80}$")

# Verrou réentrant pour sécuriser les accès concurrents (requêtes FastAPI + threads background)
_DB_LOCK = threading.RLock()
_INITIALIZED = False


def utc_now_iso() -> str:
    """Retourne l'horodatage UTC courant au format ISO-8601."""
    return datetime.now(timezone.utc).isoformat()


def normalize_owner_id(raw_owner_id: str | None) -> str:
    """Valide un identifiant d'espace/utilisateur optionnel (repli vers 'default')."""
    if not raw_owner_id:
        return DEFAULT_OWNER_ID
    candidat = raw_owner_id.strip()
    if REGEX_OWNER_ID.fullmatch(candidat):
        return candidat
    return DEFAULT_OWNER_ID


def build_title(question: str, max_len: int = 64) -> str:
    """Construit un titre concis et lisible à partir d'une question."""
    propre = re.sub(r"\s+", " ", (question or "")).strip()
    if not propre:
        return "Analyse sans titre"
    return f"{propre[: max_len - 3].rstrip()}…" if len(propre) > max_len else propre


def compute_request_key(repo_id: str, job_type: str, target_or_prompt: str) -> str:
    """Calcule une clé déterministe pour dédupliquer les traitements en cours."""
    norm = re.sub(r"\s+", " ", (target_or_prompt or "").strip().lower())
    raw = f"{repo_id}|{job_type}|{norm}".encode("utf-8")
    return hashlib.sha256(raw).hexdigest()[:24]


def _connect() -> sqlite3.Connection:
    """Ouvre une connexion SQLite configurée (WAL + clés étrangères)."""
    DOSSIER_INDEX.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DB_PATH), timeout=30.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def resolve_repo_dir(repo_id: str) -> Path:
    """Retourne le dossier extrait correspondant au dépôt."""
    if repo_id and REGEX_REPO_ID.fullmatch(repo_id):
        candidat = Path(f"demo-repo-{repo_id}").resolve()
        if candidat.is_dir():
            return candidat
    return DOSSIER_DEMO_REPO.resolve()


def _safe_json_loads(raw: str | None, fallback: Any) -> Any:
    if not raw:
        return fallback
    try:
        return json.loads(raw)
    except (TypeError, json.JSONDecodeError):
        return fallback


def _serialize_project(row: sqlite3.Row) -> dict[str, Any]:
    repo_id = str(row["repo_id"])
    tree_path = DOSSIER_INDEX / f"{repo_id}_tree.json"
    index_dir = DOSSIER_INDEX / repo_id
    repo_path_str = row["repo_path"] or ""
    repo_path = Path(repo_path_str) if repo_path_str else resolve_repo_dir(repo_id)
    zip_path_str = row["zip_path"] or ""

    files_exist = repo_path.is_dir()
    tree_exist = tree_path.is_file()
    index_dir_exist = index_dir.is_dir()
    zip_exist = bool(zip_path_str) and Path(zip_path_str).is_file()

    warnings: list[str] = []
    if not files_exist:
        warnings.append("Dossier de fichiers extraits introuvable sur le serveur.")
    if not tree_exist:
        warnings.append("Fichier d'arborescence indexé introuvable.")
    if not index_dir_exist:
        warnings.append("Base vectorielle ChromaDB introuvable pour ce dépôt.")

    consistency_ok = files_exist and tree_exist
    effective_status = str(row["index_status"])
    if effective_status == "indexed" and not consistency_ok:
        effective_status = "missing_files"

    return {
        "repo_id": repo_id,
        "owner_id": str(row["owner_id"]),
        "nom": str(row["name"]),
        "zip_filename": row["zip_filename"],
        "has_zip_archive": zip_exist,
        "taille_zip": row["zip_size"],
        "nb_fichiers": int(row["nb_fichiers"]),
        "nb_chunks": int(row["nb_chunks"]),
        "index_status": effective_status,
        "index_error": row["index_error"],
        "date": str(row["created_at"]),
        "updated_at": str(row["updated_at"]),
        "consistency": {
            "ok": consistency_ok,
            "files_exist": files_exist,
            "tree_exist": tree_exist,
            "index_dir_exist": index_dir_exist,
            "warnings": warnings,
        },
    }


def _serialize_conversation(row: sqlite3.Row) -> dict[str, Any]:
    status_db = str(row["status"])
    if status_db in ("pending", "running"):
        statut_ui = "en_cours"
    elif status_db in ("failed", "interrupted"):
        statut_ui = "echoue"
    else:
        statut_ui = "reussi"

    return {
        "id": str(row["id"]),
        "repo_id": str(row["repo_id"]),
        "titre": str(row["titre"]),
        "question": str(row["question"]),
        "reponse": str(row["reponse"]),
        "sources": _safe_json_loads(row["sources_json"], []),
        "outil": row["outil"],
        "status": status_db,
        "statut": statut_ui,
        "erreur": row["error_message"],
        "job_id": row["job_id"],
        "date": str(row["created_at"]),
        "updated_at": str(row["updated_at"]),
    }


def _serialize_analysis(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": str(row["id"]),
        "repo_id": str(row["repo_id"]),
        "analysis_type": str(row["analysis_type"]),
        "target": row["target"],
        "question": row["question"],
        "response_text": str(row["response_text"]),
        "sources": _safe_json_loads(row["sources_json"], []),
        "result": _safe_json_loads(row["result_json"], None),
        "job_id": row["job_id"],
        "status": str(row["status"]),
        "error_message": row["error_message"],
        "created_at": str(row["created_at"]),
        "updated_at": str(row["updated_at"]),
    }


def _serialize_job(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": str(row["id"]),
        "repo_id": str(row["repo_id"]),
        "job_type": str(row["job_type"]),
        "status": str(row["status"]),
        "progress_step": row["progress_step"],
        "payload": _safe_json_loads(row["payload_json"], None),
        "result": _safe_json_loads(row["result_json"], None),
        "error_message": row["error_message"],
        "created_at": str(row["created_at"]),
        "updated_at": str(row["updated_at"]),
    }


def _sync_existing_disk_projects(conn: sqlite3.Connection) -> None:
    """Enregistre automatiquement les dépôts déjà présents dans indexes/*_tree.json."""
    if not DOSSIER_INDEX.is_dir():
        return

    now = utc_now_iso()
    for tree_file in sorted(DOSSIER_INDEX.glob("*_tree.json")):
        repo_id = tree_file.name[: -len("_tree.json")]
        if not REGEX_REPO_ID.fullmatch(repo_id):
            continue

        existing = conn.execute(
            "SELECT repo_id FROM projects WHERE repo_id = ?", (repo_id,)
        ).fetchone()
        if existing:
            continue

        data = _safe_json_loads(tree_file.read_text(encoding="utf-8", errors="ignore"), {})
        files = data.get("files") if isinstance(data, dict) else []
        nb_fichiers = len(files) if isinstance(files, list) else 0
        nb_chunks = int(data.get("nb_chunks", 0)) if isinstance(data, dict) else 0
        repo_dir = resolve_repo_dir(repo_id)
        name = "demo-repo (test1)" if repo_id == "test1" else repo_id
        zip_archive = DOSSIER_UPLOADS / f"{repo_id}.zip"
        zip_size = zip_archive.stat().st_size if zip_archive.is_file() else None

        conn.execute(
            """
            INSERT INTO projects (
                repo_id, owner_id, name, zip_filename, zip_path, repo_path,
                zip_size, nb_fichiers, nb_chunks, index_status, index_error,
                created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                repo_id,
                DEFAULT_OWNER_ID,
                name,
                None,
                str(zip_archive) if zip_archive.is_file() else None,
                str(repo_dir),
                zip_size,
                nb_fichiers,
                nb_chunks,
                "indexed" if repo_dir.is_dir() else "missing_files",
                None,
                now,
                now,
            ),
        )


def init_db() -> None:
    """Initialise le schéma SQLite, nettoie les jobs interrompus et synchronise le disque."""
    global _INITIALIZED
    with _DB_LOCK:
        DOSSIER_INDEX.mkdir(parents=True, exist_ok=True)
        DOSSIER_UPLOADS.mkdir(parents=True, exist_ok=True)

        with _connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS projects (
                    repo_id TEXT PRIMARY KEY,
                    owner_id TEXT NOT NULL DEFAULT 'default',
                    name TEXT NOT NULL,
                    zip_filename TEXT,
                    zip_path TEXT,
                    repo_path TEXT,
                    zip_size INTEGER,
                    nb_fichiers INTEGER NOT NULL DEFAULT 0,
                    nb_chunks INTEGER NOT NULL DEFAULT 0,
                    index_status TEXT NOT NULL DEFAULT 'indexed',
                    index_error TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS conversations (
                    id TEXT PRIMARY KEY,
                    repo_id TEXT NOT NULL,
                    owner_id TEXT NOT NULL DEFAULT 'default',
                    titre TEXT NOT NULL,
                    question TEXT NOT NULL,
                    outil TEXT,
                    reponse TEXT NOT NULL DEFAULT '',
                    sources_json TEXT NOT NULL DEFAULT '[]',
                    status TEXT NOT NULL DEFAULT 'pending',
                    error_message TEXT,
                    job_id TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (repo_id) REFERENCES projects(repo_id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS analyses (
                    id TEXT PRIMARY KEY,
                    repo_id TEXT NOT NULL,
                    owner_id TEXT NOT NULL DEFAULT 'default',
                    analysis_type TEXT NOT NULL,
                    target TEXT,
                    question TEXT,
                    response_text TEXT NOT NULL DEFAULT '',
                    sources_json TEXT NOT NULL DEFAULT '[]',
                    result_json TEXT,
                    job_id TEXT,
                    status TEXT NOT NULL DEFAULT 'pending',
                    error_message TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (repo_id) REFERENCES projects(repo_id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS jobs (
                    id TEXT PRIMARY KEY,
                    repo_id TEXT NOT NULL,
                    owner_id TEXT NOT NULL DEFAULT 'default',
                    job_type TEXT NOT NULL,
                    request_key TEXT,
                    status TEXT NOT NULL,
                    progress_step TEXT,
                    payload_json TEXT,
                    result_json TEXT,
                    error_message TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS test_runs (
                    id TEXT PRIMARY KEY,
                    repo_id TEXT NOT NULL,
                    owner_id TEXT NOT NULL DEFAULT 'default',
                    job_id TEXT,
                    status TEXT NOT NULL,
                    sandbox_mode TEXT,
                    runner TEXT,
                    docker_image TEXT,
                    command_json TEXT,
                    exit_code INTEGER,
                    duration_ms INTEGER NOT NULL DEFAULT 0,
                    discovered INTEGER,
                    passed INTEGER NOT NULL DEFAULT 0,
                    failed INTEGER NOT NULL DEFAULT 0,
                    skipped INTEGER NOT NULL DEFAULT 0,
                    errors INTEGER NOT NULL DEFAULT 0,
                    stdout TEXT NOT NULL DEFAULT '',
                    stderr TEXT NOT NULL DEFAULT '',
                    error_message TEXT,
                    inspection_json TEXT,
                    execution_json TEXT,
                    ai_json TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (repo_id) REFERENCES projects(repo_id) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_projects_owner ON projects(owner_id, updated_at DESC);
                CREATE INDEX IF NOT EXISTS idx_conv_repo ON conversations(repo_id, created_at ASC);
                CREATE INDEX IF NOT EXISTS idx_analyses_repo ON analyses(repo_id, analysis_type, created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_jobs_repo_status ON jobs(repo_id, status);
                CREATE INDEX IF NOT EXISTS idx_jobs_req_key ON jobs(request_key, status);
                CREATE INDEX IF NOT EXISTS idx_test_runs_repo ON test_runs(repo_id, created_at DESC);
                """
            )

            # Au redémarrage serveur, tout job laissé en pending/running a été interrompu
            if not _INITIALIZED:
                now = utc_now_iso()
                interrupted_msg = "Traitement interrompu suite à un redémarrage du serveur."
                conn.execute(
                    """
                    UPDATE jobs
                    SET status = 'interrupted', error_message = ?, updated_at = ?
                    WHERE status IN ('pending', 'running')
                    """,
                    (interrupted_msg, now),
                )
                conn.execute(
                    """
                    UPDATE conversations
                    SET status = 'interrupted', error_message = ?, updated_at = ?
                    WHERE status IN ('pending', 'running')
                    """,
                    (interrupted_msg, now),
                )
                conn.execute(
                    """
                    UPDATE analyses
                    SET status = 'interrupted', error_message = ?, updated_at = ?
                    WHERE status IN ('pending', 'running')
                    """,
                    (interrupted_msg, now),
                )
                conn.execute(
                    """
                    UPDATE test_runs
                    SET status = 'interrupted', error_message = ?, updated_at = ?
                    WHERE status IN ('pending', 'running')
                    """,
                    (interrupted_msg, now),
                )
                _INITIALIZED = True

            _sync_existing_disk_projects(conn)
            conn.commit()


# --- Projets ---

def upsert_project(
    *,
    repo_id: str,
    name: str,
    owner_id: str = DEFAULT_OWNER_ID,
    zip_filename: str | None = None,
    zip_path: str | None = None,
    repo_path: str | None = None,
    zip_size: int | None = None,
    nb_fichiers: int = 0,
    nb_chunks: int = 0,
    index_status: str = "indexed",
    index_error: str | None = None,
) -> dict[str, Any]:
    init_db()
    now = utc_now_iso()
    with _DB_LOCK, _connect() as conn:
        existing = conn.execute(
            "SELECT created_at FROM projects WHERE repo_id = ?", (repo_id,)
        ).fetchone()
        created_at = str(existing["created_at"]) if existing else now

        conn.execute(
            """
            INSERT INTO projects (
                repo_id, owner_id, name, zip_filename, zip_path, repo_path,
                zip_size, nb_fichiers, nb_chunks, index_status, index_error,
                created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(repo_id) DO UPDATE SET
                name = excluded.name,
                zip_filename = COALESCE(excluded.zip_filename, projects.zip_filename),
                zip_path = COALESCE(excluded.zip_path, projects.zip_path),
                repo_path = COALESCE(excluded.repo_path, projects.repo_path),
                zip_size = COALESCE(excluded.zip_size, projects.zip_size),
                nb_fichiers = excluded.nb_fichiers,
                nb_chunks = excluded.nb_chunks,
                index_status = excluded.index_status,
                index_error = excluded.index_error,
                updated_at = excluded.updated_at
            """,
            (
                repo_id,
                normalize_owner_id(owner_id),
                name.strip() or repo_id,
                zip_filename,
                zip_path,
                repo_path,
                zip_size,
                nb_fichiers,
                nb_chunks,
                index_status,
                index_error,
                created_at,
                now,
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM projects WHERE repo_id = ?", (repo_id,)).fetchone()
        return _serialize_project(row)


def ensure_project_exists(repo_id: str, owner_id: str = DEFAULT_OWNER_ID) -> dict[str, Any]:
    """Garantit qu'un projet existe dans la base avant d'y rattacher une conversation/analyse."""
    existing = get_project(repo_id, owner_id=owner_id)
    if existing:
        return existing

    tree_path = DOSSIER_INDEX / f"{repo_id}_tree.json"
    nb_fichiers = 0
    nb_chunks = 0
    if tree_path.is_file():
        data = _safe_json_loads(tree_path.read_text(encoding="utf-8", errors="ignore"), {})
        files = data.get("files") if isinstance(data, dict) else []
        nb_fichiers = len(files) if isinstance(files, list) else 0
        nb_chunks = int(data.get("nb_chunks", 0)) if isinstance(data, dict) else 0

    return upsert_project(
        repo_id=repo_id,
        owner_id=owner_id,
        name="demo-repo (test1)" if repo_id == "test1" else repo_id,
        repo_path=str(resolve_repo_dir(repo_id)),
        nb_fichiers=nb_fichiers,
        nb_chunks=nb_chunks,
        index_status="indexed" if tree_path.is_file() else "missing_files",
    )


def list_projects(owner_id: str = DEFAULT_OWNER_ID) -> list[dict[str, Any]]:
    init_db()
    owner = normalize_owner_id(owner_id)
    with _DB_LOCK, _connect() as conn:
        rows = conn.execute(
            "SELECT * FROM projects WHERE owner_id = ? ORDER BY updated_at DESC",
            (owner,),
        ).fetchall()
        items: list[dict[str, Any]] = []
        for row in rows:
            proj = _serialize_project(row)
            rid = proj["repo_id"]
            nb_conv = conn.execute(
                "SELECT COUNT(*) FROM conversations WHERE repo_id = ?", (rid,)
            ).fetchone()[0]
            nb_analyses = conn.execute(
                "SELECT COUNT(*) FROM analyses WHERE repo_id = ?", (rid,)
            ).fetchone()[0]
            nb_active = conn.execute(
                "SELECT COUNT(*) FROM jobs WHERE repo_id = ? AND status IN ('pending', 'running')",
                (rid,),
            ).fetchone()[0]
            proj["nb_conversations"] = int(nb_conv)
            proj["nb_analyses"] = int(nb_analyses)
            proj["nb_active_jobs"] = int(nb_active)
            items.append(proj)
        return items


def get_project(repo_id: str, owner_id: str = DEFAULT_OWNER_ID) -> dict[str, Any] | None:
    init_db()
    owner = normalize_owner_id(owner_id)
    with _DB_LOCK, _connect() as conn:
        row = conn.execute(
            "SELECT * FROM projects WHERE repo_id = ? AND owner_id = ?",
            (repo_id, owner),
        ).fetchone()
        return _serialize_project(row) if row else None


def rename_project(repo_id: str, new_name: str, owner_id: str = DEFAULT_OWNER_ID) -> dict[str, Any] | None:
    init_db()
    owner = normalize_owner_id(owner_id)
    clean_name = new_name.strip()
    if not clean_name:
        return None
    with _DB_LOCK, _connect() as conn:
        cur = conn.execute(
            "UPDATE projects SET name = ?, updated_at = ? WHERE repo_id = ? AND owner_id = ?",
            (clean_name, utc_now_iso(), repo_id, owner),
        )
        conn.commit()
        if cur.rowcount == 0:
            return None
        row = conn.execute(
            "SELECT * FROM projects WHERE repo_id = ? AND owner_id = ?",
            (repo_id, owner),
        ).fetchone()
        return _serialize_project(row) if row else None


def delete_project(repo_id: str, owner_id: str = DEFAULT_OWNER_ID) -> dict[str, Any] | None:
    """Supprime le projet et ses données associées de SQLite (retourne l'info projet avant suppression)."""
    init_db()
    owner = normalize_owner_id(owner_id)
    with _DB_LOCK, _connect() as conn:
        row = conn.execute(
            "SELECT * FROM projects WHERE repo_id = ? AND owner_id = ?",
            (repo_id, owner),
        ).fetchone()
        if not row:
            return None
        info = _serialize_project(row)
        conn.execute("DELETE FROM jobs WHERE repo_id = ? AND owner_id = ?", (repo_id, owner))
        conn.execute("DELETE FROM projects WHERE repo_id = ? AND owner_id = ?", (repo_id, owner))
        conn.commit()
        return info


# --- Conversations ---

def create_conversation(
    *,
    repo_id: str,
    question: str,
    owner_id: str = DEFAULT_OWNER_ID,
    conversation_id: str | None = None,
    status: str = "pending",
    job_id: str | None = None,
    reponse: str = "",
    sources: list[dict[str, Any]] | None = None,
    outil: str | None = None,
    error_message: str | None = None,
    created_at: str | None = None,
) -> dict[str, Any]:
    ensure_project_exists(repo_id, owner_id=owner_id)
    cid = conversation_id or f"conv_{uuid.uuid4().hex[:16]}"
    now = utc_now_iso()
    ts_created = created_at or now
    with _DB_LOCK, _connect() as conn:
        conn.execute(
            """
            INSERT OR REPLACE INTO conversations (
                id, repo_id, owner_id, titre, question, outil, reponse,
                sources_json, status, error_message, job_id, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                cid,
                repo_id,
                normalize_owner_id(owner_id),
                build_title(question),
                question.strip(),
                outil,
                reponse,
                json.dumps(sources or [], ensure_ascii=False),
                status,
                error_message,
                job_id,
                ts_created,
                now,
            ),
        )
        conn.execute(
            "UPDATE projects SET updated_at = ? WHERE repo_id = ?",
            (now, repo_id),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM conversations WHERE id = ?", (cid,)).fetchone()
        return _serialize_conversation(row)


def update_conversation(
    conversation_id: str,
    *,
    status: str,
    reponse: str | None = None,
    sources: list[dict[str, Any]] | None = None,
    outil: str | None = None,
    error_message: str | None = None,
) -> dict[str, Any] | None:
    init_db()
    now = utc_now_iso()
    with _DB_LOCK, _connect() as conn:
        existing = conn.execute(
            "SELECT * FROM conversations WHERE id = ?", (conversation_id,)
        ).fetchone()
        if not existing:
            return None
        conn.execute(
            """
            UPDATE conversations
            SET status = ?,
                reponse = ?,
                sources_json = ?,
                outil = ?,
                error_message = ?,
                updated_at = ?
            WHERE id = ?
            """,
            (
                status,
                existing["reponse"] if reponse is None else reponse,
                existing["sources_json"]
                if sources is None
                else json.dumps(sources, ensure_ascii=False),
                existing["outil"] if outil is None else outil,
                error_message,
                now,
                conversation_id,
            ),
        )
        conn.execute(
            "UPDATE projects SET updated_at = ? WHERE repo_id = ?",
            (now, str(existing["repo_id"])),
        )
        conn.commit()
        row = conn.execute(
            "SELECT * FROM conversations WHERE id = ?", (conversation_id,)
        ).fetchone()
        return _serialize_conversation(row) if row else None


def list_conversations(repo_id: str, owner_id: str = DEFAULT_OWNER_ID) -> list[dict[str, Any]]:
    init_db()
    owner = normalize_owner_id(owner_id)
    with _DB_LOCK, _connect() as conn:
        rows = conn.execute(
            """
            SELECT * FROM conversations
            WHERE repo_id = ? AND owner_id = ?
            ORDER BY created_at ASC
            """,
            (repo_id, owner),
        ).fetchall()
        return [_serialize_conversation(r) for r in rows]


def delete_conversation(
    repo_id: str, conversation_id: str, owner_id: str = DEFAULT_OWNER_ID
) -> dict[str, Any] | None:
    init_db()
    owner = normalize_owner_id(owner_id)
    with _DB_LOCK, _connect() as conn:
        row = conn.execute(
            "SELECT * FROM conversations WHERE id = ? AND repo_id = ? AND owner_id = ?",
            (conversation_id, repo_id, owner),
        ).fetchone()
        if not row:
            return None
        data = _serialize_conversation(row)
        conn.execute(
            "DELETE FROM conversations WHERE id = ? AND repo_id = ? AND owner_id = ?",
            (conversation_id, repo_id, owner),
        )
        conn.commit()
        return data


def clear_conversations(repo_id: str, owner_id: str = DEFAULT_OWNER_ID) -> int:
    init_db()
    owner = normalize_owner_id(owner_id)
    with _DB_LOCK, _connect() as conn:
        cur = conn.execute(
            "DELETE FROM conversations WHERE repo_id = ? AND owner_id = ?",
            (repo_id, owner),
        )
        conn.commit()
        return int(cur.rowcount)


# --- Analyses ---

def create_analysis(
    *,
    repo_id: str,
    analysis_type: str,
    owner_id: str = DEFAULT_OWNER_ID,
    target: str | None = None,
    question: str | None = None,
    job_id: str | None = None,
    status: str = "pending",
) -> dict[str, Any]:
    ensure_project_exists(repo_id, owner_id=owner_id)
    aid = f"ana_{uuid.uuid4().hex[:16]}"
    now = utc_now_iso()
    with _DB_LOCK, _connect() as conn:
        conn.execute(
            """
            INSERT INTO analyses (
                id, repo_id, owner_id, analysis_type, target, question,
                response_text, sources_json, result_json, job_id, status,
                error_message, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, '', '[]', NULL, ?, ?, NULL, ?, ?)
            """,
            (
                aid,
                repo_id,
                normalize_owner_id(owner_id),
                analysis_type,
                target,
                question,
                job_id,
                status,
                now,
                now,
            ),
        )
        conn.execute(
            "UPDATE projects SET updated_at = ? WHERE repo_id = ?",
            (now, repo_id),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM analyses WHERE id = ?", (aid,)).fetchone()
        return _serialize_analysis(row)


def update_analysis(
    analysis_id: str,
    *,
    status: str,
    response_text: str | None = None,
    sources: list[dict[str, Any]] | None = None,
    result: Any | None = None,
    error_message: str | None = None,
) -> dict[str, Any] | None:
    init_db()
    now = utc_now_iso()
    with _DB_LOCK, _connect() as conn:
        existing = conn.execute(
            "SELECT * FROM analyses WHERE id = ?", (analysis_id,)
        ).fetchone()
        if not existing:
            return None
        conn.execute(
            """
            UPDATE analyses
            SET status = ?,
                response_text = ?,
                sources_json = ?,
                result_json = ?,
                error_message = ?,
                updated_at = ?
            WHERE id = ?
            """,
            (
                status,
                existing["response_text"] if response_text is None else response_text,
                existing["sources_json"]
                if sources is None
                else json.dumps(sources, ensure_ascii=False),
                existing["result_json"]
                if result is None
                else json.dumps(result, ensure_ascii=False),
                error_message,
                now,
                analysis_id,
            ),
        )
        conn.execute(
            "UPDATE projects SET updated_at = ? WHERE repo_id = ?",
            (now, str(existing["repo_id"])),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM analyses WHERE id = ?", (analysis_id,)).fetchone()
        return _serialize_analysis(row) if row else None


def list_analyses(repo_id: str, owner_id: str = DEFAULT_OWNER_ID) -> list[dict[str, Any]]:
    init_db()
    owner = normalize_owner_id(owner_id)
    with _DB_LOCK, _connect() as conn:
        rows = conn.execute(
            """
            SELECT * FROM analyses
            WHERE repo_id = ? AND owner_id = ?
            ORDER BY created_at DESC
            """,
            (repo_id, owner),
        ).fetchall()
        return [_serialize_analysis(r) for r in rows]


# --- Jobs (traitements en cours + déduplication) ---

def find_active_job_by_key(request_key: str, owner_id: str = DEFAULT_OWNER_ID) -> dict[str, Any] | None:
    init_db()
    owner = normalize_owner_id(owner_id)
    with _DB_LOCK, _connect() as conn:
        row = conn.execute(
            """
            SELECT * FROM jobs
            WHERE request_key = ? AND owner_id = ? AND status IN ('pending', 'running')
            ORDER BY created_at DESC
            LIMIT 1
            """,
            (request_key, owner),
        ).fetchone()
        return _serialize_job(row) if row else None


def create_job(
    *,
    repo_id: str,
    job_type: str,
    owner_id: str = DEFAULT_OWNER_ID,
    request_key: str | None = None,
    status: str = "pending",
    progress_step: str | None = None,
    payload: dict[str, Any] | None = None,
) -> dict[str, Any]:
    init_db()
    jid = f"job_{uuid.uuid4().hex[:16]}"
    now = utc_now_iso()
    with _DB_LOCK, _connect() as conn:
        conn.execute(
            """
            INSERT INTO jobs (
                id, repo_id, owner_id, job_type, request_key, status,
                progress_step, payload_json, result_json, error_message,
                created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)
            """,
            (
                jid,
                repo_id,
                normalize_owner_id(owner_id),
                job_type,
                request_key,
                status,
                progress_step,
                json.dumps(payload, ensure_ascii=False) if payload is not None else None,
                now,
                now,
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM jobs WHERE id = ?", (jid,)).fetchone()
        return _serialize_job(row)


def update_job(
    job_id: str,
    *,
    status: str,
    progress_step: str | None = None,
    payload: dict[str, Any] | None = None,
    result: Any | None = None,
    error_message: str | None = None,
) -> dict[str, Any] | None:
    init_db()
    now = utc_now_iso()
    with _DB_LOCK, _connect() as conn:
        existing = conn.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone()
        if not existing:
            return None
        conn.execute(
            """
            UPDATE jobs
            SET status = ?,
                progress_step = ?,
                payload_json = ?,
                result_json = ?,
                error_message = ?,
                updated_at = ?
            WHERE id = ?
            """,
            (
                status,
                existing["progress_step"] if progress_step is None else progress_step,
                existing["payload_json"]
                if payload is None
                else json.dumps(payload, ensure_ascii=False),
                existing["result_json"]
                if result is None
                else json.dumps(result, ensure_ascii=False),
                error_message,
                now,
                job_id,
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone()
        return _serialize_job(row) if row else None


def get_job(job_id: str, owner_id: str = DEFAULT_OWNER_ID) -> dict[str, Any] | None:
    init_db()
    owner = normalize_owner_id(owner_id)
    with _DB_LOCK, _connect() as conn:
        row = conn.execute(
            "SELECT * FROM jobs WHERE id = ? AND owner_id = ?",
            (job_id, owner),
        ).fetchone()
        return _serialize_job(row) if row else None


def list_active_jobs(repo_id: str, owner_id: str = DEFAULT_OWNER_ID) -> list[dict[str, Any]]:
    init_db()
    owner = normalize_owner_id(owner_id)
    with _DB_LOCK, _connect() as conn:
        rows = conn.execute(
            """
            SELECT * FROM jobs
            WHERE repo_id = ? AND owner_id = ? AND status IN ('pending', 'running')
            ORDER BY created_at DESC
            """,
            (repo_id, owner),
        ).fetchall()
        return [_serialize_job(r) for r in rows]


# --- Sessions d'exécution réelle des tests (test_runs) ---

def _serialize_test_run(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": str(row["id"]),
        "repo_id": str(row["repo_id"]),
        "owner_id": str(row["owner_id"]),
        "job_id": row["job_id"],
        "status": str(row["status"]),
        "sandbox_mode": row["sandbox_mode"],
        "runner": row["runner"],
        "docker_image": row["docker_image"],
        "command": _safe_json_loads(row["command_json"], []),
        "exit_code": row["exit_code"],
        "duration_ms": int(row["duration_ms"] or 0),
        "discovered": row["discovered"],
        "passed": int(row["passed"] or 0),
        "failed": int(row["failed"] or 0),
        "skipped": int(row["skipped"] or 0),
        "errors": int(row["errors"] or 0),
        "stdout": str(row["stdout"] or ""),
        "stderr": str(row["stderr"] or ""),
        "error_message": row["error_message"],
        "inspection": _safe_json_loads(row["inspection_json"], None),
        "execution": _safe_json_loads(row["execution_json"], None),
        "ai_interpretation": _safe_json_loads(row["ai_json"], None),
        "created_at": str(row["created_at"]),
        "updated_at": str(row["updated_at"]),
    }


def create_test_run(
    *,
    repo_id: str,
    owner_id: str = DEFAULT_OWNER_ID,
    job_id: str | None = None,
    runner: str | None = None,
    status: str = "pending",
) -> dict[str, Any]:
    ensure_project_exists(repo_id, owner_id=owner_id)
    run_id = f"run_{uuid.uuid4().hex[:16]}"
    now = utc_now_iso()
    with _DB_LOCK, _connect() as conn:
        conn.execute(
            """
            INSERT INTO test_runs (
                id, repo_id, owner_id, job_id, status, runner, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (run_id, repo_id, normalize_owner_id(owner_id), job_id, status, runner, now, now),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM test_runs WHERE id = ?", (run_id,)).fetchone()
        return _serialize_test_run(row)


def update_test_run(
    run_id: str,
    *,
    status: str,
    sandbox_mode: str | None = None,
    runner: str | None = None,
    docker_image: str | None = None,
    command: list[str] | None = None,
    exit_code: int | None = None,
    duration_ms: int | None = None,
    discovered: int | None = None,
    passed: int | None = None,
    failed: int | None = None,
    skipped: int | None = None,
    errors: int | None = None,
    stdout: str | None = None,
    stderr: str | None = None,
    error_message: str | None = None,
    inspection: dict[str, Any] | None = None,
    execution: dict[str, Any] | None = None,
    ai_interpretation: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    init_db()
    now = utc_now_iso()
    with _DB_LOCK, _connect() as conn:
        existing = conn.execute("SELECT * FROM test_runs WHERE id = ?", (run_id,)).fetchone()
        if not existing:
            return None
        conn.execute(
            """
            UPDATE test_runs
            SET status = ?,
                sandbox_mode = ?,
                runner = ?,
                docker_image = ?,
                command_json = ?,
                exit_code = ?,
                duration_ms = ?,
                discovered = ?,
                passed = ?,
                failed = ?,
                skipped = ?,
                errors = ?,
                stdout = ?,
                stderr = ?,
                error_message = ?,
                inspection_json = ?,
                execution_json = ?,
                ai_json = ?,
                updated_at = ?
            WHERE id = ?
            """,
            (
                status,
                existing["sandbox_mode"] if sandbox_mode is None else sandbox_mode,
                existing["runner"] if runner is None else runner,
                existing["docker_image"] if docker_image is None else docker_image,
                existing["command_json"]
                if command is None
                else json.dumps(command, ensure_ascii=False),
                existing["exit_code"] if exit_code is None else exit_code,
                existing["duration_ms"] if duration_ms is None else duration_ms,
                existing["discovered"] if discovered is None else discovered,
                existing["passed"] if passed is None else passed,
                existing["failed"] if failed is None else failed,
                existing["skipped"] if skipped is None else skipped,
                existing["errors"] if errors is None else errors,
                existing["stdout"] if stdout is None else stdout,
                existing["stderr"] if stderr is None else stderr,
                error_message,
                existing["inspection_json"]
                if inspection is None
                else json.dumps(inspection, ensure_ascii=False),
                existing["execution_json"]
                if execution is None
                else json.dumps(execution, ensure_ascii=False),
                existing["ai_json"]
                if ai_interpretation is None
                else json.dumps(ai_interpretation, ensure_ascii=False),
                now,
                run_id,
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM test_runs WHERE id = ?", (run_id,)).fetchone()
        return _serialize_test_run(row) if row else None


def get_test_run(run_id: str, owner_id: str = DEFAULT_OWNER_ID) -> dict[str, Any] | None:
    init_db()
    owner = normalize_owner_id(owner_id)
    with _DB_LOCK, _connect() as conn:
        row = conn.execute(
            "SELECT * FROM test_runs WHERE id = ? AND owner_id = ?",
            (run_id, owner),
        ).fetchone()
        return _serialize_test_run(row) if row else None


def list_test_runs(
    repo_id: str,
    owner_id: str = DEFAULT_OWNER_ID,
    limit: int = 20,
) -> list[dict[str, Any]]:
    init_db()
    owner = normalize_owner_id(owner_id)
    with _DB_LOCK, _connect() as conn:
        rows = conn.execute(
            """
            SELECT * FROM test_runs
            WHERE repo_id = ? AND owner_id = ?
            ORDER BY created_at DESC
            LIMIT ?
            """,
            (repo_id, owner, max(1, min(int(limit), 100))),
        ).fetchall()
        return [_serialize_test_run(r) for r in rows]
