"""Service d'orchestration des sessions d'exécution réelle (modes Rapide, Standard, Complet)."""

from __future__ import annotations

import copy
import os
import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from agent.tools.quality import analyser_qualite
from interface.test_engine.cache import (
    compute_repo_fingerprint,
    get_cached_execution,
    set_cached_execution,
)
from interface.test_engine.executor import execute_test_plan
from interface.test_engine.inspector import inspect_project
from interface.test_engine.interpreter import interpret_test_run
from interface.test_engine.models import (
    ExecutionPlan,
    ProjectInspection,
    VALID_EXECUTION_MODES,
)

DOSSIER_GENERATED_TESTS = Path("indexes") / "generated_tests"
REGEX_SAFE_TEST_FILENAME = re.compile(r"^[A-Za-z0-9_.-]{1,80}\.(?:py|js|mjs|cjs)$")

# Nombre maximal de fichiers de tests prioritaires retenus en mode rapide
FAST_MODE_MAX_FILES = int(os.getenv("GENIUS_FAST_MODE_MAX_FILES", "3"))

# Mots-clés identifiant les tests essentiels / prioritaires en mode rapide
PRIORITY_KEYWORDS: tuple[str, ...] = (
    "smoke",
    "core",
    "auth",
    "login",
    "security",
    "health",
    "api",
    "critical",
    "unit",
    "main",
)

# Limite de timeout par défaut adaptée à chaque mode
DEFAULT_TIMEOUT_BY_MODE: dict[str, int] = {
    "fast": 15,
    "standard": 30,
    "complete": 60,
}

ProgressCallback = Callable[[str, int, int], None]


def get_generated_tests_dir(repo_id: str) -> Path:
    """Retourne le dossier isolé où sont enregistrés les tests générés approuvés."""
    return (DOSSIER_GENERATED_TESTS / repo_id).resolve()


def list_generated_test_files(repo_id: str) -> list[str]:
    gen_dir = get_generated_tests_dir(repo_id)
    if not gen_dir.is_dir():
        return []
    return sorted(p.name for p in gen_dir.iterdir() if p.is_file())


def save_generated_tests(repo_id: str, files: list[dict[str, str]]) -> list[str]:
    """Sauvegarde les tests approuvés par l'utilisateur dans un dossier isolé (jamais dans le projet original)."""
    gen_dir = get_generated_tests_dir(repo_id)
    gen_dir.mkdir(parents=True, exist_ok=True)
    saved: list[str] = []

    for item in files:
        raw_name = Path(str(item.get("filename", ""))).name.strip()
        content = str(item.get("content", ""))
        if not raw_name or not REGEX_SAFE_TEST_FILENAME.fullmatch(raw_name):
            raise ValueError(f"Nom de fichier de test invalide : '{raw_name}'.")
        if ".." in raw_name or not content.strip():
            raise ValueError(f"Contenu ou nom invalide pour '{raw_name}'.")

        target = (gen_dir / raw_name).resolve()
        if target.parent != gen_dir:
            raise ValueError(f"Chemin interdit : '{raw_name}'.")
        target.write_text(content, encoding="utf-8")
        saved.append(raw_name)

    return saved


def normalize_execution_mode(mode: str | None) -> str:
    """Normalise le mode demandé vers ('fast', 'standard', 'complete')."""
    val = (mode or "standard").strip().lower()
    if val in VALID_EXECUTION_MODES:
        return val
    return "standard"


def _select_plan(
    inspection: ProjectInspection,
    preferred_runner: str | None = None,
) -> ExecutionPlan | None:
    if not inspection.execution_plan:
        return None
    if not preferred_runner:
        return inspection.execution_plan
    all_plans = [inspection.execution_plan, *inspection.alternative_plans]
    for plan in all_plans:
        if plan.runner == preferred_runner:
            return plan
    return inspection.execution_plan


def _matching_tests_for_language(test_files: list[str], language: str) -> list[str]:
    if language == "python":
        return [f for f in test_files if f.lower().endswith(".py")]
    if language == "javascript":
        return [f for f in test_files if f.lower().endswith((".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs"))]
    if language == "php":
        return [f for f in test_files if f.lower().endswith(".php")]
    return list(test_files)


def _rank_priority_test(rel_path: str, repo_dir: Path) -> tuple[int, int, str]:
    """Classe les fichiers de test par priorité (mots-clés essentiels puis taille croissante)."""
    lower = rel_path.lower()
    is_priority = 0 if any(kw in lower for kw in PRIORITY_KEYWORDS) else 1
    try:
        size = (repo_dir / rel_path).stat().st_size
    except OSError:
        size = 10_000_000
    return (is_priority, size, lower)


def _to_runner_relative(rel_path: str, working_subdir: str) -> str:
    """Convertit un chemin relatif dépôt en chemin relatif au working_subdir du runner."""
    subdir = (working_subdir or ".").strip().replace("\\", "/").strip("/")
    norm = rel_path.replace("\\", "/")
    if subdir and subdir != "." and norm.startswith(f"{subdir}/"):
        return norm[len(subdir) + 1 :]
    return norm


def _build_mode_plan(
    plan: ExecutionPlan | None,
    inspection: ProjectInspection,
    repo_dir: Path,
    mode: str,
) -> tuple[ExecutionPlan | None, list[str], list[str], list[str]]:
    """Adapte le plan d'exécution au mode choisi sans supprimer ni casser les dépendances entre tests.

    Returns:
        (plan_adapte, selected_files, skipped_files, limitations)
    """
    if plan is None:
        return None, [], [], []

    lang_tests = _matching_tests_for_language(inspection.test_files, plan.language)
    all_relevant = sorted(lang_tests)

    if mode != "fast":
        return plan, all_relevant, [], []

    limitations = [
        "Mode rapide actif : seuls les tests prioritaires sont exécutés (les autres ne sont PAS comptés comme réussis).",
        "Les analyses de qualité approfondies et l'interprétation IA Groq sont désactivées pour accélérer la démonstration.",
    ]

    if len(lang_tests) <= FAST_MODE_MAX_FILES:
        return plan, all_relevant, [], limitations

    ranked = sorted(lang_tests, key=lambda rel: _rank_priority_test(rel, repo_dir))
    selected = ranked[:FAST_MODE_MAX_FILES]
    skipped = sorted(f for f in lang_tests if f not in selected)
    limitations.append(
        f"{len(skipped)} fichier(s) de test non exécuté(s) en mode rapide — utilisez le mode Complet pour une couverture intégrale."
    )

    rel_targets = [_to_runner_relative(f, plan.working_subdir) for f in selected]
    cmd = list(plan.command)
    adapted_plan = copy.deepcopy(plan)

    if plan.runner == "pytest":
        # pytest charge automatiquement conftest.py et les fixtures parentes -> dépendances conservées
        adapted_plan.command = ["python", "-m", "pytest", "-v", "--no-header", "--durations=5", *rel_targets]
        adapted_plan.description = f"Exécution rapide pytest ({len(selected)}/{len(lang_tests)} fichiers prioritaires)"
    elif plan.runner == "node_test":
        adapted_plan.command = ["node", "--test", *rel_targets]
        adapted_plan.description = f"Exécution rapide node:test ({len(selected)}/{len(lang_tests)} fichiers prioritaires)"
    elif plan.runner == "jest":
        adapted_plan.command = ["npx", "--no-install", "jest", "--ci", "--runInBand", "--runTestsByPath", *rel_targets]
        adapted_plan.description = f"Exécution rapide Jest ({len(selected)}/{len(lang_tests)} fichiers prioritaires)"
    elif plan.runner == "vitest":
        adapted_plan.command = ["npx", "--no-install", "vitest", "run", *rel_targets]
        adapted_plan.description = f"Exécution rapide Vitest ({len(selected)}/{len(lang_tests)} fichiers prioritaires)"
    elif plan.runner == "phpunit":
        adapted_plan.command = ["php", "vendor/bin/phpunit", "--testdox", *rel_targets]
        adapted_plan.description = f"Exécution rapide PHPUnit ({len(selected)}/{len(lang_tests)} fichiers prioritaires)"
    elif plan.runner == "pest":
        adapted_plan.command = ["php", "vendor/bin/pest", "--no-interaction", *rel_targets]
        adapted_plan.description = f"Exécution rapide Pest ({len(selected)}/{len(lang_tests)} fichiers prioritaires)"
    else:
        adapted_plan.command = cmd
        limitations.append(
            f"Le runner '{plan.runner}' ne permet pas de filtrer plusieurs fichiers sans risquer de casser les dépendances : suite complète conservée."
        )
        return adapted_plan, all_relevant, [], limitations

    return adapted_plan, selected, skipped, limitations


def _run_light_quality_check(repo_id: str) -> tuple[dict[str, Any], int]:
    """Exécute la vérification de cohérence et de qualité déterministe (sans appel LLM)."""
    started = time.monotonic()
    try:
        res = analyser_qualite(repo_id)
        summary = {
            "score_qualite": res.get("score_qualite", 100),
            "nb_signaux": res.get("nb_signaux", 0),
            "nb_fichiers_analyses": res.get("nb_fichiers_analyses", 0),
            "fichiers_laisses_de_cote": len(res.get("fichiers_laisses_de_cote", [])),
        }
    except Exception:
        summary = {
            "score_qualite": None,
            "nb_signaux": 0,
            "nb_fichiers_analyses": 0,
            "fichiers_laisses_de_cote": 0,
        }
    return summary, int((time.monotonic() - started) * 1000)


def run_project_tests(
    *,
    repo_id: str,
    repo_dir: Path,
    project_name: str | None = None,
    preferred_runner: str | None = None,
    mode: str = "standard",
    timeout_seconds: int | None = None,
    allow_local_fallback: bool | None = None,
    allow_cache: bool = False,
    use_ai_interpretation: bool | None = None,
    on_progress: ProgressCallback | None = None,
    run_id: str | None = None,
) -> dict[str, Any]:
    """Pipeline optimisé : empreinte -> inspection cachée -> parallélisation (tests + qualité) -> IA selon mode."""
    t_total_start = time.monotonic()
    mode_norm = normalize_execution_mode(mode)
    effective_timeout = (
        max(1, min(int(timeout_seconds), 120))
        if timeout_seconds is not None
        else DEFAULT_TIMEOUT_BY_MODE.get(mode_norm, 30)
    )
    if use_ai_interpretation is None:
        effective_ai = mode_norm == "complete"
    elif mode_norm == "fast":
        effective_ai = False
    elif mode_norm == "complete":
        effective_ai = True
    else:
        effective_ai = bool(use_ai_interpretation)

    progress_steps: list[dict[str, Any]] = []

    def emit(label: str, in_progress: int = 0) -> None:
        elapsed = int((time.monotonic() - t_total_start) * 1000)
        progress_steps.append({"step": label, "elapsed_ms": elapsed, "in_progress": in_progress})
        if on_progress:
            on_progress(label, in_progress, elapsed)

    gen_dir = get_generated_tests_dir(repo_id)
    gen_arg = gen_dir if gen_dir.is_dir() else None

    emit("Calcul de l'empreinte des fichiers…", 0)
    fingerprint = compute_repo_fingerprint(repo_dir, gen_arg)

    t_insp_start = time.monotonic()
    emit("Inspection du projet (cache vérifié)…", 0)
    inspection = inspect_project(
        repo_id=repo_id,
        repo_dir=repo_dir,
        project_name=project_name,
        generated_dir=gen_arg,
        include_security_scan=(mode_norm == "complete"),
        use_cache=True,
    )
    inspection_ms = int((time.monotonic() - t_insp_start) * 1000)

    base_plan = _select_plan(inspection, preferred_runner)
    adapted_plan, selected_files, skipped_files, limitations = _build_mode_plan(
        base_plan,
        inspection,
        repo_dir,
        mode_norm,
    )
    runner_key = adapted_plan.runner if adapted_plan else (preferred_runner or "none")

    # Cache de résultats d'exécution : UNIQUEMENT si explicitement demandé et projet inchangé
    if allow_cache and adapted_plan is not None:
        cached_outcome = get_cached_execution(repo_id, fingerprint, mode_norm, runner_key)
        if cached_outcome is not None:
            emit("Résultat récupéré du cache (aucun fichier modifié)…", 0)
            cached_copy = copy.deepcopy(cached_outcome)
            exec_data = dict(cached_copy.get("execution") or {})
            exec_data["from_cache"] = True
            exec_data["fingerprint"] = fingerprint
            exec_data["progress_steps"] = progress_steps
            exec_data["timings_ms"] = {
                **(exec_data.get("timings_ms") or {}),
                "cache_lookup_ms": int((time.monotonic() - t_total_start) * 1000),
            }
            cached_copy["execution"] = exec_data
            return cached_copy

    in_progress_count = len(selected_files) if selected_files else (1 if adapted_plan else 0)
    emit(
        f"Exécution des tests ({mode_norm}) — {len(selected_files)} fichier(s) ciblé(s)…",
        in_progress_count,
    )

    quality_summary: dict[str, Any] | None = None
    quality_ms = 0
    t_exec_start = time.monotonic()

    # Parallélisation réelle : exécution des tests isolés + analyse qualité déterministe (standard/complet)
    if mode_norm in {"standard", "complete"} and adapted_plan is not None:
        with ThreadPoolExecutor(max_workers=2) as pool:
            fut_exec = pool.submit(
                execute_test_plan,
                repo_dir=repo_dir,
                plan=adapted_plan,
                generated_dir=gen_arg,
                timeout_seconds=effective_timeout,
                allow_local_fallback=allow_local_fallback,
            )
            fut_qual = pool.submit(_run_light_quality_check, repo_id)
            result = fut_exec.result()
            quality_summary, quality_ms = fut_qual.result()
    else:
        result = execute_test_plan(
            repo_dir=repo_dir,
            plan=adapted_plan,
            generated_dir=gen_arg,
            timeout_seconds=effective_timeout,
            allow_local_fallback=allow_local_fallback,
        )

    execution_ms = int((time.monotonic() - t_exec_start) * 1000)

    # Enrichit les métadonnées du mode (transparent : tests ignorés jamais comptés comme réussis)
    result.mode = mode_norm
    result.selected_test_files = selected_files
    result.skipped_test_files = skipped_files
    result.skipped_by_mode = len(skipped_files)
    result.mode_limitations = limitations
    result.fingerprint = fingerprint
    result.quality_summary = quality_summary
    result.from_cache = False

    ai_ms = 0
    ai_dict: dict[str, Any] | None = None
    if effective_ai and result.status not in {"no_tests"}:
        emit("Analyse pédagogique des résultats par IA (Groq)…", 0)
        t_ai_start = time.monotonic()
        ai_interp = interpret_test_run(inspection, result)
        ai_ms = int((time.monotonic() - t_ai_start) * 1000)
        ai_dict = ai_interp.to_dict()

    total_ms = int((time.monotonic() - t_total_start) * 1000)
    result.timings_ms = {
        "inspection_ms": inspection_ms,
        "execution_ms": execution_ms,
        "quality_ms": quality_ms,
        "ai_ms": ai_ms,
        "total_ms": total_ms,
    }
    emit("Terminé", 0)
    result.progress_steps = progress_steps

    outcome = {
        "inspection": inspection.to_dict(),
        "execution": result.to_dict(),
        "ai_interpretation": ai_dict,
    }

    # Alimente le cache d'exécution avec les métadonnées d'origine (utilisé uniquement si allow_cache=True)
    if result.status in {"passed", "failed"}:
        cacheable = copy.deepcopy(outcome)
        cacheable["execution"]["cached_from_run_id"] = run_id
        cacheable["execution"]["cached_at"] = datetime.now(timezone.utc).isoformat()
        set_cached_execution(repo_id, fingerprint, mode_norm, runner_key, cacheable)

    return outcome
