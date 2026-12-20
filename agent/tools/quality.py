"""Outil d'analyse de qualité : détecte les signaux de dette technique dans un dépôt."""

from __future__ import annotations

import os
import re
from collections import defaultdict
from pathlib import Path

# Dossier racine par défaut du dépôt analysé
DOSSIER_DEMO_REPO = Path("demo-repo")

# Nombre maximal de fichiers analysés lorsqu'aucun fichier cible n'est précisé
NB_MAX_FICHIERS = 20

# Seuils de détection de dette technique
SEUIL_LIGNES_FONCTION = 40
SEUIL_LONGUEUR_LIGNE = 120
SEUIL_REPETITIONS_LIGNE = 3

# Dossiers ignorés lors du parcours du dépôt
IGNORED_DIRS: set[str] = {
    "node_modules",
    "vendor",
    ".git",
    "venv",
    "__pycache__",
}

# Extensions binaires ou générées ignorées lors de l'analyse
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
    ".woff",
    ".woff2",
    ".ttf",
    ".eot",
    ".mp4",
    ".mp3",
    ".sqlite",
    ".db",
    ".min.js",
)

# Motifs de détection de fonctions et de marqueurs de dette dans les commentaires
REGEX_DEF_PY = re.compile(r"^(\s*)(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(")
REGEX_FN_ACCOLADES = re.compile(
    r"^\s*(?:public\s+|protected\s+|private\s+|static\s+|async\s+|export\s+)*function\s+([A-Za-z_][A-Za-z0-9_]*)\s*\("
)
REGEX_TODO_COMMENTAIRE = re.compile(
    r"(?:#|//|/\*|\*|<!--).*\b(TODO|FIXME|HACK)\b",
    re.IGNORECASE,
)

# Pénalités par type de signal pour calculer un score entre 0 et 100
PENALITE_PAR_TYPE: dict[str, int] = {
    "fonction_longue": 8,
    "ligne_dupliquee": 6,
    "marqueur_dette": 3,
    "ligne_longue": 1,
}


def _resoudre_dossier_repo(repo_id: str) -> Path:
    """Retourne demo-repo-{repo_id}/ si ce dossier existe, sinon demo-repo/."""
    if repo_id and re.fullmatch(r"[A-Za-z0-9_-]+", repo_id):
        candidat = Path(f"demo-repo-{repo_id}").resolve()
        if candidat.is_dir():
            return candidat
    return DOSSIER_DEMO_REPO.resolve()


def _lister_plus_gros_fichiers(racine_demo: Path, limite: int = NB_MAX_FICHIERS) -> list[tuple[Path, str]]:
    """Retourne les `limite` plus gros fichiers texte du dépôt sous forme (chemin_absolu, chemin_relatif)."""
    if not racine_demo.is_dir():
        return []

    candidats: list[tuple[int, Path, str]] = []
    for current_dir, dirnames, filenames in os.walk(racine_demo):
        dirnames[:] = [d for d in dirnames if d not in IGNORED_DIRS]
        for filename in filenames:
            if filename.lower().endswith(IGNORED_EXTENSIONS):
                continue
            full_path = Path(current_dir) / filename
            try:
                taille = full_path.stat().st_size
            except OSError:
                continue
            if taille == 0:
                continue
            rel_path = full_path.relative_to(racine_demo).as_posix()
            candidats.append((taille, full_path, rel_path))

    candidats.sort(key=lambda item: (-item[0], item[2]))
    return [(full_path, rel_path) for _, full_path, rel_path in candidats[:limite]]


def _detecter_fonctions_longues_python(lignes: list[str], rel_path: str) -> list[dict]:
    """Détecte les fonctions Python dépassant SEUIL_LIGNES_FONCTION lignes par indentation."""
    signaux: list[dict] = []
    i = 0
    total = len(lignes)

    while i < total:
        match = REGEX_DEF_PY.match(lignes[i])
        if not match:
            i += 1
            continue

        indent_def = len(match.group(1))
        nom_fn = match.group(2)
        debut = i + 1
        fin = debut
        j = i + 1

        while j < total:
            ligne_suiv = lignes[j]
            strip = ligne_suiv.strip()
            if strip and not strip.startswith("#"):
                indent_courant = len(ligne_suiv) - len(ligne_suiv.lstrip(" \t"))
                if indent_courant <= indent_def:
                    break
                fin = j + 1
            j += 1

        longueur = fin - debut + 1
        if longueur > SEUIL_LIGNES_FONCTION:
            signaux.append(
                {
                    "type": "fonction_longue",
                    "file": rel_path,
                    "start_line": debut,
                    "end_line": fin,
                    "description": f"La fonction '{nom_fn}()' fait {longueur} lignes (> {SEUIL_LIGNES_FONCTION}).",
                }
            )
        i = max(j, i + 1)

    return signaux


def _detecter_fonctions_longues_accolades(lignes: list[str], rel_path: str) -> list[dict]:
    """Détecte les fonctions PHP/JS/TS dépassant SEUIL_LIGNES_FONCTION lignes par accolades."""
    signaux: list[dict] = []
    i = 0
    total = len(lignes)

    while i < total:
        match = REGEX_FN_ACCOLADES.match(lignes[i])
        if not match:
            i += 1
            continue

        nom_fn = match.group(1)
        debut = i + 1
        profondeur = 0
        accolade_trouvee = False
        fin = debut
        j = i

        while j < total:
            ligne_courante = lignes[j]
            profondeur += ligne_courante.count("{")
            if ligne_courante.count("{") > 0:
                accolade_trouvee = True
            profondeur -= ligne_courante.count("}")
            fin = j + 1

            if accolade_trouvee and profondeur <= 0:
                break
            j += 1

        longueur = fin - debut + 1
        if accolade_trouvee and longueur > SEUIL_LIGNES_FONCTION:
            signaux.append(
                {
                    "type": "fonction_longue",
                    "file": rel_path,
                    "start_line": debut,
                    "end_line": fin,
                    "description": f"La fonction '{nom_fn}()' fait {longueur} lignes (> {SEUIL_LIGNES_FONCTION}).",
                }
            )
        i = max(j + 1, i + 1)

    return signaux


def _analyser_fichier(full_path: Path, rel_path: str) -> list[dict]:
    """Analyse un fichier texte et retourne la liste des signaux de dette technique."""
    try:
        lignes = full_path.read_text(encoding="utf-8", errors="ignore").splitlines()
    except OSError:
        return []

    signaux: list[dict] = []

    # 1. Fonctions de plus de 40 lignes
    if rel_path.lower().endswith(".py"):
        signaux.extend(_detecter_fonctions_longues_python(lignes, rel_path))
    else:
        signaux.extend(_detecter_fonctions_longues_accolades(lignes, rel_path))

    occurrences_lignes: dict[str, list[int]] = defaultdict(list)

    for numero_ligne, ligne in enumerate(lignes, start=1):
        # 2. Lignes dépassant 120 caractères
        if len(ligne) > SEUIL_LONGUEUR_LIGNE:
            signaux.append(
                {
                    "type": "ligne_longue",
                    "file": rel_path,
                    "start_line": numero_ligne,
                    "end_line": numero_ligne,
                    "description": f"Ligne de {len(ligne)} caractères (> {SEUIL_LONGUEUR_LIGNE}).",
                }
            )

        # 3. Marqueurs TODO / FIXME / HACK dans les commentaires
        match_dette = REGEX_TODO_COMMENTAIRE.search(ligne)
        if match_dette:
            mot_cle = match_dette.group(1).upper()
            signaux.append(
                {
                    "type": "marqueur_dette",
                    "file": rel_path,
                    "start_line": numero_ligne,
                    "end_line": numero_ligne,
                    "description": f"Commentaire '{mot_cle}' détecté.",
                }
            )

        # Collecte des lignes significatives pour repérer les répétitions
        ligne_norm = ligne.strip()
        if len(ligne_norm) >= 12:
            occurrences_lignes[ligne_norm].append(numero_ligne)

    # 4. Lignes identiques répétées 3 fois ou plus
    for contenu_ligne, numeros in occurrences_lignes.items():
        if len(numeros) >= SEUIL_REPETITIONS_LIGNE:
            apercu = contenu_ligne[:60] + ("…" if len(contenu_ligne) > 60 else "")
            signaux.append(
                {
                    "type": "ligne_dupliquee",
                    "file": rel_path,
                    "start_line": numeros[0],
                    "end_line": numeros[-1],
                    "description": f"Ligne répétée {len(numeros)} fois : `{apercu}`.",
                }
            )

    return signaux


def _calculer_score(signaux: list[dict]) -> int:
    """Calcule un score de qualité compris entre 0 et 100 à partir des signaux."""
    penalite = sum(PENALITE_PAR_TYPE.get(s.get("type", ""), 2) for s in signaux)
    return max(0, min(100, 100 - penalite))


def analyser_qualite(repo_id: str, fichier_cible: str = "") -> dict:
    """Analyse la qualité du code d'un fichier ou des 20 plus gros fichiers du dépôt.

    Args:
        repo_id: Identifiant du dépôt indexé.
        fichier_cible: Chemin relatif optionnel d'un fichier spécifique à analyser.

    Returns:
        Dictionnaire de la forme :
        {
            "fichier": str,
            "signaux": [
                {"type": str, "file": str, "start_line": int, "end_line": int, "description": str}
            ],
            "score_qualite": int,
            "nb_signaux": int,
        }
    """
    racine_demo = _resoudre_dossier_repo(repo_id)
    cible_norm = (fichier_cible or "").strip().replace("\\", "/").lstrip("./")

    fichiers_a_analyser: list[tuple[Path, str]] = []
    etiquette_fichier = cible_norm if cible_norm else f"{racine_demo.name}/ (top {NB_MAX_FICHIERS})"

    if cible_norm:
        chemin_cible = (racine_demo / cible_norm).resolve()
        if racine_demo.is_dir() and chemin_cible.is_relative_to(racine_demo) and chemin_cible.is_file():
            fichiers_a_analyser.append((chemin_cible, cible_norm))
    else:
        fichiers_a_analyser = _lister_plus_gros_fichiers(racine_demo, limite=NB_MAX_FICHIERS)

    signaux: list[dict] = []
    for full_path, rel_path in fichiers_a_analyser:
        signaux.extend(_analyser_fichier(full_path, rel_path))

    return {
        "fichier": etiquette_fichier,
        "signaux": signaux,
        "score_qualite": _calculer_score(signaux),
        "nb_signaux": len(signaux),
    }
