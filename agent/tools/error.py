"""Outil d'analyse d'erreur : retrouve les extraits de code liés à un message d'erreur."""

from __future__ import annotations

import re

from agent.tools.search import chercher_code

REGEX_REPO_ID = re.compile(r"^[A-Za-z0-9_-]+$")

# Nombre maximal d'extraits récupérés pour contextualiser une erreur
NB_EXTRAITS_ERREUR = 5


def analyser_erreur(repo_id: str, message_erreur: str) -> dict:
    """Recherche les extraits de code les plus pertinents pour un message d'erreur donné.

    Réutilise `chercher_code` sans dupliquer la logique de recherche vectorielle.

    Args:
        repo_id: Identifiant du dépôt indexé dans `indexes/{repo_id}`.
        message_erreur: Message d'erreur ou trace à analyser.

    Returns:
        Dictionnaire de la forme :
        {
            "message_erreur": str,
            "extraits_pertinents": [
                {"file": str, "start_line": int, "end_line": int, "content": str}
            ],
            "nb_extraits": int,
        }
    """
    message_nettoye = (message_erreur or "").strip()
    if not repo_id or not REGEX_REPO_ID.fullmatch(repo_id) or not message_nettoye:
        return {
            "message_erreur": message_nettoye,
            "extraits_pertinents": [],
            "nb_extraits": 0,
        }

    # Recherche sémantique des 5 chunks les plus proches du message d'erreur
    resultats = chercher_code(repo_id, message_nettoye, k=NB_EXTRAITS_ERREUR)

    extraits_pertinents: list[dict] = [
        {
            "file": str(extrait.get("file", "")),
            "start_line": int(extrait.get("start_line", 0)),
            "end_line": int(extrait.get("end_line", 0)),
            "content": str(extrait.get("content", "")),
        }
        for extrait in resultats
    ]

    return {
        "message_erreur": message_nettoye,
        "extraits_pertinents": extraits_pertinents,
        "nb_extraits": len(extraits_pertinents),
    }
