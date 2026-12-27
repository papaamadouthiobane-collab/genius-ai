"""Outil de suggestion de tests : détecte les tests existants et les zones à couvrir."""

from __future__ import annotations

import json
import os
import re
from pathlib import Path

from agent.tools.search import chercher_code

# Validation stricte de repo_id
REGEX_REPO_ID = re.compile(r"^[A-Za-z0-9_-]+$")

# Dossier racine du dépôt analysé
DOSSIER_DEMO_REPO = Path("demo-repo")

# Nombre d'extraits liés récupérés via la recherche sémantique
NB_EXTRAITS_LIES = 5
MAX_FICHIERS_LIES = 6
MAX_CHARS_CODE_CIBLE = 12000
MAX_CHARS_EXTRAIT_LIE = 3000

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


def _est_fichier_env_sensible(path_or_name: str) -> bool:
    """Retourne True pour .env et .env.* sauf .env.example."""
    name = Path(path_or_name.replace("\\", "/")).name.lower()
    if name == ".env.example":
        return False
    return name == ".env" or name.startswith(".env.")


def _est_tout_fichier_env(path_or_name: str) -> bool:
    """Retourne True pour tout fichier .env ou .env.* (y compris .env.example) pour ne jamais l'envoyer à Groq."""
    name = Path(path_or_name.replace("\\", "/")).name.lower()
    return name == ".env" or name.startswith(".env.")


def _detecter_framework_test(racine_demo: Path, fichier_cible: str) -> str:
    """Détecte le framework de test adapté au langage et aux dépendances réelles du projet."""
    ext = Path(fichier_cible).suffix.lower()
    if ext == ".php":
        return "PHPUnit"
    if ext == ".py":
        return "pytest"
    if ext in {".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs"}:
        candidats_pkg: list[Path] = [racine_demo / "package.json"]
        if racine_demo.is_dir():
            candidats_pkg.extend(sorted(racine_demo.glob("*/package.json"))[:3])
        for pkg_path in candidats_pkg:
            if not pkg_path.is_file() or not pkg_path.resolve().is_relative_to(racine_demo):
                continue
            try:
                data = json.loads(pkg_path.read_text(encoding="utf-8", errors="ignore"))
            except (OSError, json.JSONDecodeError):
                continue
            if not isinstance(data, dict):
                continue
            deps: dict[str, str] = {}
            for section in ("devDependencies", "dependencies"):
                bloc = data.get(section)
                if isinstance(bloc, dict):
                    deps.update({str(k).lower(): str(v) for k, v in bloc.items()})
            script_test = str((data.get("scripts") or {}).get("test", "")).lower()
            texte_detection = " ".join(deps.keys()) + " " + script_test
            if "vitest" in texte_detection:
                return "Vitest"
            if "jest" in texte_detection:
                return "Jest"
            if "mocha" in texte_detection:
                return "Mocha"
            if "ava" in deps or re.search(r"\bava\b", script_test):
                return "AVA"
            if "playwright" in texte_detection:
                return "Playwright"
            if "cypress" in texte_detection:
                return "Cypress"
            if "node --test" in script_test or "node:test" in script_test:
                return "node:test"
        return "JavaScript (outil de test non détecté dans package.json)"
    return "inconnu"


def _extraire_bloc_methode(
    chemin_cible: Path,
    rel_path: str,
    nom_methode: str,
) -> dict | None:
    """Extrait le code réel d'une méthode précise (Python, PHP, JS/TS) avec ses numéros de lignes."""
    if not nom_methode or not chemin_cible.is_file() or _est_tout_fichier_env(rel_path):
        return None
    try:
        lignes = chemin_cible.read_text(encoding="utf-8", errors="ignore").splitlines()
    except OSError:
        return None

    cible_lower = nom_methode.lower()
    ext = chemin_cible.suffix.lower()

    if ext == ".py":
        regex_py = re.compile(r"^(\s*)(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(")
        for i, ligne in enumerate(lignes):
            match = regex_py.match(ligne)
            if not match or match.group(2).lower() != cible_lower:
                continue
            indent_def = len(match.group(1))
            debut = i + 1
            prof_paren = 0
            sig_end = i
            k = i
            while k < len(lignes):
                sans_comm = lignes[k].split("#", 1)[0]
                prof_paren += sans_comm.count("(") - sans_comm.count(")")
                sig_end = k
                if prof_paren <= 0 and sans_comm.rstrip().endswith(":"):
                    break
                k += 1
            fin = sig_end + 1
            j = sig_end + 1
            while j < len(lignes):
                strip = lignes[j].strip()
                if strip and not strip.startswith("#"):
                    indent_courant = len(lignes[j]) - len(lignes[j].lstrip(" \t"))
                    if indent_courant <= indent_def:
                        break
                    fin = j + 1
                j += 1
            # Inclut les décorateurs immédiatement au-dessus
            debut_idx = debut - 1
            while debut_idx > 0 and lignes[debut_idx - 1].lstrip().startswith("@"):
                debut_idx -= 1
            extrait = "\n".join(lignes[debut_idx:fin])[:MAX_CHARS_CODE_CIBLE]
            return {
                "name": match.group(2),
                "file": rel_path,
                "start_line": debut_idx + 1,
                "end_line": fin,
                "code": extrait,
            }
        return None

    regex_fn = re.compile(
        r"^\s*(?:public\s+|protected\s+|private\s+|static\s+|async\s+|export\s+(?:default\s+)?)*function\s+([A-Za-z_][A-Za-z0-9_]*)\s*\("
    )
    regex_arrow = re.compile(
        r"^\s*(?:export\s+(?:default\s+)?)?(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][A-Za-z0-9_$]*)(?:\s*:\s*[^=]+)?\s*=>\s*\{"
    )
    for i, ligne in enumerate(lignes):
        match = regex_fn.match(ligne) or regex_arrow.match(ligne)
        if not match or match.group(1).lower() != cible_lower:
            continue
        debut = i + 1
        prof = 0
        accolade_trouvee = False
        fin = debut
        j = i
        while j < len(lignes):
            courante = re.sub(r"//.*$", "", lignes[j])
            prof += courante.count("{")
            if courante.count("{") > 0:
                accolade_trouvee = True
            prof -= courante.count("}")
            fin = j + 1
            if accolade_trouvee and prof <= 0:
                break
            j += 1
        extrait = "\n".join(lignes[i:fin])[:MAX_CHARS_CODE_CIBLE]
        return {
            "name": match.group(1),
            "file": rel_path,
            "start_line": debut,
            "end_line": fin,
            "code": extrait,
        }
    return None


def _lire_code_fichier_complet(chemin_cible: Path, rel_path: str) -> dict | None:
    """Lit un fichier cible (borné) avec sa plage de lignes réelle."""
    if not chemin_cible.is_file() or _est_tout_fichier_env(rel_path):
        return None
    try:
        texte = chemin_cible.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return None
    lignes = texte.splitlines()
    if len(texte) > MAX_CHARS_CODE_CIBLE:
        tronque = texte[:MAX_CHARS_CODE_CIBLE]
        fin = max(1, tronque.count("\n") + 1)
        code = tronque
    else:
        fin = max(1, len(lignes))
        code = texte
    return {
        "name": "",
        "file": rel_path,
        "start_line": 1,
        "end_line": fin,
        "code": code,
    }


def _lire_extrait_fichier(full_path: Path, rel_path: str, raison: str) -> dict | None:
    """Lit un fichier lié de façon sécurisée (jamais .env* ni binaire)."""
    if not full_path.is_file() or _est_tout_fichier_env(rel_path):
        return None
    try:
        texte = full_path.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return None
    if not texte.strip():
        return None
    lignes = texte.splitlines()
    if len(texte) > MAX_CHARS_EXTRAIT_LIE:
        contenu = texte[:MAX_CHARS_EXTRAIT_LIE]
        fin = max(1, contenu.count("\n") + 1)
    else:
        contenu = texte
        fin = max(1, len(lignes))
    return {
        "file": rel_path,
        "start_line": 1,
        "end_line": fin,
        "raison": raison,
        "content": contenu,
    }


def _pluraliser_table_naive(nom_modele: str) -> str:
    """Convertit un nom de modèle PascalCase en nom de table snake_case pluriel simple."""
    snake = re.sub(r"(?<!^)(?=[A-Z])", "_", nom_modele).lower()
    if snake.endswith("y") and len(snake) > 1 and snake[-2] not in "aeiou":
        return f"{snake[:-1]}ies"
    if snake.endswith(("s", "x", "z", "ch", "sh")):
        return f"{snake}es"
    return f"{snake}s"


def _collecter_fichiers_lies(
    repo_id: str,
    racine_demo: Path,
    cible_norm: str,
    chemin_cible: Path,
    code_scope: str,
) -> list[dict]:
    """Collecte les fichiers réellement liés au code ciblé (validation, modèle, migration, imports, sémantique)."""
    lies: list[dict] = []
    vus: set[str] = {cible_norm}

    def ajouter(full_path: Path, raison: str) -> None:
        if len(lies) >= MAX_FICHIERS_LIES:
            return
        try:
            resolu = full_path.resolve()
        except OSError:
            return
        if not resolu.is_relative_to(racine_demo) or not resolu.is_file():
            return
        rel = resolu.relative_to(racine_demo).as_posix()
        if rel in vus or _est_tout_fichier_env(rel) or _est_fichier_test(rel):
            return
        if rel.lower().endswith(IGNORED_EXTENSIONS):
            return
        extrait = _lire_extrait_fichier(resolu, rel, raison)
        if extrait:
            vus.add(rel)
            lies.append(extrait)

    contenu_complet = ""
    try:
        contenu_complet = chemin_cible.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        pass

    # Indexe rapidement les fichiers sources et migrations du dépôt pour résoudre les références locales
    index_par_stem: dict[str, list[Path]] = {}
    migrations: list[Path] = []
    for current_dir, dirnames, filenames in os.walk(racine_demo):
        dirnames[:] = [d for d in dirnames if d not in IGNORED_DIRS]
        for filename in filenames:
            if _est_tout_fichier_env(filename) or filename.lower().endswith(IGNORED_EXTENSIONS):
                continue
            fp = Path(current_dir) / filename
            rel = fp.relative_to(racine_demo).as_posix()
            if _est_fichier_test(rel):
                continue
            index_par_stem.setdefault(fp.stem.lower(), []).append(fp)
            if "migrations/" in rel.lower() and filename.lower().endswith(".php"):
                migrations.append(fp)

    tables_a_chercher: set[str] = set()
    ext = chemin_cible.suffix.lower()

    # 1. PHP / Laravel : imports `use`, FormRequest, Model, Service et migrations liées
    if ext == ".php":
        for match in re.finditer(r"^\s*use\s+([A-Za-z0-9_\\]+)(?:\s+as\s+([A-Za-z0-9_]+))?\s*;", contenu_complet, re.MULTILINE):
            fqcn = match.group(1)
            alias = match.group(2) or fqcn.rsplit("\\", 1)[-1]
            # N'inclut que les dépendances réellement utilisées dans le code ciblé (ex. la méthode store)
            if not re.search(rf"\b{re.escape(alias)}\b", code_scope):
                continue
            if fqcn.startswith("App\\"):
                rel_guess = "app/" + fqcn[4:].replace("\\", "/") + ".php"
                candidat = racine_demo / rel_guess
                if candidat.is_file():
                    raison = "Règles de validation / FormRequest lié" if "Request" in alias else "Classe / modèle lié"
                    ajouter(candidat, raison)
                    if "Models\\" in fqcn:
                        tables_a_chercher.add(_pluraliser_table_naive(alias))
                        try:
                            model_txt = candidat.read_text(encoding="utf-8", errors="ignore")
                            m_tbl = re.search(r"\$table\s*=\s*['\"]([A-Za-z0-9_]+)['\"]", model_txt)
                            if m_tbl:
                                tables_a_chercher.add(m_tbl.group(1).lower())
                        except OSError:
                            pass

        # Recherche par noms de classes (Model / Request / Service) cités directement dans le code ciblé
        for cls_name in dict.fromkeys(re.findall(r"\b([A-Z][A-Za-z0-9_]+)\b", code_scope)):
            if len(lies) >= MAX_FICHIERS_LIES:
                break
            if cls_name in {"Request", "Response", "JsonResponse", "Collection", "Exception", "Throwable", "Controller"}:
                continue
            for fp in index_par_stem.get(cls_name.lower(), []):
                rel = fp.relative_to(racine_demo).as_posix()
                if "models/" in rel.lower():
                    ajouter(fp, f"Modèle '{cls_name}' utilisé")
                    tables_a_chercher.add(_pluraliser_table_naive(cls_name))
                    try:
                        model_txt = fp.read_text(encoding="utf-8", errors="ignore")
                        m_tbl = re.search(r"\$table\s*=\s*['\"]([A-Za-z0-9_]+)['\"]", model_txt)
                        if m_tbl:
                            tables_a_chercher.add(m_tbl.group(1).lower())
                    except OSError:
                        pass
                elif "requests/" in rel.lower():
                    ajouter(fp, f"Règles de validation '{cls_name}'")
                elif "services/" in rel.lower() or "repositories/" in rel.lower():
                    ajouter(fp, f"Service lié '{cls_name}'")

        # Migrations correspondant aux tables détectées
        for tbl in sorted(tables_a_chercher):
            if len(lies) >= MAX_FICHIERS_LIES:
                break
            motif_tbl = re.compile(rf"['\"]{re.escape(tbl)}['\"]", re.IGNORECASE)
            for mig in sorted(migrations):
                if tbl in mig.name.lower():
                    ajouter(mig, f"Migration de la table '{tbl}'")
                    break
                try:
                    if motif_tbl.search(mig.read_text(encoding="utf-8", errors="ignore")):
                        ajouter(mig, f"Migration liée à la table '{tbl}'")
                        break
                except OSError:
                    continue

    # 2. JS/TS : imports relatifs `./...` ou `../...`
    elif ext in {".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs"}:
        for match in re.finditer(r"(?:from|require\()\s*['\"](\.{1,2}/[^'\"]+)['\"]", contenu_complet):
            imp = match.group(1)
            base = (chemin_cible.parent / imp)
            for suffixe in ("", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", "/index.ts", "/index.js"):
                candidat = Path(str(base) + suffixe)
                if candidat.is_file():
                    ajouter(candidat, f"Module importé '{imp}'")
                    break

    # 3. Python : imports relatifs / modules locaux
    elif ext == ".py":
        for match in re.finditer(r"^\s*from\s+([A-Za-z0-9_.]+)\s+import\s+([^\n#]+)", contenu_complet, re.MULTILINE):
            module = match.group(1)
            noms_importes = [n.strip().split(" as ")[-1].strip() for n in match.group(2).split(",")]
            if not any(n and re.search(rf"\b{re.escape(n)}\b", code_scope) for n in noms_importes):
                continue
            rel_mod = module.lstrip(".").replace(".", "/")
            for candidat in (
                racine_demo / f"{rel_mod}.py",
                chemin_cible.parent / f"{rel_mod}.py",
            ):
                if candidat.is_file():
                    ajouter(candidat, f"Module Python lié '{module}'")
                    break

    # 4. Complément sémantique via chercher_code si des places restent
    if len(lies) < MAX_FICHIERS_LIES and repo_id:
        requete = f"{cible_norm} {Path(cible_norm).stem} {code_scope[:200]}".strip()
        for extrait in chercher_code(repo_id, requete, k=NB_EXTRAITS_LIES):
            if len(lies) >= MAX_FICHIERS_LIES:
                break
            fichier = str(extrait.get("file", "")).replace("\\", "/")
            if not fichier or fichier in vus or _est_tout_fichier_env(fichier) or _est_fichier_test(fichier):
                continue
            fp = (racine_demo / fichier).resolve()
            if not fp.is_relative_to(racine_demo) or not fp.is_file():
                continue
            contenu_extrait = str(extrait.get("content", ""))
            if not contenu_extrait.strip():
                continue
            vus.add(fichier)
            lies.append(
                {
                    "file": fichier,
                    "start_line": int(extrait.get("start_line", 1)),
                    "end_line": int(extrait.get("end_line", 1)),
                    "raison": f"Code lié au fichier cible '{cible_norm}'",
                    "content": contenu_extrait[:MAX_CHARS_EXTRAIT_LIE],
                }
            )

    return lies[:MAX_FICHIERS_LIES]


def _filtrer_tests_lies(
    racine_demo: Path,
    tous_tests: list[str],
    cible_norm: str,
    nom_methode: str = "",
) -> list[str]:
    """Ne retourne que les fichiers de test réellement liés au fichier cible (et à la méthode si précisée)."""
    if not tous_tests or not cible_norm:
        return []

    nom_fichier = Path(cible_norm).name.lower()
    stem = Path(cible_norm).stem
    stem_lower = stem.lower()
    methode_regex = (
        re.compile(rf"(?<![A-Za-z0-9]){re.escape(nom_methode)}(?![A-Za-z0-9])", re.IGNORECASE)
        if nom_methode
        else None
    )
    stem_regex = re.compile(rf"\b{re.escape(stem)}\b", re.IGNORECASE) if len(stem) >= 3 else None

    lies: list[str] = []
    for rel_test in tous_tests:
        if _est_tout_fichier_env(rel_test):
            continue
        test_stem_lower = Path(rel_test).stem.lower()
        match_nom = bool(stem_lower and len(stem_lower) >= 3 and stem_lower in test_stem_lower)

        fp = (racine_demo / rel_test).resolve()
        contenu = ""
        if fp.is_relative_to(racine_demo) and fp.is_file():
            try:
                contenu = fp.read_text(encoding="utf-8", errors="ignore")
            except OSError:
                contenu = ""

        match_contenu_fichier = (
            nom_fichier in contenu.lower()
            or (stem_regex is not None and bool(stem_regex.search(contenu)))
        )

        if not (match_nom or match_contenu_fichier):
            continue

        if methode_regex is not None:
            if not methode_regex.search(contenu):
                continue

        lies.append(rel_test)

    return lies


def _lister_tests_existants(racine_demo: Path) -> list[str]:
    """Parcourt demo-repo/ et retourne la liste triée des fichiers de test existants."""
    if not racine_demo.is_dir():
        return []

    tests: list[str] = []
    for current_dir, dirnames, filenames in os.walk(racine_demo):
        dirnames[:] = [d for d in dirnames if d not in IGNORED_DIRS]

        for filename in filenames:
            if _est_fichier_env_sensible(filename):
                continue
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


def _resoudre_dossier_repo(repo_id: str) -> Path | None:
    """Retourne demo-repo-{repo_id}/ si ce dossier existe, sinon demo-repo/ (None si repo_id invalide)."""
    if not repo_id or not REGEX_REPO_ID.fullmatch(repo_id):
        return None
    candidat = Path(f"demo-repo-{repo_id}").resolve()
    if candidat.is_dir():
        return candidat
    return DOSSIER_DEMO_REPO.resolve()


def suggerer_tests(repo_id: str, fichier_cible: str, nom_methode: str = "") -> dict:
    """Identifie les tests existants liés, le code réel ciblé, les fichiers liés et les suggestions.

    Args:
        repo_id: Identifiant du dépôt indexé dans `indexes/{repo_id}`.
        fichier_cible: Chemin relatif du fichier cible dans le dépôt.
        nom_methode: Nom optionnel d'une méthode précise à analyser.

    Returns:
        Dictionnaire contenant les clés historiques (`fichier_cible`, `tests_existants`,
        `zones_a_tester`, `suggestions`) ainsi que des métadonnées utiles à l'orchestrateur
        (`fichier_existe`, `methode_cible`, `methode_trouvee`, `framework_test`,
        `code_cible`, `fichiers_lies`).
    """
    cible_norm = (fichier_cible or "").strip().replace("\\", "/").lstrip("./")
    methode_clean = (nom_methode or "").strip().rstrip("()")
    racine_demo = _resoudre_dossier_repo(repo_id)
    if racine_demo is None:
        return {
            "fichier_cible": "",
            "fichier_existe": False,
            "methode_cible": methode_clean,
            "methode_trouvee": False if methode_clean else None,
            "framework_test": "inconnu",
            "code_cible": None,
            "fichiers_lies": [],
            "tests_existants": [],
            "zones_a_tester": [],
            "suggestions": [],
        }

    tous_tests = _lister_tests_existants(racine_demo)

    if not cible_norm or _est_fichier_env_sensible(cible_norm):
        return {
            "fichier_cible": "" if not cible_norm else cible_norm,
            "fichier_existe": False,
            "methode_cible": methode_clean,
            "methode_trouvee": False if methode_clean else None,
            "framework_test": "inconnu",
            "code_cible": None,
            "fichiers_lies": [],
            "tests_existants": [],
            "zones_a_tester": [],
            "suggestions": [],
        }

    # Vérification de sécurité pour éviter toute traversée de répertoire
    chemin_cible = (racine_demo / cible_norm).resolve()
    cible_valide = chemin_cible.is_relative_to(racine_demo) and chemin_cible.is_file()
    framework_test = _detecter_framework_test(racine_demo, cible_norm)

    if not cible_valide:
        return {
            "fichier_cible": cible_norm,
            "fichier_existe": False,
            "methode_cible": methode_clean,
            "methode_trouvee": False if methode_clean else None,
            "framework_test": framework_test,
            "code_cible": None,
            "fichiers_lies": [],
            "tests_existants": [],
            "zones_a_tester": [],
            "suggestions": [],
        }

    tests_lies = _filtrer_tests_lies(racine_demo, tous_tests, cible_norm, methode_clean)

    # Si une méthode est explicitement demandée, ne traite que celle-ci
    if methode_clean:
        code_cible = _extraire_bloc_methode(chemin_cible, cible_norm, methode_clean)
        if code_cible is None:
            return {
                "fichier_cible": cible_norm,
                "fichier_existe": True,
                "methode_cible": methode_clean,
                "methode_trouvee": False,
                "framework_test": framework_test,
                "code_cible": None,
                "fichiers_lies": [],
                "tests_existants": tests_lies,
                "zones_a_tester": [],
                "suggestions": [],
            }
        methodes_selectionnees: list[tuple[str, int]] = [(code_cible["name"], int(code_cible["start_line"]))]
        methode_trouvee: bool | None = True
    else:
        code_cible = _lire_code_fichier_complet(chemin_cible, cible_norm)
        methodes_selectionnees = _extraire_methodes(chemin_cible)
        methode_trouvee = None

    zones_a_tester: list[dict] = []
    suggestions: list[str] = []
    cles_zones: set[tuple[str, int, int]] = set()

    def ajouter_suggestion(texte: str) -> None:
        if texte not in suggestions:
            suggestions.append(texte)

    # 1. Inspecte les méthodes retenues (la méthode ciblée ou tout le fichier)
    for nom_m, ligne in methodes_selectionnees:
        cle_zone = (cible_norm, ligne, ligne)
        if cle_zone not in cles_zones:
            cles_zones.add(cle_zone)
            zones_a_tester.append(
                {
                    "file": cible_norm,
                    "start_line": ligne,
                    "end_line": ligne,
                    "raison": f"Méthode '{nom_m}()' détectée dans le fichier cible",
                }
            )
        for item in _generer_suggestions_methode(nom_m):
            ajouter_suggestion(item)

    # 2. Collecte les fichiers réellement liés au code ciblé (validation, modèle, migration, imports, sémantique)
    code_scope = code_cible["code"] if code_cible else ""
    fichiers_lies = _collecter_fichiers_lies(repo_id, racine_demo, cible_norm, chemin_cible, code_scope)

    for lie in fichiers_lies:
        fichier = str(lie.get("file", "")).replace("\\", "/")
        debut = int(lie.get("start_line", 1))
        fin = int(lie.get("end_line", debut))
        cle_zone = (fichier, debut, fin)
        if cle_zone in cles_zones:
            continue
        cles_zones.add(cle_zone)
        zones_a_tester.append(
            {
                "file": fichier,
                "start_line": debut,
                "end_line": fin,
                "raison": str(lie.get("raison", f"Code lié au fichier cible '{cible_norm}'")),
            }
        )

    # 3. Signale l'absence éventuelle d'un test lié au fichier ou à la méthode
    if not tests_lies:
        cible_label = f"{cible_norm}::{methode_clean}()" if methode_clean else cible_norm
        ajouter_suggestion(
            f"Créer un test dédié pour '{cible_label}' (aucun test correspondant détecté)."
        )

    if not suggestions:
        ajouter_suggestion(
            f"Ajouter des tests unitaires et d'intégration pour vérifier le comportement de '{cible_norm}'."
        )

    return {
        "fichier_cible": cible_norm,
        "fichier_existe": True,
        "methode_cible": methode_clean,
        "methode_trouvee": methode_trouvee,
        "framework_test": framework_test,
        "code_cible": code_cible,
        "fichiers_lies": fichiers_lies,
        "tests_existants": tests_lies,
        "zones_a_tester": zones_a_tester,
        "suggestions": suggestions[:12],
    }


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
    if not chemin_cible.is_file() or chemin_cible.suffix.lower() not in {".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs"}:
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

    Returns:
        Dictionnaire de la forme :
        {
            "tests_existants": list[str],
            "zones_a_tester": [
                {"file": str, "start_line": int, "end_line": int, "raison": str}
            ],
            "suggestions_globales": list[str],
            "nb_fichiers_analyses": int,
        }
    """
    racine_demo = _resoudre_dossier_repo(repo_id)
    if racine_demo is None or not racine_demo.is_dir():
        return {
            "tests_existants": [],
            "zones_a_tester": [],
            "suggestions_globales": [],
            "nb_fichiers_analyses": 0,
        }
    tests_existants = _lister_tests_existants(racine_demo)

    fichiers_source: list[tuple[Path, str]] = []
    for current_dir, dirnames, filenames in os.walk(racine_demo):
        dirnames[:] = sorted(d for d in dirnames if d not in EXCLUDED_DIRS_PROJET)

        for filename in sorted(filenames):
            if _est_fichier_env_sensible(filename):
                continue
            lower = filename.lower()
            if lower.endswith(IGNORED_EXTENSIONS) or not lower.endswith(SOURCE_EXTENSIONS_PROJET):
                continue
            if lower.endswith(".blade.php"):
                continue

            full_path = Path(current_dir) / filename
            rel_path = full_path.relative_to(racine_demo).as_posix()
            if _est_fichier_test(rel_path):
                continue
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

        for nom_methode, ligne in methodes[:4]:
            zones_a_tester.append(
                {
                    "file": rel_path,
                    "start_line": ligne,
                    "end_line": ligne,
                    "raison": f"Méthode '{nom_methode}()' détectée dans '{rel_path}'",
                }
            )
            for sug in _generer_suggestions_methode(nom_methode):
                ajouter_suggestion(f"{rel_path} : {sug}")

        if methodes and not a_test_dedie:
            ajouter_suggestion(
                f"Créer un fichier de test dédié pour '{rel_path}' (aucun test correspondant détecté)."
            )

    if not tests_existants and a_analyser:
        ajouter_suggestion(
            "Mettre en place une suite de tests automatisés pour ce projet (aucun fichier de test détecté)."
        )

    return {
        "tests_existants": tests_existants,
        "zones_a_tester": zones_a_tester[:30],
        "suggestions_globales": suggestions_globales[:25],
        "nb_fichiers_analyses": len(a_analyser),
    }
