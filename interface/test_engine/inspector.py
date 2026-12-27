"""Inspection statique d'un projet : langages, frameworks, config, dépendances et suites de tests."""

from __future__ import annotations

import json
import os
import re
from pathlib import Path

from interface.test_engine.cache import (
    compute_repo_fingerprint,
    get_cached_inspection,
    set_cached_inspection,
)
from interface.test_engine.models import ExecutionPlan, ProjectInspection
from interface.test_engine.security import scan_dangerous_patterns

# Images Docker par défaut (surchargeables via variables d'environnement serveur)
DEFAULT_PYTHON_IMAGE = os.getenv("GENIUS_DOCKER_PYTHON_IMAGE", "python:3.12-slim")
DEFAULT_NODE_IMAGE = os.getenv("GENIUS_DOCKER_NODE_IMAGE", "node:20-slim")
DEFAULT_PHP_IMAGE = os.getenv("GENIUS_DOCKER_PHP_IMAGE", "php:8.3-cli-alpine")

IGNORED_DIRS: set[str] = {
    "node_modules",
    "vendor",
    ".git",
    "venv",
    ".venv",
    "__pycache__",
    ".next",
    "dist",
    "build",
    "storage",
}

CONFIG_FILENAMES: set[str] = {
    "package.json",
    "composer.json",
    "pyproject.toml",
    "pytest.ini",
    "setup.cfg",
    "setup.py",
    "requirements.txt",
    "phpunit.xml",
    "phpunit.xml.dist",
    "jest.config.js",
    "jest.config.ts",
    "jest.config.mjs",
    "jest.config.cjs",
    "vitest.config.js",
    "vitest.config.ts",
    "vitest.config.mjs",
    "tsconfig.json",
    "vite.config.js",
    "vite.config.ts",
}

REGEX_TEST_PY = re.compile(r"(^test_.*\.py$|_test\.py$)", re.IGNORECASE)
REGEX_TEST_JS = re.compile(r"\.(?:test|spec)\.(?:js|jsx|ts|tsx|mjs|cjs)$", re.IGNORECASE)
REGEX_TEST_PHP = re.compile(r"Test\.php$", re.IGNORECASE)

TEST_DIR_NAMES: set[str] = {"tests", "test", "__tests__"}

# Scripts npm reconnus comme suites de tests (et non comme placeholders par défaut)
INVALID_NPM_TEST_SCRIPT = re.compile(
    r"no test specified|echo\s+[\"']?error",
    re.IGNORECASE,
)


def _detect_language(rel_path: str) -> str | None:
    lower = rel_path.lower()
    if lower.endswith(".py"):
        return "python"
    if lower.endswith((".ts", ".tsx")):
        return "typescript"
    if lower.endswith((".js", ".jsx", ".mjs", ".cjs")):
        return "javascript"
    if lower.endswith(".php"):
        return "php"
    return None


def _is_real_test_file(rel_path: str) -> str | None:
    """Retourne le langage du fichier s'il s'agit d'un vrai fichier de test, sinon None."""
    p = Path(rel_path)
    name = p.name
    lower_dirs = {part.lower() for part in p.parts[:-1]}

    if name.lower().endswith(".py") and (REGEX_TEST_PY.search(name) or ("tests" in lower_dirs and name != "__init__.py" and name != "conftest.py")):
        return "python"
    if name.lower().endswith((".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs")) and (REGEX_TEST_JS.search(name) or ("__tests__" in lower_dirs)):
        return "javascript"
    if name.lower().endswith(".php") and (REGEX_TEST_PHP.search(name) or ("tests" in lower_dirs and name not in {"TestCase.php", "CreatesApplication.php"})):
        return "php"
    return None


def _parse_python_requirements(root: Path, rel_files: list[str]) -> tuple[list[str], bool]:
    """Extrait les dépendances Python déclarées et détecte si pytest est configuré/listé."""
    deps: list[str] = []
    uses_pytest = False

    for rel in rel_files:
        lower = rel.lower()
        name = Path(rel).name.lower()
        if name in {"pytest.ini", "conftest.py"}:
            uses_pytest = True
        if name == "requirements.txt" or lower.endswith("/requirements.txt"):
            try:
                content = (root / rel).read_text(encoding="utf-8", errors="ignore")
            except OSError:
                continue
            for line in content.splitlines():
                clean = line.split("#", 1)[0].strip()
                if not clean or clean.startswith("-"):
                    continue
                pkg = re.split(r"[=<>!~\[;]", clean, maxsplit=1)[0].strip()
                if pkg and pkg not in deps:
                    deps.append(pkg)
                if pkg.lower() == "pytest":
                    uses_pytest = True
        elif name in {"pyproject.toml", "setup.cfg"}:
            try:
                content = (root / rel).read_text(encoding="utf-8", errors="ignore")
            except OSError:
                continue
            if "pytest" in content.lower():
                uses_pytest = True
                if "pytest" not in deps:
                    deps.append("pytest")

    return deps, uses_pytest


def _parse_js_package_json(root: Path, pkg_rel: str) -> tuple[list[str], dict[str, str], str]:
    deps: list[str] = []
    scripts: dict[str, str] = {}
    framework_hint = ""
    try:
        data = json.loads((root / pkg_rel).read_text(encoding="utf-8", errors="ignore"))
    except (OSError, json.JSONDecodeError):
        return deps, scripts, framework_hint

    for section in ("dependencies", "devDependencies"):
        block = data.get(section)
        if isinstance(block, dict):
            for name in block:
                if name not in deps:
                    deps.append(name)

    raw_scripts = data.get("scripts")
    if isinstance(raw_scripts, dict):
        scripts = {str(k): str(v) for k, v in raw_scripts.items()}

    deps_lower = {d.lower() for d in deps}
    if "vitest" in deps_lower or "vitest" in scripts.get("test", "").lower():
        framework_hint = "vitest"
    elif "jest" in deps_lower or "jest" in scripts.get("test", "").lower():
        framework_hint = "jest"

    return deps, scripts, framework_hint


def _parse_composer_json(root: Path, composer_rel: str) -> tuple[list[str], str]:
    deps: list[str] = []
    framework_hint = ""
    try:
        data = json.loads((root / composer_rel).read_text(encoding="utf-8", errors="ignore"))
    except (OSError, json.JSONDecodeError):
        return deps, framework_hint

    for section in ("require", "require-dev"):
        block = data.get(section)
        if isinstance(block, dict):
            for name in block:
                if name not in deps:
                    deps.append(name)

    deps_lower = {d.lower() for d in deps}
    if "pestphp/pest" in deps_lower:
        framework_hint = "pest"
    elif "phpunit/phpunit" in deps_lower:
        framework_hint = "phpunit"

    return deps, framework_hint


def _detect_test_files_using_pytest(root: Path, py_tests: list[str]) -> bool:
    for rel in py_tests[:20]:
        try:
            text = (root / rel).read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        if re.search(r"\b(?:import\s+pytest|from\s+pytest\s+import|@pytest\.)", text):
            return True
    return False


def _detect_test_files_using_unittest(root: Path, py_tests: list[str]) -> bool:
    for rel in py_tests[:20]:
        try:
            text = (root / rel).read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        if re.search(r"\b(?:import\s+unittest|from\s+unittest\s+import|TestCase)\b", text):
            return True
    return False


def _detect_subdir(rel_files: list[str], target_filename: str) -> str:
    """Trouve la racine du manifeste (gère un sous-dossier unique issu d'un ZIP)."""
    matches = [
        rel for rel in rel_files if Path(rel).name.lower() == target_filename.lower()
    ]
    if not matches:
        return "."
    matches.sort(key=lambda r: (r.count("/"), r))
    parent = Path(matches[0]).parent.as_posix()
    return parent if parent else "."


def _build_plans(
    root: Path,
    rel_files: list[str],
    test_by_lang: dict[str, list[str]],
    uses_pytest: bool,
    js_scripts: dict[str, str],
    js_framework: str,
    js_has_node_modules: bool,
    php_framework: str,
    php_has_vendor: bool,
    generated_dir: Path | None,
) -> tuple[list[ExecutionPlan], list[str]]:
    plans: list[ExecutionPlan] = []
    warnings: list[str] = []

    py_tests = test_by_lang.get("python", [])
    js_tests = test_by_lang.get("javascript", [])
    php_tests = test_by_lang.get("php", [])

    # Ajoute les tests générés validés par l'utilisateur s'ils existent
    gen_py: list[str] = []
    gen_js: list[str] = []
    if generated_dir and generated_dir.is_dir():
        for gf in sorted(generated_dir.rglob("*")):
            if not gf.is_file():
                continue
            if gf.suffix.lower() == ".py":
                gen_py.append(gf.relative_to(generated_dir).as_posix())
            elif gf.suffix.lower() in {".js", ".mjs", ".cjs"}:
                gen_js.append(gf.relative_to(generated_dir).as_posix())

    # 1. Python (pytest ou unittest)
    if py_tests or gen_py:
        subdir = "."
        if py_tests:
            py_configs = [f for f in rel_files if Path(f).name.lower() in {"pyproject.toml", "pytest.ini", "requirements.txt", "setup.cfg"}]
            if py_configs:
                subdir = _detect_subdir(rel_files, Path(py_configs[0]).name)
        file_uses_pytest = _detect_test_files_using_pytest(root, py_tests)
        file_uses_unittest = _detect_test_files_using_unittest(root, py_tests)

        if uses_pytest or file_uses_pytest:
            cmd = ["python", "-m", "pytest", "-v", "--no-header", "--durations=5"]
            if gen_py:
                cmd.append("/workspace/.genius_generated_tests")
            plans.append(
                ExecutionPlan(
                    runner="pytest",
                    language="python",
                    command=cmd,
                    docker_image=DEFAULT_PYTHON_IMAGE,
                    description="Exécution réelle avec pytest",
                    working_subdir=subdir,
                    missing_dependency_hint="pytest doit être présent dans l'environnement d'exécution.",
                )
            )

        if file_uses_unittest or not (uses_pytest or file_uses_pytest) or gen_py:
            start_dir = ".genius_generated_tests" if (gen_py and not py_tests) else "."
            plans.append(
                ExecutionPlan(
                    runner="unittest",
                    language="python",
                    command=["python", "-m", "unittest", "discover", "-s", start_dir, "-v"],
                    docker_image=DEFAULT_PYTHON_IMAGE,
                    description="Exécution réelle avec Python unittest (bibliothèque standard)",
                    working_subdir="." if start_dir == ".genius_generated_tests" else subdir,
                )
            )

    # 2. JavaScript / TypeScript (Vitest / Jest / npm test / node --test)
    if js_tests or gen_js:
        pkg_subdir = _detect_subdir(rel_files, "package.json")
        test_script = js_scripts.get("test", "").strip()
        has_valid_npm_test = bool(test_script) and not INVALID_NPM_TEST_SCRIPT.search(test_script)

        if js_framework == "vitest":
            plans.append(
                ExecutionPlan(
                    runner="vitest",
                    language="javascript",
                    command=["npx", "--no-install", "vitest", "run"],
                    docker_image=DEFAULT_NODE_IMAGE,
                    description="Exécution réelle avec Vitest",
                    working_subdir=pkg_subdir,
                    missing_dependency_hint=None if js_has_node_modules else "Dossier node_modules absent : dépendances npm non installées.",
                )
            )
            if not js_has_node_modules:
                warnings.append("Dossier node_modules absent : Vitest risque d'échouer pour dépendance manquante.")
        elif js_framework == "jest":
            plans.append(
                ExecutionPlan(
                    runner="jest",
                    language="javascript",
                    command=["npx", "--no-install", "jest", "--ci", "--runInBand"],
                    docker_image=DEFAULT_NODE_IMAGE,
                    description="Exécution réelle avec Jest",
                    working_subdir=pkg_subdir,
                    missing_dependency_hint=None if js_has_node_modules else "Dossier node_modules absent : dépendances npm non installées.",
                )
            )
            if not js_has_node_modules:
                warnings.append("Dossier node_modules absent : Jest risque d'échouer pour dépendance manquante.")
        elif has_valid_npm_test:
            plans.append(
                ExecutionPlan(
                    runner="npm_test",
                    language="javascript",
                    command=["npm", "test", "--silent"],
                    docker_image=DEFAULT_NODE_IMAGE,
                    description="Exécution réelle via le script npm test",
                    working_subdir=pkg_subdir,
                    missing_dependency_hint=None if js_has_node_modules else "Dossier node_modules absent : vérifie les dépendances npm.",
                )
            )
        else:
            targets = [f".genius_generated_tests/{g}" for g in gen_js] if (gen_js and not js_tests) else js_tests[:25]
            plans.append(
                ExecutionPlan(
                    runner="node_test",
                    language="javascript",
                    command=["node", "--test", *targets],
                    docker_image=DEFAULT_NODE_IMAGE,
                    description="Exécution réelle avec le runner natif Node.js (node --test)",
                    working_subdir=".",
                )
            )

    # 3. PHP (Pest / PHPUnit)
    if php_tests:
        composer_subdir = _detect_subdir(rel_files, "composer.json")
        if php_framework == "pest":
            plans.append(
                ExecutionPlan(
                    runner="pest",
                    language="php",
                    command=["php", "vendor/bin/pest", "--no-interaction"],
                    docker_image=DEFAULT_PHP_IMAGE,
                    description="Exécution réelle avec Pest (PHP)",
                    working_subdir=composer_subdir,
                    missing_dependency_hint=None if php_has_vendor else "Dossier vendor/ absent : installe les dépendances Composer avant l'exécution.",
                )
            )
        else:
            plans.append(
                ExecutionPlan(
                    runner="phpunit",
                    language="php",
                    command=["php", "vendor/bin/phpunit", "--testdox"],
                    docker_image=DEFAULT_PHP_IMAGE,
                    description="Exécution réelle avec PHPUnit",
                    working_subdir=composer_subdir,
                    missing_dependency_hint=None if php_has_vendor else "Dossier vendor/ absent : installe les dépendances Composer avant l'exécution.",
                )
            )
        if not php_has_vendor:
            warnings.append("Dossier vendor/ absent dans le dépôt : PHPUnit/Pest ne pourra pas s'exécuter sans dépendances Composer.")

    return plans, warnings


def inspect_project(
    repo_id: str,
    repo_dir: Path,
    project_name: str | None = None,
    generated_dir: Path | None = None,
    *,
    include_security_scan: bool = True,
    use_cache: bool = True,
) -> ProjectInspection:
    """Inspecte réellement le dépôt (avec cache invalidé dès qu'un fichier change)."""
    fingerprint = compute_repo_fingerprint(repo_dir, generated_dir) if (use_cache and repo_dir.is_dir()) else ""
    if use_cache and fingerprint:
        cached = get_cached_inspection(
            repo_id,
            fingerprint,
            include_security_scan=include_security_scan,
        )
        if cached is not None:
            return cached

    inspection = ProjectInspection(
        repo_id=repo_id,
        project_name=project_name or repo_dir.name or repo_id,
    )

    if not repo_dir.is_dir():
        inspection.warnings.append(f"Le dossier du projet '{repo_dir}' est introuvable.")
        return inspection

    rel_files: list[str] = []
    languages_set: set[str] = set()
    config_files: list[str] = []
    test_by_lang: dict[str, list[str]] = {"python": [], "javascript": [], "php": []}
    js_has_node_modules = False
    php_has_vendor = False

    for current_dir, dirnames, filenames in os.walk(repo_dir):
        if "node_modules" in dirnames:
            js_has_node_modules = True
        if "vendor" in dirnames:
            php_has_vendor = True
        dirnames[:] = sorted(d for d in dirnames if d not in IGNORED_DIRS)

        for filename in sorted(filenames):
            full_path = Path(current_dir) / filename
            if full_path.is_symlink():
                continue
            rel = full_path.relative_to(repo_dir).as_posix()
            rel_files.append(rel)

            lang = _detect_language(rel)
            if lang:
                languages_set.add(lang)

            if filename.lower() in CONFIG_FILENAMES:
                config_files.append(rel)

            test_lang = _is_real_test_file(rel)
            if test_lang:
                test_by_lang[test_lang].append(rel)

    # Fichiers de tests générés validés par l'utilisateur
    gen_files: list[str] = []
    if generated_dir and generated_dir.is_dir():
        for gf in sorted(generated_dir.rglob("*")):
            if gf.is_file():
                gen_files.append(gf.relative_to(generated_dir).as_posix())

    # Analyse des dépendances et frameworks
    frameworks: list[str] = []
    dependencies: dict[str, list[str]] = {}

    py_deps, uses_pytest = _parse_python_requirements(repo_dir, rel_files)
    if py_deps:
        dependencies["python"] = py_deps[:40]
    if uses_pytest:
        frameworks.append("pytest")
    elif test_by_lang["python"] and _detect_test_files_using_unittest(repo_dir, test_by_lang["python"]):
        frameworks.append("unittest")

    js_scripts: dict[str, str] = {}
    js_framework = ""
    pkg_matches = [f for f in config_files if Path(f).name.lower() == "package.json"]
    if pkg_matches:
        pkg_matches.sort(key=lambda r: (r.count("/"), r))
        js_deps, js_scripts, js_framework = _parse_js_package_json(repo_dir, pkg_matches[0])
        if js_deps:
            dependencies["javascript"] = js_deps[:40]
        if js_framework:
            frameworks.append(js_framework)
        for fw_key, fw_label in (
            ("next", "Next.js"),
            ("react", "React"),
            ("vue", "Vue.js"),
            ("express", "Express"),
        ):
            if any(d.lower() == fw_key for d in js_deps) and fw_label not in frameworks:
                frameworks.append(fw_label)

    php_framework = ""
    composer_matches = [f for f in config_files if Path(f).name.lower() == "composer.json"]
    if composer_matches:
        composer_matches.sort(key=lambda r: (r.count("/"), r))
        php_deps, php_framework = _parse_composer_json(repo_dir, composer_matches[0])
        if php_deps:
            dependencies["php"] = php_deps[:40]
        if php_framework:
            frameworks.append(php_framework)
        if any(d.lower() == "laravel/framework" for d in php_deps):
            frameworks.append("Laravel")

    # Python web frameworks
    if any(d.lower() == "fastapi" for d in py_deps):
        frameworks.append("FastAPI")
    if any(d.lower() == "django" for d in py_deps):
        frameworks.append("Django")
    if any(d.lower() == "flask" for d in py_deps):
        frameworks.append("Flask")

    all_test_files = sorted(
        test_by_lang["python"] + test_by_lang["javascript"] + test_by_lang["php"]
    )
    plans, plan_warnings = _build_plans(
        root=repo_dir,
        rel_files=rel_files,
        test_by_lang=test_by_lang,
        uses_pytest=uses_pytest,
        js_scripts=js_scripts,
        js_framework=js_framework,
        js_has_node_modules=js_has_node_modules,
        php_framework=php_framework,
        php_has_vendor=php_has_vendor,
        generated_dir=generated_dir,
    )

    inspection.languages = sorted(languages_set)
    inspection.frameworks = frameworks
    inspection.config_files = sorted(config_files)[:40]
    inspection.dependencies = dependencies
    inspection.test_files = all_test_files
    inspection.generated_test_files = gen_files
    inspection.has_tests = bool(all_test_files or gen_files)
    inspection.execution_plan = plans[0] if plans else None
    inspection.alternative_plans = plans[1:]
    inspection.warnings.extend(plan_warnings)
    if include_security_scan:
        inspection.security_findings = scan_dangerous_patterns(repo_dir)

    if not inspection.has_tests:
        inspection.warnings.append(
            "Aucun fichier de test automatisé n'a été détecté dans ce projet."
        )

    if use_cache and fingerprint:
        set_cached_inspection(
            repo_id,
            fingerprint,
            include_security_scan=include_security_scan,
            inspection=inspection,
        )

    return inspection
