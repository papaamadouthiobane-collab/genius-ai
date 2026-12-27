"""API FastAPI faisant le pont entre l'agent GENIUS AI, la persistance SQLite et l'interface Next.js."""

from __future__ import annotations

import asyncio
import io
import json
import logging
import os
import re
import shutil
import subprocess
import threading
import time
import uuid
import zipfile
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from fastapi import FastAPI, File, Header, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel

from agent.orchestrator import _construire_rapport_qualite, repondre
from agent.tools.tests import suggerer_tests, suggerer_tests_projet
from indexer.indexer import index_repo, is_sensitive_env_file
from interface import storage
from interface.test_engine import (
    check_docker_status,
    inspect_project,
    propose_unit_tests,
    run_project_tests,
    save_generated_tests,
    validate_zip_archive_bytes,
)
from interface.test_engine.service import (
    DEFAULT_TIMEOUT_BY_MODE,
    get_generated_tests_dir,
    normalize_execution_mode,
)

# Charge les variables d'environnement depuis .env (notamment GROQ_API_KEY)
load_dotenv()

logger = logging.getLogger(__name__)

# Validation stricte de repo_id pour empêcher toute traversée de répertoire (y compris '\..' sous Windows)
REGEX_REPO_ID = re.compile(r"^[A-Za-z0-9_-]+$")

# Vérifie la présence de GROQ_API_KEY sans jamais stocker ni exposer de clé
_ = os.getenv("GROQ_API_KEY", "")

# Dossiers de référence pour les index et le dépôt de démonstration
DOSSIER_INDEX = Path("indexes")
DOSSIER_DEMO_REPO = Path("demo-repo")

# Taille maximale autorisée pour l'upload d'une archive ZIP (50 Mo)
MAX_UPLOAD_BYTES = 50 * 1024 * 1024

ALLOWED_ANALYSIS_TYPES = {"overview_summary", "quality", "error", "impact", "tests", "tests_run"}

# Délai maximal d'exécution des tests (en secondes)
TEST_RUN_TIMEOUT_SECONDS = 60


def _detecter_commande_tests(racine_repo: Path) -> tuple[list[str], str] | tuple[None, str]:
    """Détecte le type de projet et retourne (argv, libelle_commande)."""
    if not racine_repo.is_dir():
        return None, "Dossier source du dépôt introuvable."

    # Laravel : présence du fichier artisan
    if (racine_repo / "artisan").is_file():
        return ["php", "artisan", "test"], "php artisan test"

    # Python : pytest.ini, pyproject.toml, requirements.txt ou fichiers de test Python
    a_manifeste_py = any(
        (racine_repo / nom).is_file()
        for nom in ("pytest.ini", "pyproject.toml", "requirements.txt")
    )
    a_test_py = False
    if a_manifeste_py:
        for _, dirnames, filenames in os.walk(racine_repo):
            dirnames[:] = [d for d in dirnames if d not in ("node_modules", "vendor", ".git", "venv", "__pycache__")]
            if any(
                f.lower().endswith(".py")
                and (f.lower().startswith("test_") or f.lower().endswith("_test.py"))
                for f in filenames
            ):
                a_test_py = True
                break
    if a_test_py:
        return ["pytest", "-q"], "pytest -q"

    # JavaScript / TypeScript : package.json avec un script "test" non factice
    pkg_json = racine_repo / "package.json"
    if pkg_json.is_file():
        try:
            data = json.loads(pkg_json.read_text(encoding="utf-8", errors="ignore"))
            script_test = str((data.get("scripts") or {}).get("test", "")).strip()
            if script_test and "no test specified" not in script_test.lower():
                return ["npm", "test"], "npm test"
        except (OSError, json.JSONDecodeError):
            pass

    return None, "Type de projet ou commande de test non détecté automatiquement."


def _parser_resultats_tests(sortie: str, returncode: int) -> tuple[int, int]:
    """Extrait (nb_reussis, nb_echoues) depuis la sortie pytest, PHPUnit/Pest ou Jest/Vitest."""
    nb_reussis = 0
    nb_echoues = 0

    # pytest / Jest / Pest : "X passed" / "Y failed"
    m_passed = re.findall(r"\b(\d+)\s+passed\b", sortie, re.IGNORECASE)
    if m_passed:
        nb_reussis = max(nb_reussis, int(m_passed[-1]))
    m_failed = re.findall(r"\b(\d+)\s+failed\b", sortie, re.IGNORECASE)
    if m_failed:
        nb_echoues = max(nb_echoues, int(m_failed[-1]))
    m_error = re.findall(r"\b(\d+)\s+errors?\b", sortie, re.IGNORECASE)
    if m_error and nb_echoues == 0 and returncode != 0:
        nb_echoues = int(m_error[-1])

    # PHPUnit classique : "OK (5 tests, 12 assertions)"
    if nb_reussis == 0:
        m_ok = re.search(r"OK\s*\(\s*(\d+)\s+tests?", sortie, re.IGNORECASE)
        if m_ok:
            nb_reussis = int(m_ok.group(1))

    # PHPUnit échec : "Tests: 5, Assertions: 10, Failures: 2."
    m_phpunit = re.search(
        r"Tests:\s*(\d+)(?:.*?Failures:\s*(\d+))?(?:.*?Errors:\s*(\d+))?",
        sortie,
        re.IGNORECASE,
    )
    if m_phpunit and (nb_reussis == 0 and nb_echoues == 0):
        total = int(m_phpunit.group(1))
        failures = int(m_phpunit.group(2) or 0)
        errors = int(m_phpunit.group(3) or 0)
        nb_echoues = failures + errors
        nb_reussis = max(0, total - nb_echoues)

    return nb_reussis, nb_echoues


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Initialise la base SQLite et marque les éventuels jobs interrompus au démarrage."""
    storage.init_db()
    yield


# Initialisation de l'application FastAPI
app = FastAPI(
    title="GENIUS AI API",
    description="API persistante entre l'agent IA GENIUS AI et l'interface Next.js.",
    lifespan=lifespan,
)

# Autorise les requêtes cross-origin depuis le frontend Next.js local
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ChatRequest(BaseModel):
    """Corps de requête JSON pour POST /chat et POST /chat/async."""

    repo_id: str | None = None
    question: str | None = None


class RenameRepoRequest(BaseModel):
    """Corps de requête pour renommer un projet persisté."""

    name: str


class AnalysisRequest(BaseModel):
    """Corps de requête pour lancer une analyse persistée en arrière-plan."""

    analysis_type: str
    target: str | None = None
    question: str | None = None


class RestoreConversationRequest(BaseModel):
    """Corps de requête pour restaurer une conversation supprimée (action Annuler)."""

    id: str
    question: str
    reponse: str = ""
    sources: list[dict[str, Any]] = []
    outil: str | None = None
    status: str = "completed"
    error_message: str | None = None
    created_at: str | None = None


class RunTestsRequest(BaseModel):
    """Corps de requête pour lancer une session d'exécution réelle des tests."""

    runner: str | None = None
    mode: str = "standard"  # fast | standard | complete
    timeout_seconds: int | None = None
    allow_cache: bool = False
    use_ai_interpretation: bool | None = None


class GenerateTestsRequest(BaseModel):
    """Corps de requête pour proposer ou valider/enregistrer des tests unitaires générés."""

    confirmed: bool = False
    files: list[dict[str, str]] = []


def _normalize_sources(raw_sources: Any) -> list[dict[str, Any]]:
    sources_brutes = raw_sources or []
    return [
        {
            "file": str(src.get("file", "")),
            "start_line": int(src.get("start_line", 0)),
            "end_line": int(src.get("end_line", 0)),
        }
        for src in sources_brutes
        if isinstance(src, dict)
    ]


def _build_analysis_prompt(analysis_type: str, target: str | None, question: str | None) -> str:
    """Construit une formulation fiable alignée sur les regex de orchestrator.py."""
    if question and question.strip():
        return question.strip()
    cible = (target or "").strip()
    if analysis_type == "overview_summary":
        return "Résume la structure et l'architecture générale de ce projet à partir du code disponible."
    if analysis_type == "quality":
        return (
            f"Analyse la qualité du code dans {cible}"
            if cible
            else "Analyse la qualité globale et la dette du code de ce dépôt"
        )
    if analysis_type == "error":
        return f"Erreur : {cible}"
    if analysis_type == "impact":
        return f"Quel est l'impact si je modifie {cible} ?"
    if analysis_type == "tests":
        return f"Suggère des tests pour {cible}"
    return cible


def _resolve_existing_repo_dir(repo_id: str, owner: str) -> Path:
    """Résout le dossier réel d'un projet existant, ou lève 404 sans jamais utiliser demo-repo par défaut."""
    _assert_repo_accessible(repo_id, owner)
    racine_courante = Path(".").resolve()
    candidat = (racine_courante / f"demo-repo-{repo_id}").resolve()
    if candidat.parent == racine_courante and candidat.is_dir():
        return candidat

    # Autorise uniquement un projet explicitement enregistré dans SQLite (ex. demo-repo si enregistré comme test1)
    project = storage.get_project(repo_id, owner_id=owner)
    if project:
        raw_path = project.get("repo_path")
        if not raw_path:
            # Récupère repo_path depuis storage si non inclus dans _serialize_project
            resolu = storage.resolve_repo_dir(repo_id)
            if resolu.is_dir():
                return resolu
        elif Path(str(raw_path)).is_dir():
            return Path(str(raw_path)).resolve()

    raise HTTPException(
        status_code=404,
        detail=f"Projet '{repo_id}' introuvable sur le serveur.",
    )


def _run_chat_worker(
    job_id: str,
    conversation_id: str,
    repo_id: str,
    question: str,
    owner_id: str,
    repo_dir: Path | None = None,
) -> None:
    """Exécute la réponse rapide (1 outil, 1 appel Groq max) et persiste le résultat dans SQLite."""
    storage.update_job(
        job_id,
        status="running",
        progress_step="Analyse en cours…",
        payload={"question": question, "conversation_id": conversation_id},
    )
    storage.update_conversation(conversation_id, status="running")

    try:
        resultat = repondre(
            repo_id,
            question,
            mode_enquete=False,
            repo_dir_override=repo_dir,
        )
        if not isinstance(resultat, dict):
            raise RuntimeError("Réponse invalide retournée par l'agent.")

        reponse_txt = str(resultat.get("reponse", ""))
        sources = _normalize_sources(resultat.get("sources"))
        outil = str(resultat.get("outil", "chercher_code"))

        conv = storage.update_conversation(
            conversation_id,
            status="completed",
            reponse=reponse_txt,
            sources=sources,
            outil=outil,
            error_message=None,
        )
        storage.update_job(
            job_id,
            status="completed",
            progress_step="Terminé",
            payload={
                "question": question,
                "conversation_id": conversation_id,
            },
            result={
                "conversation_id": conversation_id,
                "conversation": conv,
                "reponse": reponse_txt,
                "sources": sources,
                "outil": outil,
            },
            error_message=None,
        )
    except Exception:
        logger.exception("Erreur dans _run_chat_worker pour job_id=%s repo_id=%s", job_id, repo_id)
        err_msg = "Une erreur interne est survenue lors de l'exécution de l'agent."
        storage.update_conversation(
            conversation_id,
            status="failed",
            error_message=err_msg,
        )
        storage.update_job(
            job_id,
            status="failed",
            progress_step="Échec",
            error_message=err_msg,
        )


def _run_analysis_worker(
    job_id: str,
    analysis_id: str,
    repo_id: str,
    analysis_type: str,
    prompt: str,
    repo_dir: Path | None = None,
) -> None:
    """Exécute une analyse d'onglet en arrière-plan et persiste le résultat structuré."""
    storage.update_job(job_id, status="running", progress_step="Analyse en cours…")
    storage.update_analysis(analysis_id, status="running")

    try:
        if analysis_type == "quality":
            resultat = _construire_rapport_qualite(repo_id, prompt)
        else:
            resultat = repondre(repo_id, prompt, mode_enquete=False, repo_dir_override=repo_dir)
        if not isinstance(resultat, dict):
            raise RuntimeError("Réponse invalide retournée par l'agent.")

        reponse_txt = str(resultat.get("reponse", ""))
        sources = _normalize_sources(resultat.get("sources"))
        outil = str(resultat.get("outil", "chercher_code"))
        result_payload: dict[str, Any] = {
            "outil": outil,
            "reponse": reponse_txt,
            "sources": sources,
        }
        if isinstance(resultat.get("quality_report"), dict):
            result_payload["quality_report"] = resultat["quality_report"]

        analysis = storage.update_analysis(
            analysis_id,
            status="completed",
            response_text=reponse_txt,
            sources=sources,
            result=result_payload,
            error_message=None,
        )
        storage.update_job(
            job_id,
            status="completed",
            progress_step="Terminé",
            result={
                "analysis_id": analysis_id,
                "analysis": analysis,
                "analysis_type": analysis_type,
            },
            error_message=None,
        )
    except Exception:
        logger.exception(
            "Erreur dans _run_analysis_worker pour job_id=%s repo_id=%s type=%s",
            job_id,
            repo_id,
            analysis_type,
        )
        err_msg = "Une erreur interne est survenue lors de l'analyse."
        storage.update_analysis(analysis_id, status="failed", error_message=err_msg)
        storage.update_job(
            job_id,
            status="failed",
            progress_step="Échec",
            error_message=err_msg,
        )


def _assert_repo_accessible(repo_id: str, owner: str) -> None:
    """Valide l'identifiant du dépôt et bloque l'accès aux projets d'un autre propriétaire."""
    if not repo_id or not REGEX_REPO_ID.fullmatch(repo_id):
        raise HTTPException(status_code=400, detail="Identifiant de dépôt invalide.")
    if owner != storage.DEFAULT_OWNER_ID and not storage.get_project(repo_id, owner_id=owner):
        if storage.get_project(repo_id, owner_id=storage.DEFAULT_OWNER_ID):
            raise HTTPException(status_code=403, detail="Accès refusé à ce projet.")


def _filter_tree_sensitive_files(donnees: Any) -> Any:
    """Exclut les fichiers .env sensibles (sauf .env.example) d'une arborescence JSON."""
    if isinstance(donnees, dict) and isinstance(donnees.get("files"), list):
        donnees = dict(donnees)
        donnees["files"] = [
            f
            for f in donnees["files"]
            if not (isinstance(f, str) and is_sensitive_env_file(f))
        ]
    return donnees


def _cleanup_failed_upload(repo_id: str, dossier_extraction: Path, chemin_archive: Path) -> None:
    """Nettoie intégralement le dossier extrait, l'archive et l'index après un échec d'upload."""
    racine_courante = Path(".").resolve()
    if dossier_extraction.resolve().parent == racine_courante and dossier_extraction.exists():
        shutil.rmtree(dossier_extraction, ignore_errors=True)
    chemin_archive.unlink(missing_ok=True)
    if repo_id and REGEX_REPO_ID.fullmatch(repo_id):
        racine_index = DOSSIER_INDEX.resolve()
        index_dir = (DOSSIER_INDEX / repo_id).resolve()
        if index_dir.parent == racine_index and index_dir.exists():
            shutil.rmtree(index_dir, ignore_errors=True)
        tree_file = (DOSSIER_INDEX / f"{repo_id}_tree.json").resolve()
        if tree_file.parent == racine_index:
            tree_file.unlink(missing_ok=True)


def _read_tree_json(repo_id: str) -> dict[str, Any] | None:
    if not repo_id or not REGEX_REPO_ID.fullmatch(repo_id):
        return None
    racine_index = DOSSIER_INDEX.resolve()
    chemin_tree = (DOSSIER_INDEX / f"{repo_id}_tree.json").resolve()
    if chemin_tree.parent != racine_index or not chemin_tree.is_file():
        return None
    try:
        with open(chemin_tree, "r", encoding="utf-8") as fichier:
            donnees = json.load(fichier)
        return _filter_tree_sensitive_files(donnees)
    except (OSError, json.JSONDecodeError):
        return None


@app.get("/health")
def health() -> dict[str, str]:
    """Vérifie que l'API est démarrée et opérationnelle."""
    return {"status": "ok"}


@app.get("/repos")
def list_repos(x_owner_id: str | None = Header(default=None)) -> dict[str, Any]:
    """Retourne tous les projets persistés côté serveur pour cet espace utilisateur."""
    owner = storage.normalize_owner_id(x_owner_id)
    projects = storage.list_projects(owner_id=owner)
    return {"projects": projects, "count": len(projects)}


@app.get("/repo/{repo_id}")
def get_repo_state(
    repo_id: str,
    x_owner_id: str | None = Header(default=None),
) -> dict[str, Any]:
    """Restaure l'état complet persisté d'un projet (métadonnées, arbre, analyses, conversations, jobs actifs)."""
    owner = storage.normalize_owner_id(x_owner_id)
    _assert_repo_accessible(repo_id, owner)
    project = storage.get_project(repo_id, owner_id=owner)
    if not project:
        raise HTTPException(
            status_code=404,
            detail=f"Projet '{repo_id}' introuvable sur le serveur.",
        )

    tree = _read_tree_json(repo_id)
    conversations = storage.list_conversations(repo_id, owner_id=owner)
    analyses = storage.list_analyses(repo_id, owner_id=owner)
    active_jobs = storage.list_active_jobs(repo_id, owner_id=owner)

    return {
        "project": project,
        "tree": tree,
        "conversations": conversations,
        "analyses": analyses,
        "active_jobs": active_jobs,
    }


@app.patch("/repo/{repo_id}")
def rename_repo(
    repo_id: str,
    payload: RenameRepoRequest,
    x_owner_id: str | None = Header(default=None),
) -> dict[str, Any]:
    """Renomme un projet persisté côté serveur."""
    if not repo_id or not REGEX_REPO_ID.fullmatch(repo_id):
        raise HTTPException(status_code=400, detail="Identifiant de dépôt invalide.")

    clean_name = payload.name.strip()
    if not clean_name:
        raise HTTPException(status_code=400, detail="Le nom du projet ne peut pas être vide.")

    owner = storage.normalize_owner_id(x_owner_id)
    _assert_repo_accessible(repo_id, owner)
    updated = storage.rename_project(repo_id, clean_name, owner_id=owner)
    if not updated:
        raise HTTPException(status_code=404, detail=f"Projet '{repo_id}' introuvable.")
    return {"project": updated}


@app.delete("/repo/{repo_id}")
def delete_repo(
    repo_id: str,
    x_owner_id: str | None = Header(default=None),
) -> dict[str, Any]:
    """Supprime un projet persisté et ses données associées (protège test1 / demo-repo)."""
    if not repo_id or not storage.REGEX_REPO_ID.fullmatch(repo_id):
        raise HTTPException(status_code=400, detail="Identifiant de dépôt invalide.")

    if repo_id == "test1":
        raise HTTPException(
            status_code=400,
            detail="Le dépôt de démonstration test1 ne peut pas être supprimé.",
        )

    owner = storage.normalize_owner_id(x_owner_id)
    _assert_repo_accessible(repo_id, owner)
    deleted = storage.delete_project(repo_id, owner_id=owner)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"Projet '{repo_id}' introuvable.")

    # Nettoie les fichiers disque pour tout dépôt uploadé (préserve toujours demo-repo)
    dossier_upload = Path(f"demo-repo-{repo_id}").resolve()
    racine_courante = Path(".").resolve()
    if dossier_upload.is_dir() and dossier_upload.parent == racine_courante:
        shutil.rmtree(dossier_upload, ignore_errors=True)

    zip_archive = storage.DOSSIER_UPLOADS / f"{repo_id}.zip"
    if zip_archive.is_file():
        zip_archive.unlink(missing_ok=True)

    tree_file = DOSSIER_INDEX / f"{repo_id}_tree.json"
    if tree_file.is_file():
        tree_file.unlink(missing_ok=True)

    index_dir = (DOSSIER_INDEX / repo_id).resolve()
    if index_dir.is_dir() and index_dir.parent == DOSSIER_INDEX.resolve():
        shutil.rmtree(index_dir, ignore_errors=True)

    return {"deleted": True, "repo_id": repo_id, "project": deleted}


def _slugify(nom: str) -> str:
    """Convertit un nom de fichier en identifiant lisible (minuscules, alphanumérique + _, max 40 car.)."""
    slug = re.sub(r"[^a-z0-9]+", "_", nom.lower()).strip("_")
    slug = slug[:40].strip("_")
    return slug or "projet"


@app.post("/repo/upload")
async def upload_repo(
    file: UploadFile = File(...),
    x_owner_id: str | None = Header(default=None),
) -> dict[str, Any]:
    """Reçoit une archive ZIP, la sauvegarde, l'extrait, l'indexe et persiste le projet en SQLite."""
    owner = storage.normalize_owner_id(x_owner_id)
    contenu = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(contenu) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail="Le fichier ZIP dépasse la limite autorisée de 50 Mo.",
        )

    zip_ok, zip_error = validate_zip_archive_bytes(contenu)
    if not zip_ok:
        raise HTTPException(
            status_code=400,
            detail=zip_error or "Le fichier envoyé n'est pas une archive ZIP valide.",
        )

    repo_id = f"repo_{uuid.uuid4().hex}"
    dossier_extraction = Path(f"demo-repo-{repo_id}").resolve()

    nom_zip = (file.filename or f"{repo_id}.zip").strip()
    nom_projet = re.sub(r"\.zip$", "", nom_zip, flags=re.IGNORECASE) or repo_id

    storage.DOSSIER_UPLOADS.mkdir(parents=True, exist_ok=True)
    chemin_archive = (storage.DOSSIER_UPLOADS / f"{repo_id}.zip").resolve()

    job = storage.create_job(
        repo_id=repo_id,
        job_type="upload_index",
        owner_id=owner,
        status="running",
        progress_step="Extraction de l'archive…",
        payload={"zip_filename": nom_zip, "zip_size": len(contenu)},
    )

    storage.upsert_project(
        repo_id=repo_id,
        owner_id=owner,
        name=nom_zip,
        zip_filename=nom_zip,
        zip_path=str(chemin_archive),
        repo_path=str(dossier_extraction),
        zip_size=len(contenu),
        nb_fichiers=0,
        nb_chunks=0,
        index_status="indexing",
    )

    try:
        # Sauvegarde durable de l'archive ZIP côté serveur (jamais en localStorage)
        chemin_archive.write_bytes(contenu)

        dossier_extraction.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(io.BytesIO(contenu)) as archive:
            # Vérifie chaque entrée pour empêcher toute traversée de répertoire (Zip Slip)
            for membre in archive.infolist():
                chemin_cible = (dossier_extraction / membre.filename).resolve()
                if not chemin_cible.is_relative_to(dossier_extraction):
                    raise HTTPException(
                        status_code=400,
                        detail="Archive ZIP invalide (chemin hors du dossier cible).",
                    )
            archive.extractall(dossier_extraction)
    except HTTPException as exc:
        _cleanup_failed_upload(repo_id, dossier_extraction, chemin_archive)
        storage.upsert_project(
            repo_id=repo_id,
            owner_id=owner,
            name=nom_projet,
            index_status="failed",
            index_error=str(exc.detail),
        )
        storage.update_job(job["id"], status="failed", error_message=str(exc.detail))
        raise
    except (zipfile.BadZipFile, OSError):
        logger.exception("Erreur lors de l'extraction de l'archive ZIP pour repo_id=%s", repo_id)
        _cleanup_failed_upload(repo_id, dossier_extraction, chemin_archive)
        detail = "Impossible d'extraire l'archive ZIP."
        storage.upsert_project(
            repo_id=repo_id,
            owner_id=owner,
            name=nom_projet,
            index_status="failed",
            index_error=detail,
        )
        storage.update_job(job["id"], status="failed", error_message=detail)
        raise HTTPException(status_code=400, detail=detail)

    storage.update_job(job["id"], status="running", progress_step="Indexation vectorielle…")

    try:
        tree = await asyncio.to_thread(index_repo, str(dossier_extraction), repo_id)
    except Exception:
        logger.exception("Erreur lors de l'indexation du dépôt repo_id=%s", repo_id)
        _cleanup_failed_upload(repo_id, dossier_extraction, chemin_archive)
        detail = "Une erreur interne est survenue lors de l'indexation du dépôt."
        storage.upsert_project(
            repo_id=repo_id,
            owner_id=owner,
            name=nom_zip,
            zip_filename=nom_zip,
            zip_path=str(chemin_archive),
            repo_path=str(dossier_extraction),
            zip_size=len(contenu),
            index_status="failed",
            index_error=detail,
        )
        storage.update_job(job["id"], status="failed", error_message=detail)
        raise HTTPException(status_code=500, detail=detail)

    nb_fichiers = len(tree["files"])
    nb_chunks = int(tree["nb_chunks"])

    project = storage.upsert_project(
        repo_id=repo_id,
        owner_id=owner,
        name=nom_zip,
        zip_filename=nom_zip,
        zip_path=str(chemin_archive),
        repo_path=str(dossier_extraction),
        zip_size=len(contenu),
        nb_fichiers=nb_fichiers,
        nb_chunks=nb_chunks,
        index_status="indexed",
        index_error=None,
    )
    storage.update_job(
        job["id"],
        status="completed",
        progress_step="Terminé",
        result={"repo_id": repo_id, "nb_fichiers": nb_fichiers, "nb_chunks": nb_chunks},
    )

    return {
        "repo_id": repo_id,
        "nb_fichiers": nb_fichiers,
        "nb_chunks": nb_chunks,
        "project": project,
        "job_id": job["id"],
    }


@app.get("/repo/{repo_id}/tree")
def get_repo_tree(
    repo_id: str,
    x_owner_id: str | None = Header(default=None),
) -> dict[str, Any]:
    """Retourne le contenu JSON de indexes/{repo_id}_tree.json."""
    owner = storage.normalize_owner_id(x_owner_id)
    _assert_repo_accessible(repo_id, owner)

    racine_index = DOSSIER_INDEX.resolve()
    chemin_tree = (DOSSIER_INDEX / f"{repo_id}_tree.json").resolve()
    if chemin_tree.parent != racine_index:
        raise HTTPException(
            status_code=400,
            detail="Identifiant de dépôt invalide.",
        )

    if not chemin_tree.is_file():
        raise HTTPException(
            status_code=404,
            detail=f"Arborescence introuvable pour le dépôt '{repo_id}'.",
        )

    try:
        with open(chemin_tree, "r", encoding="utf-8") as fichier:
            donnees = json.load(fichier)
    except json.JSONDecodeError:
        logger.exception("JSON d'arborescence invalide pour repo_id=%s", repo_id)
        raise HTTPException(
            status_code=500,
            detail="Le fichier d'arborescence du dépôt est invalide.",
        )
    except OSError:
        logger.exception("Impossible de lire l'arborescence pour repo_id=%s", repo_id)
        raise HTTPException(
            status_code=500,
            detail="Impossible de lire l'arborescence du dépôt.",
        )

    return _filter_tree_sensitive_files(donnees)


@app.post("/chat")
def chat(
    payload: ChatRequest,
    x_owner_id: str | None = Header(default=None),
) -> dict[str, Any]:
    """Transmet la question à l'orchestrateur, persiste l'échange et retourne la réponse."""
    owner = storage.normalize_owner_id(x_owner_id)
    repo_id = (payload.repo_id or "").strip()
    question = (payload.question or "").strip()

    if not repo_id or not question:
        raise HTTPException(
            status_code=400,
            detail="Les champs 'repo_id' et 'question' sont obligatoires et non vides.",
        )

    repo_dir = _resolve_existing_repo_dir(repo_id, owner)

    conv = storage.create_conversation(
        repo_id=repo_id,
        question=question,
        owner_id=owner,
        status="running",
    )

    try:
        resultat = repondre(repo_id, question, repo_dir_override=repo_dir)
    except Exception:
        logger.exception("Erreur lors de l'appel à repondre() pour repo_id=%s", repo_id)
        err_msg = "Une erreur interne est survenue lors de l'exécution de l'agent."
        storage.update_conversation(conv["id"], status="failed", error_message=err_msg)
        raise HTTPException(status_code=500, detail=err_msg)

    if not isinstance(resultat, dict):
        err_msg = "Réponse invalide retournée par l'agent."
        storage.update_conversation(conv["id"], status="failed", error_message=err_msg)
        raise HTTPException(status_code=500, detail=err_msg)

    if resultat.get("status") == "not_found":
        storage.update_conversation(conv["id"], status="failed", error_message="Projet introuvable.")
        raise HTTPException(status_code=404, detail=f"Projet '{repo_id}' introuvable sur le serveur.")

    sources = _normalize_sources(resultat.get("sources"))
    reponse_txt = str(resultat.get("reponse", ""))
    outil = str(resultat.get("outil", "chercher_code"))
    journal = resultat.get("journal") if isinstance(resultat.get("journal"), list) else []
    preuves = resultat.get("preuves") if isinstance(resultat.get("preuves"), list) else []

    storage.update_conversation(
        conv["id"],
        status="completed",
        reponse=reponse_txt,
        sources=sources,
        outil=outil,
    )

    return {
        "conversation_id": conv["id"],
        "reponse": reponse_txt,
        "sources": sources,
        "outil": outil,
        "journal": journal,
        "preuves": preuves,
    }


@app.post("/chat/async")
def chat_async(
    payload: ChatRequest,
    x_owner_id: str | None = Header(default=None),
) -> dict[str, Any]:
    """Démarre une question en arrière-plan persistée (avec déduplication des jobs actifs)."""
    owner = storage.normalize_owner_id(x_owner_id)
    repo_id = (payload.repo_id or "").strip()
    question = (payload.question or "").strip()

    if not repo_id or not question:
        raise HTTPException(
            status_code=400,
            detail="Les champs 'repo_id' et 'question' sont obligatoires et non vides.",
        )

    repo_dir = _resolve_existing_repo_dir(repo_id, owner)

    req_key = storage.compute_request_key(repo_id, "chat", question)
    existing_job = storage.find_active_job_by_key(req_key, owner_id=owner)
    if existing_job:
        payload_job = existing_job.get("payload") or {}
        return {
            "job_id": existing_job["id"],
            "conversation_id": payload_job.get("conversation_id"),
            "status": existing_job["status"],
            "deduplicated": True,
        }

    job = storage.create_job(
        repo_id=repo_id,
        job_type="chat",
        owner_id=owner,
        request_key=req_key,
        status="pending",
        progress_step="En attente…",
        payload={"question": question, "journal": []},
    )
    conv = storage.create_conversation(
        repo_id=repo_id,
        question=question,
        owner_id=owner,
        status="pending",
        job_id=job["id"],
    )
    # Met à jour le payload du job pour lier conversation_id (utile après actualisation)
    storage.update_job(
        job["id"],
        status="pending",
        progress_step="En attente…",
        payload={"question": question, "conversation_id": conv["id"], "journal": []},
    )

    thread = threading.Thread(
        target=_run_chat_worker,
        args=(job["id"], conv["id"], repo_id, question, owner, repo_dir),
        daemon=True,
    )
    thread.start()

    return {
        "job_id": job["id"],
        "conversation_id": conv["id"],
        "conversation": conv,
        "status": "pending",
        "deduplicated": False,
    }


@app.post("/repo/{repo_id}/analyses/async")
def start_analysis_async(
    repo_id: str,
    payload: AnalysisRequest,
    x_owner_id: str | None = Header(default=None),
) -> dict[str, Any]:
    """Lance une analyse d'onglet persistée en arrière-plan (avec déduplication)."""
    owner = storage.normalize_owner_id(x_owner_id)
    repo_dir = _resolve_existing_repo_dir(repo_id, owner)

    analysis_type = payload.analysis_type.strip()
    if analysis_type not in ALLOWED_ANALYSIS_TYPES:
        raise HTTPException(
            status_code=400,
            detail=f"Type d'analyse invalide. Valeurs autorisées : {', '.join(sorted(ALLOWED_ANALYSIS_TYPES))}.",
        )

    target = (payload.target or "").strip() or None
    prompt = _build_analysis_prompt(analysis_type, target, payload.question)
    if not prompt:
        raise HTTPException(status_code=400, detail="Cible ou question d'analyse manquante.")

    req_key = storage.compute_request_key(repo_id, f"analysis:{analysis_type}", prompt)
    existing_job = storage.find_active_job_by_key(req_key, owner_id=owner)
    if existing_job:
        payload_job = existing_job.get("payload") or {}
        return {
            "job_id": existing_job["id"],
            "analysis_id": payload_job.get("analysis_id"),
            "analysis_type": analysis_type,
            "status": existing_job["status"],
            "deduplicated": True,
        }

    job = storage.create_job(
        repo_id=repo_id,
        job_type="analysis",
        owner_id=owner,
        request_key=req_key,
        status="pending",
        progress_step="En attente…",
        payload={"analysis_type": analysis_type, "target": target, "question": prompt},
    )
    analysis = storage.create_analysis(
        repo_id=repo_id,
        analysis_type=analysis_type,
        owner_id=owner,
        target=target,
        question=prompt,
        job_id=job["id"],
        status="pending",
    )
    storage.update_job(
        job["id"],
        status="pending",
        progress_step="En attente…",
        payload={
            "analysis_type": analysis_type,
            "target": target,
            "question": prompt,
            "analysis_id": analysis["id"],
        },
    )

    thread = threading.Thread(
        target=_run_analysis_worker,
        args=(job["id"], analysis["id"], repo_id, analysis_type, prompt, repo_dir),
        daemon=True,
    )
    thread.start()

    return {
        "job_id": job["id"],
        "analysis_id": analysis["id"],
        "analysis": analysis,
        "analysis_type": analysis_type,
        "status": "pending",
        "deduplicated": False,
    }


@app.post("/repo/{repo_id}/tests/suggest")
def suggest_repo_tests(
    repo_id: str,
    file: str | None = Query(
        default=None,
        description="Chemin relatif optionnel d'un fichier spécifique ; omis = tout le projet.",
    ),
    x_owner_id: str | None = Header(default=None),
) -> dict[str, Any]:
    """Retourne un plan de tests réel pour tout le projet (ou un fichier ciblé) et le persiste."""
    owner = storage.normalize_owner_id(x_owner_id)
    _assert_repo_accessible(repo_id, owner)

    project = storage.get_project(repo_id, owner_id=owner)
    repo_dir = Path(f"demo-repo-{repo_id}").resolve()
    tree_file = (DOSSIER_INDEX / f"{repo_id}_tree.json").resolve()
    if not project and not repo_dir.is_dir() and not tree_file.is_file():
        raise HTTPException(
            status_code=404,
            detail=f"Projet '{repo_id}' introuvable sur le serveur.",
        )

    cible = (file or "").strip()
    if cible:
        res_fichier = suggerer_tests(repo_id, cible)
        resultat = {
            "tests_existants": res_fichier.get("tests_existants", []),
            "zones_a_tester": res_fichier.get("zones_a_tester", []),
            "suggestions_globales": res_fichier.get("suggestions", []),
            "nb_fichiers_analyses": 1,
        }
    else:
        resultat = suggerer_tests_projet(repo_id)

    # Persiste le résultat dans SQLite (sans casser le format de retour attendu)
    lignes_md = [
        f"**Plan de tests suggéré pour `{cible or repo_id}`**",
        "",
        f"**Tests existants détectés ({len(resultat['tests_existants'])}) :** "
        + (
            ", ".join(f"`{t}`" for t in resultat["tests_existants"][:8])
            if resultat["tests_existants"]
            else "aucun fichier de test trouvé."
        ),
    ]
    if resultat["zones_a_tester"]:
        lignes_md.extend(["", "**Zones à tester :**"])
        for z in resultat["zones_a_tester"][:12]:
            lignes_md.append(f"- `{z['file']}:{z['start_line']}` — {z['raison']}")
    if resultat["suggestions_globales"]:
        lignes_md.extend(["", "**Suggestions :**"])
        for s in resultat["suggestions_globales"][:12]:
            lignes_md.append(f"- {s}")

    try:
        analysis = storage.create_analysis(
            repo_id=repo_id,
            analysis_type="tests",
            owner_id=owner,
            target=cible or None,
            question="Suggérer des tests pour tout le projet" if not cible else f"Suggérer des tests pour {cible}",
            status="running",
        )
        storage.update_analysis(
            analysis["id"],
            status="completed",
            response_text="\n".join(lignes_md),
            sources=[
                {
                    "file": str(z.get("file", "")),
                    "start_line": int(z.get("start_line", 1)),
                    "end_line": int(z.get("end_line", 1)),
                }
                for z in resultat["zones_a_tester"][:12]
                if isinstance(z, dict) and z.get("file")
            ],
            result=resultat,
        )
    except Exception:
        # Ne bloque pas la réponse si la persistance secondaire rencontre une erreur
        pass

    return {
        "repo_id": repo_id,
        **resultat,
    }


def _run_tests_worker(
    job_id: str,
    run_id: str,
    repo_id: str,
    repo_dir: Path,
    project_name: str,
    preferred_runner: str | None,
    mode: str,
    timeout_seconds: int,
    allow_cache: bool,
    use_ai_interpretation: bool | None,
) -> None:
    """Exécute réellement les tests en arrière-plan et persiste résultats, timings et interprétation Groq."""
    def _on_progress(step_label: str, in_progress: int, elapsed_ms: int) -> None:
        storage.update_job(
            job_id,
            status="running",
            progress_step=step_label,
            payload={
                "runner": preferred_runner,
                "mode": mode,
                "run_id": run_id,
                "in_progress": in_progress,
                "elapsed_ms": elapsed_ms,
            },
        )

    storage.update_job(
        job_id,
        status="running",
        progress_step=f"Initialisation du mode {mode}…",
        payload={"runner": preferred_runner, "mode": mode, "run_id": run_id, "in_progress": 0, "elapsed_ms": 0},
    )
    storage.update_test_run(run_id, status="running", runner=preferred_runner)

    try:
        outcome = run_project_tests(
            repo_id=repo_id,
            repo_dir=repo_dir,
            project_name=project_name,
            preferred_runner=preferred_runner,
            mode=mode,
            timeout_seconds=timeout_seconds,
            allow_cache=allow_cache,
            use_ai_interpretation=use_ai_interpretation,
            on_progress=_on_progress,
            run_id=run_id,
        )
        inspection = outcome["inspection"]
        execution = outcome["execution"]
        ai_interp = outcome["ai_interpretation"]
        metrics = execution.get("metrics") or {}
        exec_plan = inspection.get("execution_plan") or {}
        exec_status = str(execution.get("status", "execution_error"))
        skipped_total = int(metrics.get("skipped") or 0) + int(execution.get("skipped_by_mode") or 0)

        saved_run = storage.update_test_run(
            run_id,
            status=exec_status,
            sandbox_mode=execution.get("sandbox_mode"),
            runner=exec_plan.get("runner") or preferred_runner,
            docker_image=execution.get("docker_image"),
            command=execution.get("command") or [],
            exit_code=execution.get("exit_code"),
            duration_ms=int((execution.get("timings_ms") or {}).get("total_ms") or execution.get("duration_ms") or 0),
            discovered=metrics.get("discovered"),
            passed=int(metrics.get("passed") or 0),
            failed=int(metrics.get("failed") or 0),
            skipped=skipped_total,
            errors=int(metrics.get("errors") or 0),
            stdout=str(execution.get("stdout") or ""),
            stderr=str(execution.get("stderr") or ""),
            error_message=execution.get("error_message"),
            inspection=inspection,
            execution=execution,
            ai_interpretation=ai_interp,
        )
        job_status = "completed" if exec_status in {"passed", "failed", "no_tests"} else "failed"
        storage.update_job(
            job_id,
            status=job_status,
            progress_step="Terminé" if job_status == "completed" else (execution.get("error_message") or "Échec"),
            payload={"runner": preferred_runner, "mode": mode, "run_id": run_id, "in_progress": 0},
            result={"run_id": run_id, "test_run": saved_run},
            error_message=None if job_status == "completed" else execution.get("error_message"),
        )
    except Exception:
        logger.exception("Erreur dans _run_tests_worker pour run_id=%s repo_id=%s", run_id, repo_id)
        err_msg = "Une erreur interne est survenue pendant l'exécution des tests."
        storage.update_test_run(run_id, status="execution_error", error_message=err_msg)
        storage.update_job(job_id, status="failed", progress_step="Échec", error_message=err_msg)


@app.get("/repo/{repo_id}/tests/inspect")
def inspect_repo_tests(
    repo_id: str,
    x_owner_id: str | None = Header(default=None),
) -> dict[str, Any]:
    """Inspecte un projet : langages, frameworks, configs, dépendances, tests découverts et statut Docker."""
    owner = storage.normalize_owner_id(x_owner_id)
    _assert_repo_accessible(repo_id, owner)

    project = storage.get_project(repo_id, owner_id=owner)
    repo_dir = storage.resolve_repo_dir(repo_id)
    if not project and not repo_dir.is_dir():
        raise HTTPException(status_code=404, detail=f"Projet '{repo_id}' introuvable sur le serveur.")

    gen_dir = get_generated_tests_dir(repo_id)
    inspection = inspect_project(
        repo_id=repo_id,
        repo_dir=repo_dir,
        project_name=project["nom"] if project else repo_id,
        generated_dir=gen_dir if gen_dir.is_dir() else None,
    )
    docker_status = check_docker_status()
    return {
        "inspection": inspection.to_dict(),
        "docker": docker_status,
        "local_runner_enabled": os.getenv("GENIUS_ALLOW_UNSAFE_LOCAL_RUNNER", "").strip() == "1",
    }


@app.post("/repo/{repo_id}/tests/run")
def start_repo_tests_run(
    repo_id: str,
    payload: RunTestsRequest | None = None,
    x_owner_id: str | None = Header(default=None),
) -> dict[str, Any]:
    """Démarre une session asynchrone d'exécution réelle des tests (isolée + dédupliquée)."""
    owner = storage.normalize_owner_id(x_owner_id)
    _assert_repo_accessible(repo_id, owner)

    project = storage.get_project(repo_id, owner_id=owner)
    repo_dir = storage.resolve_repo_dir(repo_id)
    if not project and not repo_dir.is_dir():
        raise HTTPException(status_code=404, detail=f"Projet '{repo_id}' introuvable sur le serveur.")

    opts = payload or RunTestsRequest()
    preferred_runner = (opts.runner or "").strip() or None
    mode = normalize_execution_mode(opts.mode)
    default_timeout = DEFAULT_TIMEOUT_BY_MODE.get(mode, 30)
    bounded_timeout = max(1, min(int(opts.timeout_seconds if opts.timeout_seconds is not None else default_timeout), 120))

    req_key = storage.compute_request_key(repo_id, f"test_run:{mode}", preferred_runner or "auto")
    existing_job = storage.find_active_job_by_key(req_key, owner_id=owner)
    if existing_job:
        jpayload = existing_job.get("payload") or {}
        return {
            "job_id": existing_job["id"],
            "run_id": jpayload.get("run_id"),
            "status": existing_job["status"],
            "mode": mode,
            "deduplicated": True,
        }

    job = storage.create_job(
        repo_id=repo_id,
        job_type="test_run",
        owner_id=owner,
        request_key=req_key,
        status="pending",
        progress_step=f"Préparation de l'environnement isolé ({mode})…",
        payload={"runner": preferred_runner, "mode": mode, "in_progress": 0, "elapsed_ms": 0},
    )
    run = storage.create_test_run(
        repo_id=repo_id,
        owner_id=owner,
        job_id=job["id"],
        runner=preferred_runner,
        status="pending",
    )
    storage.update_job(
        job["id"],
        status="pending",
        progress_step=f"Préparation de l'environnement isolé ({mode})…",
        payload={"runner": preferred_runner, "mode": mode, "run_id": run["id"], "in_progress": 0, "elapsed_ms": 0},
    )

    project_name = project["nom"] if project else repo_id
    thread = threading.Thread(
        target=_run_tests_worker,
        args=(
            job["id"],
            run["id"],
            repo_id,
            repo_dir,
            project_name,
            preferred_runner,
            mode,
            bounded_timeout,
            bool(opts.allow_cache),
            opts.use_ai_interpretation,
        ),
        daemon=True,
    )
    thread.start()

    return {
        "job_id": job["id"],
        "run_id": run["id"],
        "test_run": run,
        "status": "pending",
        "mode": mode,
        "deduplicated": False,
    }


@app.get("/repo/{repo_id}/tests/runs")
def get_repo_test_runs(
    repo_id: str,
    x_owner_id: str | None = Header(default=None),
) -> dict[str, Any]:
    """Retourne l'historique persisté des exécutions de tests pour ce projet."""
    owner = storage.normalize_owner_id(x_owner_id)
    _assert_repo_accessible(repo_id, owner)
    runs = storage.list_test_runs(repo_id, owner_id=owner)
    return {"repo_id": repo_id, "runs": runs, "count": len(runs)}


@app.get("/tests/runs/{run_id}")
def get_single_test_run(
    run_id: str,
    x_owner_id: str | None = Header(default=None),
) -> dict[str, Any]:
    """Retourne le détail complet d'une session d'exécution réelle des tests."""
    owner = storage.normalize_owner_id(x_owner_id)
    run = storage.get_test_run(run_id, owner_id=owner)
    if not run:
        raise HTTPException(status_code=404, detail=f"Session de test '{run_id}' introuvable.")
    return {"test_run": run}


@app.post("/repo/{repo_id}/tests/generate")
def generate_repo_tests(
    repo_id: str,
    payload: GenerateTestsRequest,
    x_owner_id: str | None = Header(default=None),
) -> dict[str, Any]:
    """Propose des tests unitaires (confirmed=false) ou les sauvegarde après accord explicite (confirmed=true)."""
    owner = storage.normalize_owner_id(x_owner_id)
    _assert_repo_accessible(repo_id, owner)

    project = storage.get_project(repo_id, owner_id=owner)
    repo_dir = storage.resolve_repo_dir(repo_id)
    if not project and not repo_dir.is_dir():
        raise HTTPException(status_code=404, detail=f"Projet '{repo_id}' introuvable sur le serveur.")

    if not payload.confirmed:
        inspection = inspect_project(
            repo_id=repo_id,
            repo_dir=repo_dir,
            project_name=project["nom"] if project else repo_id,
        )
        proposal = propose_unit_tests(repo_dir, inspection)
        return {
            "confirmed": False,
            "proposal": proposal,
            "saved_files": [],
        }

    if not payload.files:
        raise HTTPException(status_code=400, detail="Aucun fichier de test approuvé à enregistrer.")

    try:
        saved_files = save_generated_tests(repo_id, payload.files)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return {
        "confirmed": True,
        "saved_files": saved_files,
        "note": "Tests enregistrés dans un dossier isolé (indexes/generated_tests) sans modifier le projet original.",
    }


@app.get("/jobs/{job_id}")
def get_job_status(
    job_id: str,
    x_owner_id: str | None = Header(default=None),
) -> dict[str, Any]:
    """Retourne l'état persisté d'un job (pending, running, completed, failed, interrupted)."""
    owner = storage.normalize_owner_id(x_owner_id)
    job = storage.get_job(job_id, owner_id=owner)
    if not job:
        raise HTTPException(status_code=404, detail=f"Traitement '{job_id}' introuvable.")
    return {"job": job}


@app.delete("/repo/{repo_id}/conversations")
def clear_repo_conversations(
    repo_id: str,
    x_owner_id: str | None = Header(default=None),
) -> dict[str, Any]:
    """Supprime toutes les conversations d'un projet côté serveur."""
    owner = storage.normalize_owner_id(x_owner_id)
    _assert_repo_accessible(repo_id, owner)
    deleted_count = storage.clear_conversations(repo_id, owner_id=owner)
    return {"deleted_count": deleted_count, "repo_id": repo_id}


@app.delete("/repo/{repo_id}/conversations/{conversation_id}")
def delete_single_conversation(
    repo_id: str,
    conversation_id: str,
    x_owner_id: str | None = Header(default=None),
) -> dict[str, Any]:
    """Supprime un seul échange de conversation côté serveur."""
    owner = storage.normalize_owner_id(x_owner_id)
    _assert_repo_accessible(repo_id, owner)
    deleted = storage.delete_conversation(repo_id, conversation_id, owner_id=owner)
    if not deleted:
        raise HTTPException(status_code=404, detail="Conversation introuvable.")
    return {"deleted": True, "conversation": deleted}


@app.post("/repo/{repo_id}/conversations/restore")
def restore_conversation(
    repo_id: str,
    payload: RestoreConversationRequest,
    x_owner_id: str | None = Header(default=None),
) -> dict[str, Any]:
    """Restaure un échange récemment supprimé (action 'Annuler')."""
    owner = storage.normalize_owner_id(x_owner_id)
    _assert_repo_accessible(repo_id, owner)

    conv = storage.create_conversation(
        repo_id=repo_id,
        conversation_id=payload.id,
        question=payload.question,
        owner_id=owner,
        reponse=payload.reponse,
        sources=payload.sources,
        outil=payload.outil,
        status=payload.status,
        error_message=payload.error_message,
        created_at=payload.created_at,
    )
    return {"restored": True, "conversation": conv}


@app.get("/repo/{repo_id}/file", response_class=PlainTextResponse)
def get_repo_file(
    repo_id: str,
    path: str = Query(..., description="Chemin relatif du fichier dans demo-repo/"),
    x_owner_id: str | None = Header(default=None),
) -> PlainTextResponse:
    """Retourne le contenu texte du fichier demo-repo/{path}."""
    owner = storage.normalize_owner_id(x_owner_id)
    _assert_repo_accessible(repo_id, owner)

    if owner != storage.DEFAULT_OWNER_ID:
        if not storage.get_project(repo_id, owner_id=owner):
            raise HTTPException(status_code=403, detail="Accès refusé à ce projet.")
    chemin_relatif = path.strip()
    if not chemin_relatif:
        raise HTTPException(
            status_code=400,
            detail="Le paramètre 'path' est obligatoire.",
        )

    parties = Path(chemin_relatif.replace("\\", "/")).parts
    if ".." in parties:
        raise HTTPException(
            status_code=400,
            detail="Chemin de fichier invalide (accès hors de demo-repo interdit).",
        )

    if is_sensitive_env_file(chemin_relatif):
        raise HTTPException(
            status_code=403,
            detail="Accès interdit aux fichiers d'environnement sensibles.",
        )

    racine_demo = _resolve_existing_repo_dir(repo_id, owner)
    chemin_fichier = (racine_demo / chemin_relatif).resolve()
    if not chemin_fichier.is_relative_to(racine_demo):
        raise HTTPException(
            status_code=400,
            detail="Chemin de fichier invalide (accès hors de demo-repo interdit).",
        )

    if not chemin_fichier.is_file():
        raise HTTPException(
            status_code=404,
            detail=f"Fichier introuvable dans demo-repo : '{chemin_relatif}'.",
        )

    try:
        contenu = chemin_fichier.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        logger.exception("Impossible de lire le fichier repo_id=%s path=%s", repo_id, chemin_relatif)
        raise HTTPException(
            status_code=500,
            detail="Impossible de lire le fichier demandé.",
        )

    return PlainTextResponse(content=contenu, media_type="text/plain; charset=utf-8")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("interface.api:app", host="127.0.0.1", port=8000, reload=True)
