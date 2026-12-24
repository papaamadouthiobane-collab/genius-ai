"""Service d'orchestration des sessions d'exécution réelle et des tests générés validés."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from interface.test_engine.executor import execute_test_plan
from interface.test_engine.inspector import inspect_project
from interface.test_engine.interpreter import interpret_test_run
from interface.test_engine.models import ExecutionPlan, ProjectInspection

DOSSIER_GENERATED_TESTS = Path("indexes") / "generated_tests"
REGEX_SAFE_TEST_FILENAME = re.compile(r"^[A-Za-z0-9_.-]{1,80}\.(?:py|js|mjs|cjs)$")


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


def run_project_tests(
    *,
    repo_id: str,
    repo_dir: Path,
    project_name: str | None = None,
    preferred_runner: str | None = None,
    timeout_seconds: int = 30,
    allow_local_fallback: bool | None = None,
    use_ai_interpretation: bool = True,
) -> dict[str, Any]:
    """Pipeline complet : inspection -> exécution isolée -> interprétation Groq."""
    gen_dir = get_generated_tests_dir(repo_id)
    inspection = inspect_project(
        repo_id=repo_id,
        repo_dir=repo_dir,
        project_name=project_name,
        generated_dir=gen_dir if gen_dir.is_dir() else None,
    )

    plan = _select_plan(inspection, preferred_runner)
    result = execute_test_plan(
        repo_dir=repo_dir,
        plan=plan,
        generated_dir=gen_dir if gen_dir.is_dir() else None,
        timeout_seconds=timeout_seconds,
        allow_local_fallback=allow_local_fallback,
    )

    ai_dict: dict[str, Any] | None = None
    if use_ai_interpretation and result.status not in {"no_tests"}:
        ai_interp = interpret_test_run(inspection, result)
        ai_dict = ai_interp.to_dict()

    return {
        "inspection": inspection.to_dict(),
        "execution": result.to_dict(),
        "ai_interpretation": ai_dict,
    }
