"""Orchestrateur principal de GENIUS AI combinant recherche locale et Groq."""

from __future__ import annotations

import os

from dotenv import load_dotenv
from groq import Groq

from agent.tools.search import chercher_code

# Modèle Groq utilisé pour générer la réponse à partir des extraits trouvés
MODELE_GROQ = "llama-3.3-70b-versatile"

# Nombre d'extraits de code récupérés pour chaque question
NB_EXTRAITS = 5

# Prompt système imposant un ancrage strict dans les extraits fournis
PROMPT_SYSTEME = """Tu es GENIUS AI, un assistant technique spécialisé dans l'analyse de code.

Règles strictes :
1. Réponds UNIQUEMENT à partir des extraits de code fournis ci-dessous.
2. N'invente rien et n'ajoute aucune information absente des extraits.
3. Cite systématiquement tes sources au format `fichier:ligne` (par exemple `app.py:12` ou `app.py:12-28`).
4. Si les extraits ne permettent pas de répondre à la question, dis simplement : "je n'ai pas trouvé".
5. Réponds en français, de manière claire et concise."""


def _formater_extraits(extraits: list[dict]) -> str:
    """Formate les chunks retournés par chercher_code pour le prompt utilisateur."""
    blocs: list[str] = []
    for index, extrait in enumerate(extraits, start=1):
        fichier = extrait.get("file", "inconnu")
        debut = extrait.get("start_line", 0)
        fin = extrait.get("end_line", debut)
        reference = f"{fichier}:{debut}" if debut == fin else f"{fichier}:{debut}-{fin}"
        contenu = extrait.get("content", "")
        blocs.append(f"--- Extrait {index} ({reference}) ---\n{contenu}")
    return "\n\n".join(blocs)


def repondre(repo_id: str, question: str) -> dict:
    """Répond à une question sur un dépôt indexé en citant les extraits de code.

    Args:
        repo_id: Identifiant du dépôt indexé dans `indexes/{repo_id}`.
        question: Question posée par l'utilisateur.

    Returns:
        Dictionnaire de la forme `{"reponse": str, "sources": list[dict]}`.
    """
    # Vérifie que les paramètres d'entrée sont renseignés
    if not repo_id or not question or not question.strip():
        return {
            "reponse": "Veuillez fournir un identifiant de dépôt et une question valides.",
            "sources": [],
        }

    # Recherche les 5 extraits les plus proches sémantiquement
    extraits = chercher_code(repo_id, question, k=NB_EXTRAITS)
    if not extraits:
        return {
            "reponse": "Je n'ai pas trouvé d'extrait pertinent dans ce dépôt.",
            "sources": [],
        }

    # Charge les variables depuis .env et vérifie la présence de GROQ_API_KEY
    load_dotenv()
    cle_api = os.getenv("GROQ_API_KEY", "").strip()
    if not cle_api:
        return {
            "reponse": "Erreur : la variable GROQ_API_KEY est manquante dans le fichier .env.",
            "sources": extraits,
        }

    # Construit le message utilisateur avec les extraits numérotés et référencés
    contexte = _formater_extraits(extraits)
    message_utilisateur = (
        f"Question : {question.strip()}\n\n"
        f"Extraits de code disponibles :\n\n{contexte}"
    )

    # Appelle l'API Groq avec gestion propre des erreurs réseau ou API
    try:
        client = Groq(api_key=cle_api)
        completion = client.chat.completions.create(
            model=MODELE_GROQ,
            messages=[
                {"role": "system", "content": PROMPT_SYSTEME},
                {"role": "user", "content": message_utilisateur},
            ],
            temperature=0.0,
        )
        message = completion.choices[0].message if completion.choices else None
        texte_reponse = (message.content or "").strip() if message else ""
        if not texte_reponse:
            texte_reponse = "Je n'ai pas trouvé de réponse exploitable."
    except Exception as exc:
        return {
            "reponse": f"Erreur lors de l'appel à Groq : {exc}",
            "sources": extraits,
        }

    return {
        "reponse": texte_reponse,
        "sources": extraits,
    }
