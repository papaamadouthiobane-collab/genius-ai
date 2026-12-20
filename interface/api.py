"""API FastAPI faisant le pont entre l'agent GENIUS AI et l'interface Next.js."""

from __future__ import annotations

import io
import json
import os
import shutil
import time
import zipfile
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel

from agent.orchestrator import repondre
from indexer.indexer import index_repo

# Charge les variables d'environnement depuis .env (notamment GROQ_API_KEY)
load_dotenv()

# Vérifie la présence de GROQ_API_KEY sans jamais stocker ni exposer de clé
_ = os.getenv("GROQ_API_KEY", "")

# Dossiers de référence pour les index et le dépôt de démonstration
DOSSIER_INDEX = Path("indexes")
DOSSIER_DEMO_REPO = Path("demo-repo")

# Taille maximale autorisée pour l'upload d'une archive ZIP (50 Mo)
MAX_UPLOAD_BYTES = 50 * 1024 * 1024

# Initialisation de l'application FastAPI
app = FastAPI(
    title="GENIUS AI API",
    description="API de pont entre l'agent IA GENIUS AI et l'interface Next.js.",
)

# Autorise les requêtes cross-origin depuis le frontend Next.js local
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ChatRequest(BaseModel):
    """Corps de requête JSON pour l'endpoint POST /chat."""

    # Champs optionnels ici pour renvoyer un HTTP 400 explicite (au lieu de 422) si absents ou vides
    repo_id: str | None = None
    question: str | None = None


@app.get("/health")
def health() -> dict[str, str]:
    """Vérifie que l'API est démarrée et opérationnelle."""
    return {"status": "ok"}


@app.post("/repo/upload")
async def upload_repo(file: UploadFile = File(...)) -> dict[str, Any]:
    """Reçoit une archive ZIP, l'extrait dans demo-repo-{repo_id}/ et l'indexe."""
    contenu = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(contenu) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail="Le fichier ZIP dépasse la limite autorisée de 50 Mo.",
        )

    if not contenu or not zipfile.is_zipfile(io.BytesIO(contenu)):
        raise HTTPException(
            status_code=400,
            detail="Le fichier envoyé n'est pas une archive ZIP valide.",
        )

    repo_id = f"repo_{int(time.time())}"
    dossier_extraction = Path(f"demo-repo-{repo_id}").resolve()
    if dossier_extraction.exists():
        repo_id = f"repo_{int(time.time() * 1000)}"
        dossier_extraction = Path(f"demo-repo-{repo_id}").resolve()

    try:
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
    except HTTPException:
        shutil.rmtree(dossier_extraction, ignore_errors=True)
        raise
    except (zipfile.BadZipFile, OSError) as exc:
        shutil.rmtree(dossier_extraction, ignore_errors=True)
        raise HTTPException(
            status_code=400,
            detail=f"Impossible d'extraire l'archive ZIP : {exc}",
        ) from exc

    try:
        tree = index_repo(str(dossier_extraction), repo_id)
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Erreur lors de l'indexation du dépôt : {exc}",
        ) from exc

    return {
        "repo_id": repo_id,
        "nb_fichiers": len(tree["files"]),
        "nb_chunks": tree["nb_chunks"],
    }


@app.get("/repo/{repo_id}/tree")
def get_repo_tree(repo_id: str) -> dict[str, Any]:
    """Retourne le contenu JSON de indexes/{repo_id}_tree.json."""
    if not repo_id or not repo_id.strip():
        raise HTTPException(
            status_code=400,
            detail="Le paramètre 'repo_id' est obligatoire.",
        )

    # Protection contre les traversées de répertoire via repo_id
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
    except json.JSONDecodeError as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Le fichier d'arborescence pour '{repo_id}' contient un JSON invalide.",
        ) from exc
    except OSError as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Impossible de lire l'arborescence du dépôt '{repo_id}' : {exc}",
        ) from exc

    return donnees


@app.post("/chat")
def chat(payload: ChatRequest) -> dict[str, Any]:
    """Transmet la question à l'orchestrateur et retourne sa réponse avec les sources."""
    repo_id = (payload.repo_id or "").strip()
    question = (payload.question or "").strip()

    if not repo_id or not question:
        raise HTTPException(
            status_code=400,
            detail="Les champs 'repo_id' et 'question' sont obligatoires et non vides.",
        )

    try:
        resultat = repondre(repo_id, question)
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Erreur lors de l'exécution de l'agent : {exc}",
        ) from exc

    if not isinstance(resultat, dict):
        raise HTTPException(
            status_code=500,
            detail="Réponse invalide retournée par l'agent.",
        )

    # Formate chaque source selon le contrat attendu par le frontend
    sources_brutes = resultat.get("sources") or []
    sources: list[dict[str, Any]] = [
        {
            "file": str(src.get("file", "")),
            "start_line": int(src.get("start_line", 0)),
            "end_line": int(src.get("end_line", 0)),
        }
        for src in sources_brutes
        if isinstance(src, dict)
    ]

    return {
        "reponse": str(resultat.get("reponse", "")),
        "sources": sources,
        "outil": str(resultat.get("outil", "chercher_code")),
    }


@app.get("/repo/{repo_id}/file", response_class=PlainTextResponse)
def get_repo_file(
    repo_id: str,
    path: str = Query(..., description="Chemin relatif du fichier dans demo-repo/"),
) -> PlainTextResponse:
    """Retourne le contenu texte du fichier demo-repo/{path}."""
    chemin_relatif = path.strip()
    if not chemin_relatif:
        raise HTTPException(
            status_code=400,
            detail="Le paramètre 'path' est obligatoire.",
        )

    # Utilise demo-repo-{repo_id}/ pour un dépôt uploadé, sinon demo-repo/ par défaut
    dossier_upload = Path(f"demo-repo-{repo_id}")
    racine_demo = (
        dossier_upload.resolve()
        if dossier_upload.is_dir()
        else DOSSIER_DEMO_REPO.resolve()
    )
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
    except OSError as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Impossible de lire le fichier '{chemin_relatif}' : {exc}",
        ) from exc

    return PlainTextResponse(content=contenu, media_type="text/plain; charset=utf-8")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("interface.api:app", host="0.0.0.0", port=8000, reload=True)
