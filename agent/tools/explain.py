"""Outil d'explication de fonction : localise la définition d'une fonction ou méthode."""

from __future__ import annotations

import re

from agent.tools.search import chercher_code

REGEX_REPO_ID = re.compile(r"^[A-Za-z0-9_-]+$")

# Nombre maximal de chunks récupérés pour localiser la définition de la fonction
NB_EXTRAITS_RECHERCHE = 8


def _contient_definition(contenu: str, nom_fonction: str) -> bool:
    """Vérifie si le chunk contient la déclaration PHP/JS ou Python de `nom_fonction`."""
    nom_echappe = re.escape(nom_fonction)
    motif = re.compile(
        rf"\b(?:function|def)\s+{nom_echappe}\b",
        re.IGNORECASE,
    )
    return bool(motif.search(contenu))


def expliquer_fonction(repo_id: str, nom_fonction: str) -> dict:
    """Recherche la définition d'une fonction dans le dépôt indexé et retourne son code.

    Réutilise `chercher_code` sans dupliquer la logique de recherche vectorielle.

    Args:
        repo_id: Identifiant du dépôt indexé dans `indexes/{repo_id}`.
        nom_fonction: Nom de la fonction ou méthode à localiser.

    Returns:
        Dictionnaire de la forme :
        {
            "nom_fonction": str,
            "fichier": str | None,
            "start_line": int,
            "end_line": int,
            "code": str,
            "extraits": [{"file": str, "start_line": int, "end_line": int, "content": str}],
        }
    """
    nom_nettoye = (nom_fonction or "").strip().rstrip("()")
    reponse_vide = {
        "nom_fonction": nom_nettoye,
        "fichier": None,
        "start_line": 0,
        "end_line": 0,
        "code": "",
        "extraits": [],
    }

    if not repo_id or not REGEX_REPO_ID.fullmatch(repo_id) or not nom_nettoye:
        return reponse_vide

    # Recherche les 8 chunks les plus proches du nom de la fonction
    resultats = chercher_code(repo_id, nom_nettoye, k=NB_EXTRAITS_RECHERCHE)
    if not resultats:
        return reponse_vide

    # Filtre les chunks qui contiennent une définition "function <nom>" ou "def <nom>"
    extraits_filtres: list[dict] = []
    for extrait in resultats:
        contenu = str(extrait.get("content", ""))
        if _contient_definition(contenu, nom_nettoye):
            extraits_filtres.append(
                {
                    "file": str(extrait.get("file", "")),
                    "start_line": int(extrait.get("start_line", 0)),
                    "end_line": int(extrait.get("end_line", 0)),
                    "content": contenu,
                }
            )

    if not extraits_filtres:
        return reponse_vide

    principal = extraits_filtres[0]
    return {
        "nom_fonction": nom_nettoye,
        "fichier": principal["file"] or None,
        "start_line": principal["start_line"],
        "end_line": principal["end_line"],
        "code": principal["content"],
        "extraits": extraits_filtres,
    }
