"""Outil de recherche sémantique dans le code indexé d'un dépôt."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import chromadb
from sentence_transformers import SentenceTransformer

REGEX_REPO_ID = re.compile(r"^[A-Za-z0-9_-]+$")


def _est_fichier_env_sensible(fichier: str) -> bool:
    """Retourne True pour .env et .env.* sauf .env.example."""
    nom = Path(fichier.replace("\\", "/")).name.lower()
    if nom == ".env.example":
        return False
    return nom == ".env" or nom.startswith(".env.")


def _est_fichier_ignore(fichier: str) -> bool:
    """Vérifie les exclusions même si le ZIP contient un dossier racine."""
    norm = fichier.replace("\\", "/").lstrip("./")
    if _est_fichier_env_sensible(norm):
        return True

    candidats = [norm]
    if "/" in norm:
        candidats.append(norm.split("/", 1)[1])

    for cand in candidats:
        if cand in IGNORE_FILES or cand.startswith(IGNORE_PREFIXES):
            return True
    return False

# Nom du modèle local utilisé pour calculer les embeddings (aucune clé API requise)
MODELE_EMBEDDING = "all-MiniLM-L6-v2"

# Dossier racine contenant les index ChromaDB (un sous-dossier par dépôt)
DOSSIER_INDEX = Path("indexes")

# Nom de la collection ChromaDB contenant les chunks de code
NOM_COLLECTION = "code"

# Fichiers ignorés lors de la recherche (config, méta ou points d'entrée générés)
IGNORE_FILES = {
    ".gitignore",
    ".env.example",
    ".gitattributes",
    ".editorconfig",
    "README.md",
    "composer.json",
    "composer.lock",
    "package.json",
    "public/index.php",
    "public/robots.txt",
    "public/.htaccess",
}

# Préfixes de dossiers ignorés lors de la recherche
IGNORE_PREFIXES = ("storage/", "config/", "bootstrap/")

# Cache global pour ne charger le modèle d'embedding qu'une seule fois
_MODELE_CACHE: SentenceTransformer | None = None


def _obtenir_modele() -> SentenceTransformer:
    """Charge le modèle sentence-transformers ou retourne l'instance en cache."""
    global _MODELE_CACHE
    if _MODELE_CACHE is None:
        _MODELE_CACHE = SentenceTransformer(MODELE_EMBEDDING)
    return _MODELE_CACHE


def chercher_code(repo_id: str, query: str, k: int = 5) -> list[dict]:
    """Recherche les `k` chunks de code les plus proches sémantiquement de `query`.

    Args:
        repo_id: Identifiant du dépôt indexé dans `indexes/{repo_id}`.
        query: Requête en langage naturel ou fragment de code à rechercher.
        k: Nombre maximal de résultats à retourner (5 par défaut).

    Returns:
        Liste de dictionnaires contenant les clés `file`, `start_line`,
        `end_line` et `content`. Retourne `[]` si le dépôt n'est pas indexé,
        si la collection est absente/vide ou si les paramètres sont invalides.
    """
    # Vérifie la validité des entrées de base (et rejette tout repo_id hors [A-Za-z0-9_-]+)
    if (
        not repo_id
        or not REGEX_REPO_ID.fullmatch(repo_id)
        or not query
        or not query.strip()
        or k <= 0
    ):
        return []

    # Empêche toute sortie du dossier indexes/ via repo_id
    chemin_racine = DOSSIER_INDEX.resolve()
    chemin_depot = (DOSSIER_INDEX / repo_id).resolve()
    if chemin_depot.parent != chemin_racine or not chemin_depot.is_dir():
        return []

    # Ouvre la base ChromaDB locale du dépôt et récupère la collection "code"
    client = chromadb.PersistentClient(path=str(chemin_depot))
    try:
        collection = client.get_collection(name=NOM_COLLECTION)
    except Exception:
        # La collection n'existe pas encore pour ce dépôt
        return []

    # Vérifie que la collection n'est pas vide et élargit la fenêtre pour compenser les fichiers filtrés
    total_chunks = collection.count()
    if total_chunks == 0:
        return [] 
    n_results = min(total_chunks, max(k * 10, 50))

    # Calcule l'embedding de la requête avec le modèle en cache
    modele = _obtenir_modele()
    vecteur = modele.encode(query)
    embedding_query = vecteur.tolist() if hasattr(vecteur, "tolist") else list(vecteur)

    # Recherche vectorielle des chunks les plus proches
    resultats = collection.query(
        query_embeddings=[embedding_query],
        n_results=n_results,
        include=["documents", "metadatas"],
    )

    documents = (resultats.get("documents") or [[]])[0]
    metadatas: list[dict[str, Any] | None] = (resultats.get("metadatas") or [[]])[0]

    # Formate chaque chunk selon le contrat attendu par l'agent en filtrant les fichiers ignorés
    chunks: list[dict] = []
    for contenu, meta in zip(documents, metadatas):
        infos = meta or {}
        fichier = str(infos.get("file", "")).replace("\\", "/")

        if _est_fichier_ignore(fichier):
            continue

        chunks.append(
            {
                "file": fichier,
                "start_line": infos.get("start_line", 0),
                "end_line": infos.get("end_line", 0),
                "content": contenu,
            }
        )
        if len(chunks) >= k:
            break

    return chunks
