"""Outil de recherche sémantique dans le code indexé d'un dépôt."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import chromadb
from sentence_transformers import SentenceTransformer

# Nom du modèle local utilisé pour calculer les embeddings (aucune clé API requise)
MODELE_EMBEDDING = "all-MiniLM-L6-v2"

# Dossier racine contenant les index ChromaDB (un sous-dossier par dépôt)
DOSSIER_INDEX = Path("indexes")

# Nom de la collection ChromaDB contenant les chunks de code
NOM_COLLECTION = "code"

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
    # Vérifie la validité des entrées de base
    if not repo_id or not query or not query.strip() or k <= 0:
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

    # Évite de demander plus de résultats que de chunks présents dans l'index
    total_chunks = collection.count()
    if total_chunks == 0:
        return []
    n_results = min(k, total_chunks)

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

    # Formate chaque chunk selon le contrat attendu par l'agent
    chunks: list[dict] = []
    for contenu, meta in zip(documents, metadatas):
        infos = meta or {}
        chunks.append(
            {
                "file": infos.get("file", ""),
                "start_line": infos.get("start_line", 0),
                "end_line": infos.get("end_line", 0),
                "content": contenu,
            }
        )

    return chunks
