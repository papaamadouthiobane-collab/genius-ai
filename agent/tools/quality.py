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

# Limites de code envoyé à Groq pour l'analyse qualité IA
MAX_CHARS_QUALITE_GROQ = 12000
MAX_CHARS_PAR_FICHIER_GROQ = 3000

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
REGEX_REPO_ID = re.compile(r"^[A-Za-z0-9_-]+$")
REGEX_DEF_PY = re.compile(r"^(\s*)(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(")
REGEX_FN_ACCOLADES = re.compile(
    r"^\s*(?:public\s+|protected\s+|private\s+|static\s+|async\s+|export\s+(?:default\s+)?)*function\s+([A-Za-z_][A-Za-z0-9_]*)\s*\("
)
REGEX_FN_ARROW_SINGLE = re.compile(
    r"^\s*(?:export\s+(?:default\s+)?)?(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][A-Za-z0-9_$]*)(?:\s*:\s*[^=]+)?\s*=>\s*\{"
)
REGEX_FN_ARROW_MULTILINE_START = re.compile(
    r"^\s*(?:export\s+(?:default\s+)?)?(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s+)?\("
)
REGEX_TODO_COMMENTAIRE = re.compile(
    r"(?:#|//|/\*|\*|<!--).*\b(TODO|FIXME|HACK)\b",
    re.IGNORECASE,
)

# Extensions de feuilles de style déclaratives (ne pas signaler de ligne longue/répétée)
STYLESHEET_EXTENSIONS: tuple[str, ...] = (".css", ".scss", ".sass", ".less")

# Gravité et poids utilisés pour calculer le score (selon gravité et taille du code analysé)
GRAVITE_PAR_TYPE: dict[str, str] = {
    "fonction_longue": "moyenne",
    "ligne_dupliquee": "moyenne",
    "marqueur_dette": "faible",
    "ligne_longue": "faible",
}

POIDS_GRAVITE: dict[str, float] = {
    "critique": 10.0,
    "elevee": 7.0,
    "moyenne": 4.0,
    "faible": 1.0,
    "mineure": 1.0,
    "indeterminee": 0.0,
}


def _creer_extrait(lignes: list[str], debut: int, fin: int, max_chars: int = 180) -> str:
    """Retourne un court extrait réel du code entre `debut` et `fin` (1-indexé)."""
    if not lignes or debut < 1:
        return ""
    idx_debut = debut - 1
    idx_fin = min(len(lignes), max(debut, min(fin, debut + 2)))
    bloc = "\n".join(lignes[idx_debut:idx_fin]).strip()
    if len(bloc) > max_chars:
        return bloc[: max_chars - 1].rstrip() + "…"
    return bloc


def _est_fichier_env_sensible(path_or_name: str) -> bool:
    """Retourne True pour .env et .env.* sauf .env.example."""
    name = Path(path_or_name.replace("\\", "/")).name.lower()
    if name == ".env.example":
        return False
    return name == ".env" or name.startswith(".env.")


def _est_tout_fichier_env(path_or_name: str) -> bool:
    """Retourne True pour tout fichier .env ou .env.* (y compris .env.example) afin de ne jamais l'envoyer à Groq."""
    name = Path(path_or_name.replace("\\", "/")).name.lower()
    return name == ".env" or name.startswith(".env.")


def _resoudre_dossier_repo(repo_id: str) -> Path | None:
    """Retourne demo-repo-{repo_id}/ si ce dossier existe, sinon demo-repo/ (None si repo_id invalide)."""
    if not repo_id or not REGEX_REPO_ID.fullmatch(repo_id):
        return None
    candidat = Path(f"demo-repo-{repo_id}").resolve()
    if candidat.is_dir():
        return candidat
    return DOSSIER_DEMO_REPO.resolve()


def _selectionner_fichiers_analyse(
    racine_demo: Path,
    limite: int = NB_MAX_FICHIERS,
) -> tuple[list[tuple[Path, str]], list[str]]:
    """Retourne (fichiers_selectionnes, fichiers_laisses_de_cote) pour l'analyse du dépôt."""
    if not racine_demo.is_dir():
        return [], []

    candidats: list[tuple[int, Path, str]] = []
    laisses_de_cote: list[str] = []

    for current_dir, dirnames, filenames in os.walk(racine_demo):
        dirnames[:] = sorted(d for d in dirnames if d not in IGNORED_DIRS)
        for filename in sorted(filenames):
            full_path = Path(current_dir) / filename
            rel_path = full_path.relative_to(racine_demo).as_posix()

            if _est_fichier_env_sensible(filename):
                laisses_de_cote.append(f"{rel_path} (exclu : fichier sensible)")
                continue
            if filename.lower().endswith(IGNORED_EXTENSIONS):
                continue
            try:
                taille = full_path.stat().st_size
            except OSError:
                laisses_de_cote.append(f"{rel_path} (illisible)")
                continue
            if taille == 0:
                laisses_de_cote.append(f"{rel_path} (fichier vide)")
                continue
            candidats.append((taille, full_path, rel_path))

    candidats.sort(key=lambda item: (-item[0], item[2]))
    selectionnes = [(full_path, rel_path) for _, full_path, rel_path in candidats[:limite]]
    for _, _, rel_path in candidats[limite:]:
        laisses_de_cote.append(f"{rel_path} (au-delà du top {limite})")

    return selectionnes, laisses_de_cote


def _lister_plus_gros_fichiers(racine_demo: Path, limite: int = NB_MAX_FICHIERS) -> list[tuple[Path, str]]:
    """Retourne les `limite` plus gros fichiers texte du dépôt sous forme (chemin_absolu, chemin_relatif)."""
    selectionnes, _ = _selectionner_fichiers_analyse(racine_demo, limite=limite)
    return selectionnes


def _detecter_fonctions_longues_python(lignes: list[str], rel_path: str) -> list[dict]:
    """Détecte les fonctions Python dépassant SEUIL_LIGNES_FONCTION lignes (gère les signatures multilignes)."""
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

        prof_paren = 0
        sig_end = i
        k = i
        signature_terminee = False
        while k < total:
            sans_commentaire = lignes[k].split("#", 1)[0]
            prof_paren += sans_commentaire.count("(") - sans_commentaire.count(")")
            sig_end = k
            if prof_paren <= 0 and sans_commentaire.rstrip().endswith(":"):
                signature_terminee = True
                break
            k += 1

        if not signature_terminee:
            i += 1
            continue

        fin = sig_end + 1
        j = sig_end + 1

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
                    "categorie": "qualite",
                    "source_type": "regle",
                    "titre": f"Fonction volumineuse : {nom_fn}()",
                    "gravite": GRAVITE_PAR_TYPE["fonction_longue"],
                    "file": rel_path,
                    "start_line": debut,
                    "end_line": fin,
                    "extrait": _creer_extrait(lignes, debut, debut + 1),
                    "description": f"La fonction '{nom_fn}()' fait {longueur} lignes (> {SEUIL_LIGNES_FONCTION}).",
                    "explication": (
                        f"La fonction '{nom_fn}()' fait {longueur} lignes : cela ne prouve pas un bug, "
                        "mais concentre beaucoup de logique et complique la lecture, les tests et la maintenance."
                    ),
                    "correction": f"Découper '{nom_fn}()' en sous-fonctions courtes avec une responsabilité claire.",
                }
            )
        i = max(j, i + 1)

    return signaux


def _match_debut_fonction_accolades(lignes: list[str], index: int) -> tuple[str, int] | None:
    """Retourne (nom_fonction, index_ligne_accolade) pour une fonction PHP/JS/TS ou fléchée."""
    ligne = lignes[index]
    match = REGEX_FN_ACCOLADES.match(ligne) or REGEX_FN_ARROW_SINGLE.match(ligne)
    if match:
        return match.group(1), index

    match_ml = REGEX_FN_ARROW_MULTILINE_START.match(ligne)
    if not match_ml:
        return None

    prof_paren = 0
    limite = min(len(lignes), index + 15)
    for k in range(index, limite):
        courante = lignes[k]
        prof_paren += courante.count("(") - courante.count(")")
        if prof_paren <= 0:
            reste = re.sub(r"//.*$", "", courante)
            if re.search(r"=>\s*\{", reste):
                return match_ml.group(1), k
            if "=>" in reste and k + 1 < len(lignes) and lignes[k + 1].lstrip().startswith("{"):
                return match_ml.group(1), k + 1
            return None
    return None


def _detecter_fonctions_longues_accolades(lignes: list[str], rel_path: str) -> list[dict]:
    """Détecte les fonctions PHP/JS/TS (classiques et fléchées) dépassant SEUIL_LIGNES_FONCTION lignes."""
    signaux: list[dict] = []
    i = 0
    total = len(lignes)

    while i < total:
        trouve = _match_debut_fonction_accolades(lignes, i)
        if not trouve:
            i += 1
            continue

        nom_fn, index_accolade = trouve
        debut = i + 1
        profondeur = 0
        accolade_trouvee = False
        fin = debut
        j = index_accolade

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
                    "categorie": "qualite",
                    "source_type": "regle",
                    "titre": f"Fonction volumineuse : {nom_fn}()",
                    "gravite": GRAVITE_PAR_TYPE["fonction_longue"],
                    "file": rel_path,
                    "start_line": debut,
                    "end_line": fin,
                    "extrait": _creer_extrait(lignes, debut, debut + 1),
                    "description": f"La fonction '{nom_fn}()' fait {longueur} lignes (> {SEUIL_LIGNES_FONCTION}).",
                    "explication": (
                        f"La fonction '{nom_fn}()' fait {longueur} lignes : cela n'empêche pas le code de tourner, "
                        "mais rend les revues de code, tests et évolutions plus délicats."
                    ),
                    "correction": f"Extraire la logique secondaire de '{nom_fn}()' dans des fonctions ou méthodes dédiées.",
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
    rel_lower = rel_path.lower()
    est_feuille_style = rel_lower.endswith(STYLESHEET_EXTENSIONS)

    # 1. Fonctions de plus de 40 lignes (ignoré sur les feuilles de style CSS)
    if not est_feuille_style:
        if rel_lower.endswith(".py"):
            signaux.extend(_detecter_fonctions_longues_python(lignes, rel_path))
        else:
            signaux.extend(_detecter_fonctions_longues_accolades(lignes, rel_path))

    occurrences_lignes: dict[str, list[int]] = defaultdict(list)

    for numero_ligne, ligne in enumerate(lignes, start=1):
        # 2. Lignes dépassant 120 caractères (ignoré sur CSS : règles compactes valides)
        if not est_feuille_style and len(ligne) > SEUIL_LONGUEUR_LIGNE:
            signaux.append(
                {
                    "type": "ligne_longue",
                    "categorie": "qualite",
                    "source_type": "regle",
                    "titre": f"Ligne longue ({len(ligne)} caractères)",
                    "gravite": GRAVITE_PAR_TYPE["ligne_longue"],
                    "file": rel_path,
                    "start_line": numero_ligne,
                    "end_line": numero_ligne,
                    "extrait": _creer_extrait(lignes, numero_ligne, numero_ligne),
                    "description": f"Ligne de {len(ligne)} caractères (> {SEUIL_LONGUEUR_LIGNE}).",
                    "explication": (
                        f"Cette ligne dépasse {SEUIL_LONGUEUR_LIGNE} caractères ({len(ligne)}) : "
                        "le code fonctionne, mais la lecture et les diffs Git sont moins confortables."
                    ),
                    "correction": "Couper l'expression sur plusieurs lignes ou extraire une variable intermédiaire.",
                }
            )

        # 3. Marqueurs TODO / FIXME / HACK dans les commentaires
        match_dette = REGEX_TODO_COMMENTAIRE.search(ligne)
        if match_dette:
            mot_cle = match_dette.group(1).upper()
            grav_dette = "moyenne" if mot_cle in {"FIXME", "HACK"} else "faible"
            titre_dette = (
                "Contournement temporaire (HACK)"
                if mot_cle == "HACK"
                else "Correctif en attente (FIXME)"
                if mot_cle == "FIXME"
                else "Tâche restante (TODO)"
            )
            signaux.append(
                {
                    "type": "marqueur_dette",
                    "categorie": "avertissement",
                    "source_type": "regle",
                    "titre": titre_dette,
                    "gravite": grav_dette,
                    "file": rel_path,
                    "start_line": numero_ligne,
                    "end_line": numero_ligne,
                    "extrait": _creer_extrait(lignes, numero_ligne, numero_ligne),
                    "description": f"Commentaire '{mot_cle}' détecté.",
                    "explication": (
                        f"Un marqueur '{mot_cle}' indique un point inachevé ou temporaire "
                        "qui pourrait cacher un comportement incomplet."
                    ),
                    "correction": "Vérifier si la tâche décrite est toujours nécessaire, la traiter ou retirer le commentaire obsolète.",
                }
            )

        # Collecte des lignes significatives pour repérer les répétitions (hors CSS déclaratif)
        if not est_feuille_style:
            ligne_norm = ligne.strip()
            if len(ligne_norm) >= 12:
                occurrences_lignes[ligne_norm].append(numero_ligne)

    # 4. Lignes identiques répétées 3 fois ou plus (hors CSS déclaratif)
    if not est_feuille_style:
        for contenu_ligne, numeros in occurrences_lignes.items():
            if len(numeros) >= SEUIL_REPETITIONS_LIGNE:
                apercu = contenu_ligne[:60] + ("…" if len(contenu_ligne) > 60 else "")
                signaux.append(
                    {
                        "type": "ligne_dupliquee",
                        "categorie": "qualite",
                        "source_type": "regle",
                        "titre": f"Ligne répétée {len(numeros)} fois",
                        "gravite": GRAVITE_PAR_TYPE["ligne_dupliquee"],
                        "file": rel_path,
                        "start_line": numeros[0],
                        "end_line": numeros[-1],
                        "extrait": _creer_extrait(lignes, numeros[0], numeros[0]),
                        "description": f"Ligne répétée {len(numeros)} fois : `{apercu}`.",
                        "explication": (
                            f"La même instruction apparaît {len(numeros)} fois dans ce fichier, "
                            "ce qui augmente le risque d'oubli lors d'une modification."
                        ),
                        "correction": "Factoriser ce bloc répété dans une fonction utilitaire ou une boucle.",
                    }
                )

    return signaux


def _calculer_score(signaux: list[dict], nb_lignes_analysees: int = 200) -> int:
    """Calcule un score (0-100) selon la gravité des règles et la taille du code analysé."""
    if not signaux:
        return 100
    poids_total = 0.0
    for signal in signaux:
        gravite = str(signal.get("gravite") or GRAVITE_PAR_TYPE.get(signal.get("type", ""), "indeterminee")).lower()
        poids_total += POIDS_GRAVITE.get(gravite, 0.0)
    facteur_taille = max(1.0, nb_lignes_analysees / 200.0)
    penalite = poids_total / facteur_taille
    return max(0, min(100, round(100.0 - penalite)))


def _preparer_extraits_pour_ia(
    fichiers_a_analyser: list[tuple[Path, str]],
) -> tuple[list[dict], list[str], dict[str, int]]:
    """Prépare des extraits bornés (jamais .env*) et le nombre réel de lignes par fichier."""
    extraits: list[dict] = []
    laisses_ia: list[str] = []
    lignes_par_fichier: dict[str, int] = {}
    budget = MAX_CHARS_QUALITE_GROQ

    for full_path, rel_path in fichiers_a_analyser:
        if _est_tout_fichier_env(rel_path):
            laisses_ia.append(f"{rel_path} (non envoyé à l'IA : fichier .env)")
            continue
        try:
            texte = full_path.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        lignes = texte.splitlines()
        total_lines = len(lignes)
        if total_lines == 0:
            continue
        lignes_par_fichier[rel_path] = total_lines

        if budget <= 0:
            laisses_ia.append(f"{rel_path} (non envoyé à l'IA : limite de taille atteinte)")
            continue

        limite_locale = min(MAX_CHARS_PAR_FICHIER_GROQ, budget)
        if len(texte) > limite_locale:
            extrait = texte[:limite_locale]
            end_line = max(1, extrait.count("\n") + 1)
            tronque = True
        else:
            extrait = texte
            end_line = total_lines
            tronque = False

        budget -= len(extrait)
        extraits.append(
            {
                "file": rel_path,
                "start_line": 1,
                "end_line": min(end_line, total_lines),
                "total_lines": total_lines,
                "tronque": tronque,
                "content": extrait,
            }
        )

    return extraits, laisses_ia, lignes_par_fichier


def analyser_qualite(repo_id: str, fichier_cible: str = "") -> dict:
    """Analyse la qualité du code par règles et prépare les extraits bornés pour Groq.

    Args:
        repo_id: Identifiant du dépôt indexé.
        fichier_cible: Chemin relatif optionnel d'un fichier spécifique à analyser.

    Returns:
        Dictionnaire conservant les clés historiques (`fichier`, `signaux`,
        `score_qualite`, `nb_signaux`) et ajoutant les métadonnées de couverture
        et d'extraits (`nb_fichiers_analyses`, `nb_lignes_analysees`,
        `fichiers_analyses`, `fichiers_laisses_de_cote`, `extraits_pour_ia`,
        `lignes_par_fichier`, `fichiers_non_envoyes_ia`).
    """
    racine_demo = _resoudre_dossier_repo(repo_id)
    if racine_demo is None:
        return {
            "fichier": "",
            "signaux": [],
            "score_qualite": 100,
            "nb_signaux": 0,
            "nb_fichiers_analyses": 0,
            "nb_lignes_analysees": 0,
            "fichiers_analyses": [],
            "fichiers_laisses_de_cote": [],
            "fichiers_non_envoyes_ia": [],
            "extraits_pour_ia": [],
            "lignes_par_fichier": {},
        }
    cible_norm = (fichier_cible or "").strip().replace("\\", "/").lstrip("./")
    if cible_norm and _est_fichier_env_sensible(cible_norm):
        return {
            "fichier": cible_norm,
            "signaux": [],
            "score_qualite": 100,
            "nb_signaux": 0,
            "nb_fichiers_analyses": 0,
            "nb_lignes_analysees": 0,
            "fichiers_analyses": [],
            "fichiers_laisses_de_cote": [f"{cible_norm} (exclu : fichier sensible)"],
            "fichiers_non_envoyes_ia": [f"{cible_norm} (exclu : fichier .env)"],
            "extraits_pour_ia": [],
            "lignes_par_fichier": {},
        }

    fichiers_a_analyser: list[tuple[Path, str]] = []
    laisses_de_cote: list[str] = []
    etiquette_fichier = cible_norm if cible_norm else f"{racine_demo.name}/ (top {NB_MAX_FICHIERS})"

    if cible_norm:
        chemin_cible = (racine_demo / cible_norm).resolve()
        if racine_demo.is_dir() and chemin_cible.is_relative_to(racine_demo) and chemin_cible.is_file():
            fichiers_a_analyser.append((chemin_cible, cible_norm))
    else:
        fichiers_a_analyser, laisses_de_cote = _selectionner_fichiers_analyse(
            racine_demo,
            limite=NB_MAX_FICHIERS,
        )

    signaux: list[dict] = []
    nb_lignes_analysees = 0
    fichiers_analyses: list[str] = []
    for full_path, rel_path in fichiers_a_analyser:
        fichiers_analyses.append(rel_path)
        try:
            nb_lignes_analysees += len(full_path.read_text(encoding="utf-8", errors="ignore").splitlines())
        except OSError:
            pass
        signaux.extend(_analyser_fichier(full_path, rel_path))

    extraits_pour_ia, non_envoyes_ia, lignes_par_fichier = _preparer_extraits_pour_ia(fichiers_a_analyser)

    return {
        "fichier": etiquette_fichier,
        "signaux": signaux,
        "score_qualite": _calculer_score(signaux, nb_lignes_analysees=nb_lignes_analysees),
        "nb_signaux": len(signaux),
        "nb_fichiers_analyses": len(fichiers_analyses),
        "nb_lignes_analysees": nb_lignes_analysees,
        "fichiers_analyses": fichiers_analyses,
        "fichiers_laisses_de_cote": laisses_de_cote,
        "fichiers_non_envoyes_ia": non_envoyes_ia,
        "extraits_pour_ia": extraits_pour_ia,
        "lignes_par_fichier": lignes_par_fichier,
    }

