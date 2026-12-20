"""Orchestrateur principal de GENIUS AI routant chaque question vers l'outil adapté."""

from __future__ import annotations

import os
import re
import unicodedata
from pathlib import Path

from dotenv import load_dotenv
from groq import Groq

from agent.tools.error import analyser_erreur
from agent.tools.impact import analyser_impact
from agent.tools.search import chercher_code
from agent.tools.tests import suggerer_tests

# Modèle Groq utilisé pour générer les réponses à partir des extraits trouvés
MODELE_GROQ = "openai/gpt-oss-120b"

# Nombre d'extraits de code récupérés pour la recherche standard
NB_EXTRAITS = 5

# Dossier racine du dépôt analysé pour résoudre un fichier cible
DOSSIER_DEMO_REPO = Path("demo-repo")

# Dossiers ignorés lors de la recherche d'un fichier cible dans demo-repo/
IGNORED_DIRS: set[str] = {
    "node_modules",
    "vendor",
    ".git",
    "venv",
    "__pycache__",
}

# Prompt système imposant un ancrage strict dans les extraits fournis
PROMPT_SYSTEME = """Tu es GENIUS AI, un assistant technique spécialisé dans l'analyse de code.

Règles strictes :
1. Réponds UNIQUEMENT à partir des extraits de code fournis ci-dessous.
2. N'invente rien et n'ajoute aucune information absente des extraits.
3. Cite systématiquement tes sources au format `fichier:ligne` (par exemple `app.py:12` ou `app.py:12-28`).
4. Si les extraits ne permettent pas de répondre à la question, dis simplement : "je n'ai pas trouvé".
5. Réponds en français, de manière claire et concise."""

# Prompt système dédié au diagnostic d'erreur à partir des extraits trouvés
PROMPT_SYSTEME_ERREUR = """Tu es GENIUS AI, un agent IA spécialisé dans le débogage.

Règles strictes :
1. Analyse le message d'erreur UNIQUEMENT à partir des extraits de code fournis.
2. Explique la cause probable et propose une piste de correction concrète.
3. Cite systématiquement tes sources au format `fichier:ligne` (par exemple `app.py:12` ou `app.py:12-28`).
4. Si les extraits ne suffisent pas à expliquer l'erreur, dis simplement : "je n'ai pas trouvé".
5. Réponds en français, de manière claire et concise."""

# Motifs de détection d'intention (appliqués sur texte normalisé sans accents et en minuscules)
REGEX_INTENTION_TEST = re.compile(r"\b(test\w*|verifi\w*)\b")
REGEX_INTENTION_ERREUR = re.compile(r"\b(erreur\w*|bug\w*|exception\w*|crash\w*)\b")
REGEX_INTENTION_IMPACT = re.compile(r"\b(impact\w*|affecte\w*|consequence\w*|modifi\w*)\b")

# Motifs d'extraction d'un chemin ou nom de classe dans la question
REGEX_CHEMIN_FICHIER = re.compile(
    r"([A-Za-z0-9_./\\-]+\.(?:php|py|js|jsx|ts|tsx|blade\.php|json|ya?ml|sql|env))"
)
REGEX_NOM_CLASSE = re.compile(r"\b([A-Z][A-Za-z0-9_]*(?:Controller|Service|Model|Repository|Middleware|Request|Policy|Job|Event|Listener|Command|Helper|Manager|Provider|Factory|Seeder|Test)|[A-Z][a-z]+[A-Z][A-Za-z0-9_]*)\b")


def _normaliser_texte(texte: str) -> str:
    """Met le texte en minuscules et retire les accents pour faciliter la détection d'intention."""
    decompose = unicodedata.normalize("NFD", texte.lower())
    return "".join(c for c in decompose if unicodedata.category(c) != "Mn")


def _detecter_intention(question: str) -> str:
    """Détermine l'outil adapté selon l'ordre de priorité : tests, erreurs, impact, recherche."""
    normalise = _normaliser_texte(question)
    if REGEX_INTENTION_TEST.search(normalise):
        return "suggerer_tests"
    if REGEX_INTENTION_ERREUR.search(normalise):
        return "analyser_erreur"
    if REGEX_INTENTION_IMPACT.search(normalise):
        return "analyser_impact"
    return "chercher_code"


def _normaliser_sources(elements: list[dict]) -> list[dict]:
    """Uniformise les sources au format {'file', 'start_line', 'end_line'}."""
    sources: list[dict] = []
    for elem in elements:
        if not isinstance(elem, dict):
            continue
        fichier = str(elem.get("file", "")).replace("\\", "/")
        if not fichier:
            continue
        debut = int(elem.get("start_line", 0))
        fin = int(elem.get("end_line", debut))
        sources.append(
            {
                "file": fichier,
                "start_line": debut,
                "end_line": fin,
            }
        )
    return sources


def _resoudre_dossier_repo(repo_id: str) -> Path:
    """Retourne demo-repo-{repo_id}/ si ce dossier existe, sinon demo-repo/."""
    if repo_id and re.fullmatch(r"[A-Za-z0-9_-]+", repo_id):
        candidat = Path(f"demo-repo-{repo_id}").resolve()
        if candidat.is_dir():
            return candidat
    return DOSSIER_DEMO_REPO.resolve()


def _lister_fichiers_demo(repo_id: str) -> list[str]:
    """Liste les chemins relatifs présents dans le dépôt actif (en ignorant les dossiers exclus)."""
    racine = _resoudre_dossier_repo(repo_id)
    if not racine.is_dir():
        return []

    fichiers: list[str] = []
    for current_dir, dirnames, filenames in os.walk(racine):
        dirnames[:] = [d for d in dirnames if d not in IGNORED_DIRS]
        for filename in filenames:
            rel = (Path(current_dir) / filename).relative_to(racine).as_posix()
            fichiers.append(rel)
    return sorted(fichiers)


def _resoudre_fichier_cible(repo_id: str, question: str) -> str:
    """Extrait le fichier cible de la question ou le déduit via chercher_code."""
    fichiers_demo = _lister_fichiers_demo(repo_id)

    # 1. Recherche d'un chemin explicite avec extension dans la question
    match_chemin = REGEX_CHEMIN_FICHIER.search(question)
    if match_chemin:
        candidat = match_chemin.group(1).replace("\\", "/").lstrip("./")
        candidat_lower = candidat.lower()
        for rel in fichiers_demo:
            if rel.lower() == candidat_lower or rel.lower().endswith(f"/{candidat_lower}"):
                return rel
        return candidat

    # 2. Recherche d'un nom de classe / contrôleur / modèle (ex. ProductController)
    match_classe = REGEX_NOM_CLASSE.search(question)
    if match_classe:
        nom = match_classe.group(1).lower()
        for rel in fichiers_demo:
            if Path(rel).stem.lower() == nom:
                return rel
        for rel in fichiers_demo:
            if nom in Path(rel).stem.lower():
                return rel

    # 3. Correspondance par mot significatif avec le nom de base d'un fichier du dépôt
    mots = set(re.findall(r"[a-zA-Z0-9_]{4,}", _normaliser_texte(question)))
    for rel in fichiers_demo:
        stem_lower = Path(rel).stem.lower()
        if len(stem_lower) >= 4 and stem_lower in mots:
            return rel

    # 4. Déduction sémantique via chercher_code si aucun fichier n'est précisé
    extraits = chercher_code(repo_id, question, k=1)
    if extraits:
        return str(extraits[0].get("file", "")).replace("\\", "/")

    return ""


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


def _appeler_groq(prompt_systeme: str, message_utilisateur: str) -> tuple[str | None, str | None]:
    """Appelle Groq et retourne (texte_reponse, message_erreur)."""
    load_dotenv()
    cle_api = os.getenv("GROQ_API_KEY", "").strip()
    if not cle_api:
        return None, "Erreur : la variable GROQ_API_KEY est manquante dans le fichier .env."

    try:
        client = Groq(api_key=cle_api)
        completion = client.chat.completions.create(
            model=MODELE_GROQ,
            messages=[
                {"role": "system", "content": prompt_systeme},
                {"role": "user", "content": message_utilisateur},
            ],
            temperature=0.0,
        )
        message = completion.choices[0].message if completion.choices else None
        texte = (message.content or "").strip() if message else ""
        if not texte:
            return "Je n'ai pas trouvé de réponse exploitable.", None
        return texte, None
    except Exception as exc:
        return None, f"Erreur lors de l'appel à Groq : {exc}"


def _traiter_impact(repo_id: str, question: str) -> dict:
    """Exécute analyser_impact et formate une réponse claire avec ses sources."""
    fichier_cible = _resoudre_fichier_cible(repo_id, question)
    if not fichier_cible:
        return {
            "reponse": "Je n'ai pas trouvé le fichier cible à analyser dans ce dépôt.",
            "sources": [],
            "outil": "analyser_impact",
        }

    resultat = analyser_impact(repo_id, fichier_cible)
    impactes = resultat.get("fichiers_impactes", [])
    nb = resultat.get("nb_impactes", len(impactes))

    if not impactes:
        return {
            "reponse": (
                f"**Analyse d'impact de `{fichier_cible}`**\n\n"
                "Aucun autre fichier du dépôt ne semble importer, utiliser ou référencer ce fichier."
            ),
            "sources": [{"file": fichier_cible, "start_line": 1, "end_line": 1}],
            "outil": "analyser_impact",
        }

    lignes = [
        f"**Analyse d'impact de `{fichier_cible}`** — {nb} fichier(s) potentiellement impacté(s) :",
        "",
    ]
    for item in impactes:
        debut = item.get("start_line", 0)
        fin = item.get("end_line", debut)
        ref = f"{item['file']}:{debut}" if debut == fin else f"{item['file']}:{debut}-{fin}"
        raison = item.get("raison", "référence détectée")
        lignes.append(f"- `{ref}` — {raison}")

    return {
        "reponse": "\n".join(lignes),
        "sources": _normaliser_sources(impactes),
        "outil": "analyser_impact",
    }


def _traiter_erreur(repo_id: str, question: str) -> dict:
    """Exécute analyser_erreur puis synthétise le diagnostic avec Groq."""
    resultat = analyser_erreur(repo_id, question)
    extraits = resultat.get("extraits_pertinents", [])
    sources = _normaliser_sources(extraits)

    if not extraits:
        return {
            "reponse": "Je n'ai pas trouvé d'extrait pertinent lié à cette erreur dans ce dépôt.",
            "sources": [],
            "outil": "analyser_erreur",
        }

    contexte = _formater_extraits(extraits)
    message_utilisateur = (
        f"Erreur / question : {question.strip()}\n\n"
        f"Extraits de code liés :\n\n{contexte}"
    )

    texte_reponse, err = _appeler_groq(PROMPT_SYSTEME_ERREUR, message_utilisateur)
    if err or texte_reponse is None:
        # Repli lisible si Groq est indisponible : liste directement les extraits pertinents
        lignes = [
            f"**Extraits liés à l'erreur** ({len(extraits)} trouvé(s)) :",
            "",
        ]
        for item in sources:
            ref = (
                f"{item['file']}:{item['start_line']}"
                if item["start_line"] == item["end_line"]
                else f"{item['file']}:{item['start_line']}-{item['end_line']}"
            )
            lignes.append(f"- `{ref}`")
        if err:
            lignes.append("")
            lignes.append(f"*Note : {err}*")
        texte_reponse = "\n".join(lignes)

    return {
        "reponse": texte_reponse,
        "sources": sources,
        "outil": "analyser_erreur",
    }


def _traiter_tests(repo_id: str, question: str) -> dict:
    """Exécute suggerer_tests et formate les tests existants, zones et suggestions."""
    fichier_cible = _resoudre_fichier_cible(repo_id, question)
    if not fichier_cible:
        return {
            "reponse": "Je n'ai pas trouvé le fichier cible pour proposer des tests.",
            "sources": [],
            "outil": "suggerer_tests",
        }

    resultat = suggerer_tests(repo_id, fichier_cible)
    tests_existants = resultat.get("tests_existants", [])
    zones = resultat.get("zones_a_tester", [])
    suggestions = resultat.get("suggestions", [])

    lignes = [f"**Plan de tests suggéré pour `{fichier_cible}`**", ""]

    if tests_existants:
        apercu = ", ".join(f"`{t}`" for t in tests_existants[:5])
        if len(tests_existants) > 5:
            apercu += f" (+{len(tests_existants) - 5} autre(s))"
        lignes.append(f"**Tests existants détectés ({len(tests_existants)}) :** {apercu}")
    else:
        lignes.append("**Tests existants détectés :** aucun fichier de test trouvé.")

    if zones:
        lignes.append("")
        lignes.append("**Zones à tester :**")
        for zone in zones[:6]:
            debut = zone.get("start_line", 0)
            fin = zone.get("end_line", debut)
            ref = f"{zone['file']}:{debut}" if debut == fin else f"{zone['file']}:{debut}-{fin}"
            lignes.append(f"- `{ref}` — {zone.get('raison', '')}")

    if suggestions:
        lignes.append("")
        lignes.append("**Suggestions :**")
        for suggestion in suggestions:
            lignes.append(f"- {suggestion}")

    return {
        "reponse": "\n".join(lignes),
        "sources": _normaliser_sources(zones[:6]),
        "outil": "suggerer_tests",
    }


def _traiter_recherche(repo_id: str, question: str) -> dict:
    """Comportement par défaut : recherche sémantique via chercher_code puis réponse Groq."""
    extraits = chercher_code(repo_id, question, k=NB_EXTRAITS)
    if not extraits:
        return {
            "reponse": "Je n'ai pas trouvé d'extrait pertinent dans ce dépôt.",
            "sources": [],
            "outil": "chercher_code",
        }

    sources = _normaliser_sources(extraits)
    contexte = _formater_extraits(extraits)
    message_utilisateur = (
        f"Question : {question.strip()}\n\n"
        f"Extraits de code disponibles :\n\n{contexte}"
    )

    texte_reponse, err = _appeler_groq(PROMPT_SYSTEME, message_utilisateur)
    if err or texte_reponse is None:
        return {
            "reponse": err or "Je n'ai pas trouvé de réponse exploitable.",
            "sources": sources,
            "outil": "chercher_code",
        }

    return {
        "reponse": texte_reponse,
        "sources": sources,
        "outil": "chercher_code",
    }


def repondre(repo_id: str, question: str) -> dict:
    """Détecte l'intention de la question, appelle l'outil adapté et retourne la réponse.

    Args:
        repo_id: Identifiant du dépôt indexé dans `indexes/{repo_id}`.
        question: Question posée par l'utilisateur.

    Returns:
        Dictionnaire de la forme :
        `{"reponse": str, "sources": list[dict], "outil": str}`.
    """
    # Vérifie que les paramètres d'entrée sont renseignés
    if not repo_id or not question or not question.strip():
        return {
            "reponse": "Veuillez fournir un identifiant de dépôt et une question valides.",
            "sources": [],
            "outil": "aucun",
        }

    outil = _detecter_intention(question)

    if outil == "analyser_impact":
        return _traiter_impact(repo_id, question)
    if outil == "analyser_erreur":
        return _traiter_erreur(repo_id, question)
    if outil == "suggerer_tests":
        return _traiter_tests(repo_id, question)

    return _traiter_recherche(repo_id, question)
