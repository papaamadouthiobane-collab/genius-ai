"""Outil d'analyse d'impact : identifie les fichiers qui dépendent d'un fichier cible."""

from __future__ import annotations

import os
import re
from pathlib import Path

# Validation stricte de repo_id
REGEX_REPO_ID = re.compile(r"^[A-Za-z0-9_-]+$")

# Dossier racine du dépôt analysé
DOSSIER_DEMO_REPO = Path("demo-repo")

# Dossiers ignorés lors du parcours du dépôt
IGNORED_DIRS: set[str] = {
    "node_modules",
    "vendor",
    ".git",
    "venv",
    "__pycache__",
}

# Extensions binaires ou générées ignorées pour éviter le bruit et les erreurs de lecture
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

# Noms trop génériques ignorés pour limiter les faux positifs
NOMS_GENERIQUES: set[str] = {
    "index",
    "show",
    "store",
    "update",
    "destroy",
    "create",
    "edit",
    "handle",
    "run",
    "get",
    "set",
    "main",
    "init",
    "app",
    "web",
    "api",
    "boot",
    "register",
    "render",
    "definition",
    "up",
    "down",
    "toarray",
}

# Expressions régulières d'extraction de symboles dans le fichier cible
REGEX_CLASSE = re.compile(r"\b(?:class|interface|trait|enum)\s+([A-Za-z_][A-Za-z0-9_]*)\b")
REGEX_FONCTION_PHP_JS = re.compile(r"\bfunction\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(")
REGEX_FONCTION_PY = re.compile(r"\bdef\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(")
REGEX_NAMESPACE_PHP = re.compile(r"^\s*namespace\s+([A-Za-z0-9_\\]+)\s*;", re.MULTILINE)


def _extraire_symboles(chemin_cible: Path, cible_norm: str) -> dict[str, list[str]]:
    """Extrait les noms de classes, fonctions, namespace et variantes de chemin de la cible."""
    nom_fichier = Path(cible_norm).name
    stem = Path(cible_norm).stem
    chemin_sans_ext = cible_norm.rsplit(".", 1)[0] if "." in nom_fichier else cible_norm

    classes: list[str] = []
    fonctions: list[str] = []
    namespace = ""

    # Ajoute le nom de base du fichier comme classe/module potentiel s'il est significatif
    if len(stem) >= 3 and stem.lower() not in NOMS_GENERIQUES:
        classes.append(stem)

    if chemin_cible.is_file():
        try:
            contenu = chemin_cible.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            contenu = ""

        if contenu:
            match_ns = REGEX_NAMESPACE_PHP.search(contenu)
            if match_ns:
                namespace = match_ns.group(1)

            for nom in REGEX_CLASSE.findall(contenu):
                if len(nom) >= 3 and nom not in classes:
                    classes.append(nom)

            for regex_fn in (REGEX_FONCTION_PHP_JS, REGEX_FONCTION_PY):
                for nom in regex_fn.findall(contenu):
                    if (
                        len(nom) >= 4
                        and not nom.startswith("__")
                        and nom.lower() not in NOMS_GENERIQUES
                        and nom not in fonctions
                    ):
                        fonctions.append(nom)

    chemins: list[str] = []
    for candidat in (chemin_sans_ext, nom_fichier):
        if candidat and candidat not in chemins:
            chemins.append(candidat)
    if namespace and stem:
        fqcn = f"{namespace}\\{stem}"
        if fqcn not in chemins:
            chemins.append(fqcn)

    return {
        "classes": classes,
        "fonctions": fonctions,
        "chemins": chemins,
        "nom_fichier": [nom_fichier] if nom_fichier else [],
    }


def _compiler_motifs(symboles: dict[str, list[str]]) -> list[tuple[re.Pattern[str], str]]:
    """Construit la liste des motifs regex ordonnés par précision avec leur libellé."""
    motifs: list[tuple[re.Pattern[str], str]] = []

    # 1. Directives import / use / require avec classes ou chemins complets
    for chemin in symboles["chemins"]:
        echappe = re.escape(chemin)
        motifs.append(
            (
                re.compile(
                    rf"^\s*(?:use|import|from)\b.*{echappe}\b",
                    re.IGNORECASE,
                ),
                f"import/use de '{chemin}'",
            )
        )
        motifs.append(
            (
                re.compile(
                    rf"\b(?:require|require_once|include|include_once)\b.*{echappe}",
                    re.IGNORECASE,
                ),
                f"require/include de '{chemin}'",
            )
        )

    # 2. Directives import / use / require sur un nom de classe
    for cls in symboles["classes"]:
        echappe = re.escape(cls)
        motifs.append(
            (
                re.compile(rf"^\s*(?:use|import|from)\b.*\b{echappe}\b"),
                f"import/use de '{cls}'",
            )
        )
        motifs.append(
            (
                re.compile(rf"\b(?:require|require_once|include|include_once)\b.*\b{echappe}\b"),
                f"require/include de '{cls}'",
            )
        )

    # 3. Utilisation directe d'une classe (instanciation, typage, appel statique, héritage)
    for cls in symboles["classes"]:
        echappe = re.escape(cls)
        motifs.append(
            (
                re.compile(rf"\b{echappe}\b"),
                f"utilise la classe '{cls}'",
            )
        )

    # 4. Appel d'une fonction définie dans le fichier cible
    for fn in symboles["fonctions"]:
        echappe = re.escape(fn)
        motifs.append(
            (
                re.compile(rf"\b{echappe}\s*\("),
                f"appelle la fonction '{fn}()'",
            )
        )

    # 5. Mention directe du nom de fichier cible
    for nom in symboles["nom_fichier"]:
        if len(nom) >= 4:
            motifs.append(
                (
                    re.compile(re.escape(nom), re.IGNORECASE),
                    f"référence le fichier '{nom}'",
                )
            )

    return motifs


def _est_fichier_env_sensible(path_or_name: str) -> bool:
    """Retourne True pour .env et .env.* sauf .env.example."""
    name = Path(path_or_name.replace("\\", "/")).name.lower()
    if name == ".env.example":
        return False
    return name == ".env" or name.startswith(".env.")


def _resoudre_dossier_repo(repo_id: str) -> Path | None:
    """Retourne demo-repo-{repo_id}/ si ce dossier existe, sinon demo-repo/ (None si repo_id invalide)."""
    if not repo_id or not REGEX_REPO_ID.fullmatch(repo_id):
        return None
    candidat = Path(f"demo-repo-{repo_id}").resolve()
    if candidat.is_dir():
        return candidat
    return DOSSIER_DEMO_REPO.resolve()


def analyser_impact(repo_id: str, fichier_cible: str) -> dict:
    """Identifie les fichiers du dépôt qui importent, utilisent ou référencent la cible.

    Args:
        repo_id: Identifiant du dépôt indexé.
        fichier_cible: Chemin relatif du fichier cible dans le dépôt.

    Returns:
        Dictionnaire de la forme :
        {
            "fichier_cible": str,
            "fichiers_impactes": [
                {"file": str, "start_line": int, "end_line": int, "raison": str}
            ],
            "nb_impactes": int,
        }
    """
    cible_norm = (fichier_cible or "").strip().replace("\\", "/").lstrip("./")
    if not cible_norm or _est_fichier_env_sensible(cible_norm):
        return {
            "fichier_cible": "" if not cible_norm else cible_norm,
            "fichiers_impactes": [],
            "nb_impactes": 0,
        }

    racine_demo = _resoudre_dossier_repo(repo_id)
    if racine_demo is None:
        return {
            "fichier_cible": cible_norm,
            "fichiers_impactes": [],
            "nb_impactes": 0,
        }
    chemin_cible = (racine_demo / cible_norm).resolve()
    if not racine_demo.is_dir() or not chemin_cible.is_relative_to(racine_demo):
        return {
            "fichier_cible": cible_norm,
            "fichiers_impactes": [],
            "nb_impactes": 0,
        }

    symboles = _extraire_symboles(chemin_cible, cible_norm)
    motifs = _compiler_motifs(symboles)
    if not motifs:
        return {
            "fichier_cible": cible_norm,
            "fichiers_impactes": [],
            "nb_impactes": 0,
        }

    fichiers_impactes: list[dict] = []

    for current_dir, dirnames, filenames in os.walk(racine_demo):
        # Modifie dirnames en place pour ignorer les dossiers exclus
        dirnames[:] = [d for d in dirnames if d not in IGNORED_DIRS]

        for filename in sorted(filenames):
            if _est_fichier_env_sensible(filename):
                continue
            if filename.lower().endswith(IGNORED_EXTENSIONS):
                continue

            full_path = Path(current_dir) / filename
            rel_path = full_path.relative_to(racine_demo).as_posix()

            # Ne comptabilise pas le fichier cible comme dépendant de lui-même
            if rel_path == cible_norm:
                continue

            try:
                lignes = full_path.read_text(encoding="utf-8", errors="ignore").splitlines()
            except OSError:
                continue

            lignes_correspondantes: list[int] = []
            raisons: list[str] = []

            for numero_ligne, ligne in enumerate(lignes, start=1):
                for regex, raison in motifs:
                    if regex.search(ligne):
                        lignes_correspondantes.append(numero_ligne)
                        if raison not in raisons:
                            raisons.append(raison)
                        # Une seule correspondance retenue par ligne pour éviter les doublons
                        break

            if lignes_correspondantes:
                debut = lignes_correspondantes[0]
                dernier = lignes_correspondantes[-1]
                # Évite de surligner un fichier entier si les occurrences sont très éloignées
                fin = dernier if (dernier - debut) <= 15 else debut

                description = ", ".join(raisons[:3])
                if len(lignes_correspondantes) > 1:
                    apercu_lignes = ", ".join(str(n) for n in lignes_correspondantes[:5])
                    if len(lignes_correspondantes) > 5:
                        apercu_lignes += ", …"
                    description = f"{description} (lignes {apercu_lignes})"

                fichiers_impactes.append(
                    {
                        "file": rel_path,
                        "start_line": debut,
                        "end_line": fin,
                        "raison": description,
                    }
                )

    fichiers_impactes.sort(key=lambda item: item["file"])

    return {
        "fichier_cible": cible_norm,
        "fichiers_impactes": fichiers_impactes,
        "nb_impactes": len(fichiers_impactes),
    }
