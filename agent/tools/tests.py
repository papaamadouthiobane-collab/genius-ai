"""Outil de suggestion de tests : détecte les tests existants et les zones à couvrir."""

from __future__ import annotations

import os
import re
from pathlib import Path

from agent.tools.search import chercher_code

# Dossier racine du dépôt analysé
DOSSIER_DEMO_REPO = Path("demo-repo")

# Nombre d'extraits liés récupérés via la recherche sémantique
NB_EXTRAITS_LIES = 5

# Extensions de code source inspectées lors de la suggestion globale de tests
SOURCE_EXTENSIONS: tuple[str, ...] = (
    ".php",
    ".py",
    ".js",
    ".jsx",
    ".ts",
    ".tsx",
    ".mjs",
    ".cjs",
    ".java",
)

# Nombre maximal de fichiers sources analysés pour le plan global
NB_MAX_FICHIERS_PROJET = 40

# Dossiers ignorés lors du parcours du dépôt
IGNORED_DIRS: set[str] = {
    "node_modules",
    "vendor",
    ".git",
    "venv",
    "__pycache__",
}

# Extensions binaires ou non pertinentes pour des fichiers de test
IGNORED_EXTENSIONS: tuple[str, ...] = (
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".ico",
    ".svg",
    ".pdf",
    ".zip",
    ".lock",
    ".min.js",
)

# Noms de dossiers reconnus comme contenant des tests
TEST_DIR_NAMES: set[str] = {"tests", "test", "__tests__"}

# Motifs de noms de fichiers de test (Python, PHP/Laravel, JS/TS)
REGEX_FICHIER_TEST = re.compile(
    r"(^test_.*\.py$|_test\.py$|test\.php$|\.(?:test|spec)\.(?:js|jsx|ts|tsx|mjs|cjs)$)",
    re.IGNORECASE,
)

# Expressions régulières pour repérer les fonctions/méthodes dans le fichier cible
REGEX_FONCTION_PHP_JS = re.compile(
    r"^\s*(?:public\s+|protected\s+|private\s+|static\s+|async\s+)*function\s+([A-Za-z_][A-Za-z0-9_]*)\s*\("
)
REGEX_FONCTION_PY = re.compile(r"^\s*(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(")

# Suggestions adaptées aux méthodes courantes (notamment CRUD Laravel)
SUGGESTIONS_PAR_METHODE: dict[str, list[str]] = {
    "index": [
        "Tester la méthode index() et vérifier le format et le statut de la liste retournée.",
    ],
    "show": [
        "Tester la méthode show() avec un identifiant existant et avec un identifiant introuvable (404).",
    ],
    "store": [
        "Tester la méthode store() avec des données valides.",
        "Tester la validation de store() avec des données invalides ou manquantes.",
    ],
    "create": [
        "Tester la méthode create() et vérifier l'accès au formulaire ou la création attendue.",
    ],
    "update": [
        "Tester la méthode update() avec des données valides.",
        "Tester la méthode update() avec des données invalides ou une ressource inexistante.",
    ],
    "destroy": [
        "Tester la méthode destroy() et vérifier la suppression effective ainsi que le cas introuvable.",
    ],
    "delete": [
        "Tester la méthode delete() et vérifier le comportement si la cible n'existe pas.",
    ],
    "login": [
        "Tester la méthode login() avec des identifiants valides et invalides.",
    ],
    "logout": [
        "Tester la méthode logout() et vérifier l'invalidation de la session ou du jeton.",
    ],
    "register": [
        "Tester la méthode register() avec des données valides et le rejet des doublons.",
    ],
}


def _est_fichier_test(rel_path: str) -> bool:
    """Indique si un chemin relatif correspond à un fichier de test."""
    chemin = Path(rel_path)
    parties_dossier = {p.lower() for p in chemin.parts[:-1]}
    if parties_dossier & TEST_DIR_NAMES:
        return True
    return bool(REGEX_FICHIER_TEST.search(chemin.name))


def _lister_tests_existants(racine_demo: Path) -> list[str]:
    """Parcourt demo-repo/ et retourne la liste triée des fichiers de test existants."""
    if not racine_demo.is_dir():
        return []

    tests: list[str] = []
    for current_dir, dirnames, filenames in os.walk(racine_demo):
        dirnames[:] = [d for d in dirnames if d not in IGNORED_DIRS]

        for filename in filenames:
            if filename.lower().endswith(IGNORED_EXTENSIONS):
                continue

            full_path = Path(current_dir) / filename
            rel_path = full_path.relative_to(racine_demo).as_posix()
            if _est_fichier_test(rel_path):
                tests.append(rel_path)

    return sorted(tests)


def _extraire_methodes(chemin_cible: Path) -> list[tuple[str, int]]:
    """Retourne les couples (nom_methode, numero_ligne) trouvés dans le fichier cible."""
    if not chemin_cible.is_file():
        return []

    try:
        lignes = chemin_cible.read_text(encoding="utf-8", errors="ignore").splitlines()
    except OSError:
        return []

    methodes: list[tuple[str, int]] = []
    for numero_ligne, ligne in enumerate(lignes, start=1):
        match = REGEX_FONCTION_PHP_JS.match(ligne) or REGEX_FONCTION_PY.match(ligne)
        if not match:
            continue
        nom = match.group(1)
        if nom.startswith("__"):
            continue
        methodes.append((nom, numero_ligne))

    return methodes


def _generer_suggestions_methode(nom_methode: str) -> list[str]:
    """Produit des suggestions de tests en français pour une méthode donnée."""
    cle = nom_methode.lower()
    if cle in SUGGESTIONS_PAR_METHODE:
        return SUGGESTIONS_PAR_METHODE[cle]
    return [
        f"Tester la méthode {nom_methode}() dans son cas nominal.",
        f"Tester les cas limites et erreurs de {nom_methode}().",
    ]


def _resoudre_dossier_repo(repo_id: str) -> Path:
    """Retourne demo-repo-{repo_id}/ si ce dossier existe, sinon demo-repo/."""
    if repo_id and re.fullmatch(r"[A-Za-z0-9_-]+", repo_id):
        candidat = Path(f"demo-repo-{repo_id}").resolve()
        if candidat.is_dir():
            return candidat
    return DOSSIER_DEMO_REPO.resolve()


def suggerer_tests(repo_id: str, fichier_cible: str) -> dict:
    """Identifie les tests existants, les zones à tester et des suggestions en français.

    Args:
        repo_id: Identifiant du dépôt indexé dans `indexes/{repo_id}`.
        fichier_cible: Chemin relatif du fichier cible dans le dépôt.

    Returns:
        Dictionnaire de la forme :
        {
            "fichier_cible": str,
            "tests_existants": [str],
            "zones_a_tester": [
                {"file": str, "start_line": int, "end_line": int, "raison": str}
            ],
            "suggestions": [str],
        }
    """
    cible_norm = (fichier_cible or "").strip().replace("\\", "/").lstrip("./")
    racine_demo = _resoudre_dossier_repo(repo_id)
    tests_existants = _lister_tests_existants(racine_demo)

    if not cible_norm:
        return {
            "fichier_cible": "",
            "tests_existants": tests_existants,
            "zones_a_tester": [],
            "suggestions": [],
        }

    # Vérification de sécurité pour éviter toute traversée de répertoire
    chemin_cible = (racine_demo / cible_norm).resolve()
    cible_valide = chemin_cible.is_relative_to(racine_demo)

    zones_a_tester: list[dict] = []
    suggestions: list[str] = []
    cles_zones: set[tuple[str, int, int]] = set()

    def ajouter_suggestion(texte: str) -> None:
        if texte not in suggestions:
            suggestions.append(texte)

    # 1. Inspecte les méthodes du fichier cible pour proposer des tests précis
    if cible_valide:
        methodes = _extraire_methodes(chemin_cible)
        for nom_methode, ligne in methodes:
            cle_zone = (cible_norm, ligne, ligne)
            if cle_zone not in cles_zones:
                cles_zones.add(cle_zone)
                zones_a_tester.append(
                    {
                        "file": cible_norm,
                        "start_line": ligne,
                        "end_line": ligne,
                        "raison": f"Méthode '{nom_methode}()' détectée dans le fichier cible",
                    }
                )
            for item in _generer_suggestions_methode(nom_methode):
                ajouter_suggestion(item)

    # 2. Recherche les fichiers et extraits liés au fichier cible via chercher_code
    stem = Path(cible_norm).stem
    requete = f"{cible_norm} {stem}".strip()
    extraits_lies = chercher_code(repo_id, requete, k=NB_EXTRAITS_LIES) if repo_id else []

    for extrait in extraits_lies:
        fichier = str(extrait.get("file", "")).replace("\\", "/")
        if not fichier or _est_fichier_test(fichier):
            continue

        debut = int(extrait.get("start_line", 0))
        fin = int(extrait.get("end_line", debut))
        cle_zone = (fichier, debut, fin)
        if cle_zone in cles_zones:
            continue
        cles_zones.add(cle_zone)

        raison = (
            "Bloc principal du fichier cible à couvrir"
            if fichier == cible_norm
            else f"Code lié au fichier cible '{cible_norm}'"
        )
        zones_a_tester.append(
            {
                "file": fichier,
                "start_line": debut,
                "end_line": fin,
                "raison": raison,
            }
        )

    # 3. Signale l'absence éventuelle d'un fichier de test dédié au fichier cible
    a_test_dedie = any(
        stem.lower() in Path(test_path).stem.lower()
        for test_path in tests_existants
    ) if stem else False
    if not a_test_dedie:
        ajouter_suggestion(
            f"Créer un fichier de test dédié pour '{cible_norm}' (aucun test correspondant détecté)."
        )

    if not suggestions:
        ajouter_suggestion(
            f"Ajouter des tests unitaires et d'intégration pour vérifier le comportement de '{cible_norm}'."
        )

    return {
        "fichier_cible": cible_norm,
        "tests_existants": tests_existants,
        "zones_a_tester": zones_a_tester,
        "suggestions": suggestions[:12],
    }


<<<<<<< HEAD
SOURCE_EXTENSIONS_PROJET: tuple[str, ...] = (
    ".py",
    ".php",
    ".js",
    ".jsx",
    ".ts",
    ".tsx",
    ".mjs",
    ".cjs",
)

EXCLUDED_DIRS_PROJET: set[str] = {
    *IGNORED_DIRS,
    ".next",
    "dist",
    "build",
    "storage",
    "bootstrap",
    "config",
    "public",
}


# Détection complémentaire des fonctions JS/TS modernes (export function / const fn = (...) =>)
REGEX_FONCTION_JS_EXPORT = re.compile(
    r"^\s*(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s+([A-Za-z_][A-Za-z0-9_]*)\s*\("
)
REGEX_FONCTION_ARROW = re.compile(
    r"^\s*(?:export\s+)?const\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(?:async\s+)?(?:\(|[A-Za-z_][A-Za-z0-9_]*\s*=>)"
)


def _extraire_methodes_projet(chemin_cible: Path) -> list[tuple[str, int]]:
    """Extrait les fonctions Python/PHP/JS classiques et fonctions fléchées ES modules."""
    methodes = _extraire_methodes(chemin_cible)
    if not chemin_cible.is_file() or not chemin_cible.suffix.lower() in {".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs"}:
        return methodes

    try:
        lignes = chemin_cible.read_text(encoding="utf-8", errors="ignore").splitlines()
    except OSError:
        return methodes

    vus = {nom for nom, _ in methodes}
    for numero_ligne, ligne in enumerate(lignes, start=1):
        match = REGEX_FONCTION_JS_EXPORT.match(ligne) or REGEX_FONCTION_ARROW.match(ligne)
        if not match:
            continue
        nom = match.group(1)
        if nom.startswith("__") or nom in vus:
            continue
        vus.add(nom)
        methodes.append((nom, numero_ligne))

    methodes.sort(key=lambda item: item[1])
    return methodes


def suggerer_tests_projet(repo_id: str, max_fichiers: int = 40) -> dict:
    """Analyse l'ensemble d'un dépôt pour retourner un plan de tests global réel.

    Args:
        repo_id: Identifiant du dépôt indexé.
        max_fichiers: Nombre maximal de fichiers source inspectés (40 par défaut).
=======
def suggerer_tests_projet(repo_id: str) -> dict:
    """Parcourt tout le dépôt pour générer un plan de tests global en français.

    Args:
        repo_id: Identifiant du dépôt (résout `demo-repo-{repo_id}/` ou `demo-repo/`).
>>>>>>> 3ef4e5b972c1fbc5377cca1ff0c3a39442fee7be

    Returns:
        Dictionnaire de la forme :
        {
<<<<<<< HEAD
            "tests_existants": list[str],
            "zones_a_tester": [
                {"file": str, "start_line": int, "end_line": int, "raison": str}
            ],
            "suggestions_globales": list[str],
=======
            "tests_existants": [str],
            "zones_a_tester": [
                {"file": str, "start_line": int, "end_line": int, "raison": str}
            ],
            "suggestions_globales": [str],
>>>>>>> 3ef4e5b972c1fbc5377cca1ff0c3a39442fee7be
            "nb_fichiers_analyses": int,
        }
    """
    racine_demo = _resoudre_dossier_repo(repo_id)
    tests_existants = _lister_tests_existants(racine_demo)

    if not racine_demo.is_dir():
        return {
<<<<<<< HEAD
            "tests_existants": [],
            "zones_a_tester": [],
            "suggestions_globales": [],
            "nb_fichiers_analyses": 0,
        }

    fichiers_source: list[tuple[Path, str]] = []
    for current_dir, dirnames, filenames in os.walk(racine_demo):
        dirnames[:] = sorted(d for d in dirnames if d not in EXCLUDED_DIRS_PROJET)

        for filename in sorted(filenames):
            lower = filename.lower()
            if lower.endswith(IGNORED_EXTENSIONS) or not lower.endswith(SOURCE_EXTENSIONS_PROJET):
                continue
            if lower.endswith(".blade.php"):
                continue

=======
            "tests_existants": tests_existants,
            "zones_a_tester": [],
            "suggestions_globales": [
                "Dossier source introuvable pour ce dépôt : impossible de générer un plan global."
            ],
            "nb_fichiers_analyses": 0,
        }

    # Collecte les fichiers sources (hors dossiers ignorés et hors tests existants)
    fichiers_sources: list[tuple[Path, str]] = []
    for current_dir, dirnames, filenames in os.walk(racine_demo):
        dirnames[:] = [d for d in dirnames if d not in IGNORED_DIRS]
        for filename in sorted(filenames):
            if filename.lower().endswith(IGNORED_EXTENSIONS):
                continue
            if not filename.lower().endswith(SOURCE_EXTENSIONS):
                continue
>>>>>>> 3ef4e5b972c1fbc5377cca1ff0c3a39442fee7be
            full_path = Path(current_dir) / filename
            rel_path = full_path.relative_to(racine_demo).as_posix()
            if _est_fichier_test(rel_path):
                continue
<<<<<<< HEAD
            fichiers_source.append((full_path, rel_path))

    # Priorise les contrôleurs, services, modèles et fichiers applicatifs
    def _priorite(item: tuple[Path, str]) -> tuple[int, str]:
        rel_lower = item[1].lower()
        if "controller" in rel_lower or "service" in rel_lower or "api" in rel_lower:
            return (0, rel_lower)
        if "model" in rel_lower or "request" in rel_lower or "middleware" in rel_lower:
            return (1, rel_lower)
        return (2, rel_lower)

    fichiers_source.sort(key=_priorite)
    a_analyser = fichiers_source[:max_fichiers]

    zones_a_tester: list[dict] = []
    suggestions_globales: list[str] = []
    stems_tests = [Path(t).stem.lower() for t in tests_existants]

    def ajouter_suggestion(texte: str) -> None:
        if texte and texte not in suggestions_globales:
            suggestions_globales.append(texte)

    for full_path, rel_path in a_analyser:
        methodes = _extraire_methodes_projet(full_path)
        stem = Path(rel_path).stem.lower()
        a_test_dedie = any(stem and stem in st for st in stems_tests)
=======
            fichiers_sources.append((full_path, rel_path))

    fichiers_sources.sort(key=lambda item: item[1])
    fichiers_analyses = fichiers_sources[:NB_MAX_FICHIERS_PROJET]

    zones_a_tester: list[dict] = []
    suggestions_globales: list[str] = []
    stems_tests = {Path(t).stem.lower() for t in tests_existants}

    def ajouter_suggestion(texte: str) -> None:
        if texte not in suggestions_globales:
            suggestions_globales.append(texte)

    for full_path, rel_path in fichiers_analyses:
        methodes = _extraire_methodes(full_path)
        stem = Path(rel_path).stem.lower()
        a_un_test = any(stem in test_stem for test_stem in stems_tests) if stem else False
>>>>>>> 3ef4e5b972c1fbc5377cca1ff0c3a39442fee7be

        for nom_methode, ligne in methodes[:4]:
            zones_a_tester.append(
                {
                    "file": rel_path,
                    "start_line": ligne,
                    "end_line": ligne,
                    "raison": f"Méthode '{nom_methode}()' détectée dans '{rel_path}'",
                }
            )
<<<<<<< HEAD
            for sug in _generer_suggestions_methode(nom_methode):
                ajouter_suggestion(f"{rel_path} : {sug}")

        if methodes and not a_test_dedie:
=======
            for item in _generer_suggestions_methode(nom_methode):
                ajouter_suggestion(item)

        if methodes and not a_un_test and len(suggestions_globales) < 25:
>>>>>>> 3ef4e5b972c1fbc5377cca1ff0c3a39442fee7be
            ajouter_suggestion(
                f"Créer un fichier de test dédié pour '{rel_path}' (aucun test correspondant détecté)."
            )

<<<<<<< HEAD
    if not tests_existants and a_analyser:
        ajouter_suggestion(
            "Mettre en place une suite de tests automatisés pour ce projet (aucun fichier de test détecté)."
=======
    if not tests_existants:
        ajouter_suggestion(
            "Mettre en place une suite de tests de base pour le projet (aucun fichier de test existant détecté)."
>>>>>>> 3ef4e5b972c1fbc5377cca1ff0c3a39442fee7be
        )

    return {
        "tests_existants": tests_existants,
        "zones_a_tester": zones_a_tester[:30],
<<<<<<< HEAD
        "suggestions_globales": suggestions_globales[:25],
        "nb_fichiers_analyses": len(a_analyser),
=======
        "suggestions_globales": suggestions_globales[:20],
        "nb_fichiers_analyses": len(fichiers_analyses),
>>>>>>> 3ef4e5b972c1fbc5377cca1ff0c3a39442fee7be
    }
