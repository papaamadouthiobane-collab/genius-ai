"""Indexation d'un dépôt de code : découpage en blocs, embeddings locaux et stockage ChromaDB."""

from __future__ import annotations

import json
import os
from pathlib import Path

import chromadb
from sentence_transformers import SentenceTransformer

# Dossiers ignorés lors du parcours du dépôt
IGNORED_DIRS: set[str] = {
    "node_modules",
    "vendor",
    ".git",
    "venv",
    "__pycache__",
    "dist",
    "build",
}

# Extensions (et suffixes composés comme .min.js) ignorées
IGNORED_EXTENSIONS: tuple[str, ...] = (
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".pdf",
    ".zip",
    ".lock",
    ".min.js",
)

MODEL_NAME: str = "all-MiniLM-L6-v2"

# Cache global pour ne charger le modèle d'embeddings qu'une seule fois
_MODEL: SentenceTransformer | None = None


def _get_model() -> SentenceTransformer:
    """Charge le modèle sentence-transformers une seule fois et le met en cache."""
    global _MODEL
    if _MODEL is None:
        _MODEL = SentenceTransformer(MODEL_NAME)
    return _MODEL


def list_files(repo_path: str) -> list[str]:
    """Parcourt récursivement le dépôt et retourne la liste triée des chemins relatifs retenus."""
    root = Path(repo_path)
    files: list[str] = []

    for current_dir, dirnames, filenames in os.walk(root):
        # Modifie dirnames en place pour éviter de descendre dans les dossiers ignorés
        dirnames[:] = [d for d in dirnames if d not in IGNORED_DIRS]

        for filename in filenames:
            # Vérification par suffixe pour gérer correctement les extensions composées (.min.js)
            if filename.lower().endswith(IGNORED_EXTENSIONS):
                continue

            full_path = Path(current_dir) / filename
            rel_path = full_path.relative_to(root).as_posix()
            files.append(rel_path)

    return sorted(files)


def chunk_file(path: str, rel: str, max_lines: int = 60) -> list[dict]:
    """Lit un fichier texte et le découpe en blocs non vides de max_lines lignes."""
    try:
        with open(path, "r", encoding="utf-8", errors="ignore") as f:
            lines = f.read().splitlines()
    except OSError:
        # Si le fichier est illisible (droits, suppression, etc.), on l'ignore
        return []

    chunks: list[dict] = []
    for i in range(0, len(lines), max_lines):
        block_lines = lines[i : i + max_lines]
        content = "\n".join(block_lines)

        # Ignore les blocs vides ou ne contenant que des espaces
        if not content.strip():
            continue

        start_line = i + 1
        end_line = i + len(block_lines)
        chunks.append(
            {
                "file": rel,
                "start_line": start_line,
                "end_line": end_line,
                "content": content,
            }
        )

    return chunks


def index_repo(repo_path: str, repo_id: str) -> dict:
    """Indexe un dépôt dans ChromaDB et écrit son arborescence JSON dans indexes/."""
    files = list_files(repo_path)
    all_chunks: list[dict] = []

    for rel in files:
        full_path = os.path.join(repo_path, rel)
        all_chunks.extend(chunk_file(full_path, rel))

    index_dir = Path("indexes") / repo_id
    index_dir.mkdir(parents=True, exist_ok=True)

    client = chromadb.PersistentClient(path=f"indexes/{repo_id}")
    collection = client.get_or_create_collection(name="code")

    if all_chunks:
        model = _get_model()
        documents = [
            f"Fichier: {chunk['file']}\n{chunk['content']}"
            for chunk in all_chunks
        ]
        embeddings = model.encode(documents, convert_to_numpy=True).tolist()
        ids = [f"{chunk['file']}:{chunk['start_line']}" for chunk in all_chunks]
        metadatas = [
            {
                "file": chunk["file"],
                "start_line": chunk["start_line"],
                "end_line": chunk["end_line"],
            }
            for chunk in all_chunks
        ]

        # Utilise upsert pour permettre de réindexer un dépôt sans erreur d'identifiant dupliqué
        collection.upsert(
            ids=ids,
            embeddings=embeddings,
            documents=documents,
            metadatas=metadatas,
        )

    tree = {
        "repo_id": repo_id,
        "files": files,
        "nb_chunks": len(all_chunks),
    }

    tree_path = Path("indexes") / f"{repo_id}_tree.json"
    with open(tree_path, "w", encoding="utf-8") as f:
        json.dump(tree, f, indent=2, ensure_ascii=False)

    return tree
