"""Tests pytest pour les 3 modes d'exécution, caches par empreinte, parallélisation et tests lents."""

from __future__ import annotations

import os
import tempfile
import time
from pathlib import Path
from unittest.mock import patch

from interface.test_engine import cache as engine_cache
from interface.test_engine import executor as engine_executor
from interface.test_engine import service as engine_service
from interface.test_engine.inspector import inspect_project
from interface.test_engine.models import AIInterpretation, ExecutionResult, ParsedTestMetrics
from interface.test_engine.parsers import parse_test_output


def _creer_projet_pytest(racine: Path) -> None:
    tests_dir = racine / "tests"
    tests_dir.mkdir(parents=True, exist_ok=True)
    (racine / "pytest.ini").write_text("[pytest]\n", encoding="utf-8")
    (tests_dir / "conftest.py").write_text("# fixtures partagées\n", encoding="utf-8")
    (tests_dir / "test_auth.py").write_text("import pytest\ndef test_login(): assert True\n", encoding="utf-8")
    (tests_dir / "test_smoke.py").write_text("import pytest\ndef test_health(): assert True\n", encoding="utf-8")
    (tests_dir / "test_core.py").write_text("import pytest\ndef test_core(): assert True\n", encoding="utf-8")
    (tests_dir / "test_reports.py").write_text("import pytest\ndef test_rep(): assert True\n", encoding="utf-8")
    (tests_dir / "test_export.py").write_text("import pytest\ndef test_exp(): assert True\n", encoding="utf-8")


def _fake_exec_result(passed: int = 3, skipped: int = 0) -> ExecutionResult:
    return ExecutionResult(
        status="passed",
        sandbox_mode="docker",
        command=["python", "-m", "pytest"],
        exit_code=0,
        duration_ms=120,
        stdout=f"{passed} passed in 0.12s",
        metrics=ParsedTestMetrics(
            discovered=passed + skipped,
            passed=passed,
            failed=0,
            skipped=skipped,
            errors=0,
            parsed_reliably=True,
        ),
    )


def test_mode_rapide_priorise_ignore_transparent_et_sans_ia() -> None:
    engine_cache.clear_all_caches()
    with tempfile.TemporaryDirectory() as tmp:
        repo_dir = Path(tmp) / "demo-repo-fast"
        _creer_projet_pytest(repo_dir)
        events: list[tuple[str, int, int]] = []

        with (
            patch.object(engine_service, "execute_test_plan", return_value=_fake_exec_result(passed=3)) as mock_exec,
            patch.object(engine_service, "interpret_test_run") as mock_ai,
            patch.object(engine_service, "_run_light_quality_check") as mock_qual,
        ):
            outcome = engine_service.run_project_tests(
                repo_id="repo_fast_test",
                repo_dir=repo_dir,
                mode="fast",
                use_ai_interpretation=True,  # doit être ignoré en mode rapide
                on_progress=lambda step, inp, el: events.append((step, inp, el)),
            )

        exec_data = outcome["execution"]
        assert exec_data["mode"] == "fast"
        assert len(exec_data["selected_test_files"]) == 3
        assert len(exec_data["skipped_test_files"]) == 2
        assert exec_data["skipped_by_mode"] == 2
        # Les 2 fichiers ignorés ne sont PAS comptés dans passed
        assert exec_data["metrics"]["passed"] == 3
        assert "test_reports.py" in " ".join(exec_data["skipped_test_files"])
        assert "test_export.py" in " ".join(exec_data["skipped_test_files"])
        assert len(exec_data["mode_limitations"]) >= 2
        # Ni Groq ni qualité lourde lancés en mode rapide
        mock_ai.assert_not_called()
        mock_qual.assert_not_called()
        # Vérifie que la commande filtrée ne contient que les fichiers prioritaires
        plan_passed = mock_exec.call_args.kwargs["plan"]
        assert any("test_auth.py" in arg for arg in plan_passed.command)
        assert not any("test_export.py" in arg for arg in plan_passed.command)
        # Progression réelle émise
        assert len(events) >= 3
        assert events[-1][0] == "Terminé"


def test_modes_standard_et_complet() -> None:
    engine_cache.clear_all_caches()
    with tempfile.TemporaryDirectory() as tmp:
        repo_dir = Path(tmp) / "demo-repo-std"
        _creer_projet_pytest(repo_dir)

        fake_ai = AIInterpretation(available=True, summary="Analyse complète OK.")
        with (
            patch.object(engine_service, "execute_test_plan", return_value=_fake_exec_result(passed=5)),
            patch.object(engine_service, "_run_light_quality_check", return_value=({"score_qualite": 92, "nb_signaux": 1, "nb_fichiers_analyses": 5, "fichiers_laisses_de_cote": 0}, 15)) as mock_qual,
            patch.object(engine_service, "interpret_test_run", return_value=fake_ai) as mock_ai,
        ):
            std = engine_service.run_project_tests(
                repo_id="repo_std_test",
                repo_dir=repo_dir,
                mode="standard",
            )
            assert std["execution"]["mode"] == "standard"
            assert std["execution"]["skipped_by_mode"] == 0
            assert std["execution"]["quality_summary"]["score_qualite"] == 92
            assert std["ai_interpretation"] is None
            mock_qual.assert_called_once()
            mock_ai.assert_not_called()

            comp = engine_service.run_project_tests(
                repo_id="repo_std_test",
                repo_dir=repo_dir,
                mode="complete",
            )
            assert comp["execution"]["mode"] == "complete"
            assert comp["execution"]["skipped_by_mode"] == 0
            assert comp["execution"]["quality_summary"]["score_qualite"] == 92
            assert comp["ai_interpretation"]["available"] is True
            mock_ai.assert_called_once()


def test_cache_empreinte_et_non_reutilisation_silencieuse() -> None:
    engine_cache.clear_all_caches()
    with tempfile.TemporaryDirectory() as tmp:
        repo_dir = Path(tmp) / "demo-repo-cache"
        _creer_projet_pytest(repo_dir)

        with patch.object(engine_service, "execute_test_plan", return_value=_fake_exec_result(passed=3)) as mock_exec:
            first = engine_service.run_project_tests(
                repo_id="repo_cache_test",
                repo_dir=repo_dir,
                mode="fast",
                run_id="run_orig_1",
            )
            assert first["execution"]["from_cache"] is False
            assert mock_exec.call_count == 1

            # Par défaut (allow_cache=False), on ne réutilise JAMAIS silencieusement l'ancien résultat
            second = engine_service.run_project_tests(
                repo_id="repo_cache_test",
                repo_dir=repo_dir,
                mode="fast",
                allow_cache=False,
                run_id="run_orig_2",
            )
            assert second["execution"]["from_cache"] is False
            assert mock_exec.call_count == 2

            # Avec allow_cache=True et fichiers inchangés : hit explicite avec horodatage & run_id d'origine
            cached = engine_service.run_project_tests(
                repo_id="repo_cache_test",
                repo_dir=repo_dir,
                mode="fast",
                allow_cache=True,
                run_id="run_cached_3",
            )
            assert cached["execution"]["from_cache"] is True
            assert cached["execution"]["cached_from_run_id"] == "run_orig_2"
            assert cached["execution"]["cached_at"] is not None
            assert mock_exec.call_count == 2

            # Modification d'un fichier => empreinte différente => cache invalidé
            time.sleep(0.02)
            (repo_dir / "tests" / "test_auth.py").write_text("import pytest\ndef test_login(): assert 1 == 1\n", encoding="utf-8")
            after_edit = engine_service.run_project_tests(
                repo_id="repo_cache_test",
                repo_dir=repo_dir,
                mode="fast",
                allow_cache=True,
                run_id="run_after_edit",
            )
            assert after_edit["execution"]["from_cache"] is False
            assert mock_exec.call_count == 3


def test_cache_docker_ttl() -> None:
    engine_cache.clear_all_caches()
    with patch.object(engine_executor.shutil, "which", return_value=None):
        s1 = engine_executor.check_docker_status()
        s2 = engine_executor.check_docker_status()
        assert s1 == s2
        assert s1["available"] is False


def test_detection_tests_lents_pytest_et_jest() -> None:
    pytest_out = """
tests/test_a.py::test_fast PASSED
tests/test_b.py::test_slow PASSED
=== slowest 5 durations ===
1.42s call     tests/test_b.py::test_slow
0.05s call     tests/test_a.py::test_fast
=== 2 passed in 1.50s ===
"""
    m_py = parse_test_output("pytest", pytest_out, "")
    assert m_py.passed == 2
    assert len(m_py.slow_tests) == 1
    assert m_py.slow_tests[0].name == "tests/test_b.py::test_slow"
    assert m_py.slow_tests[0].duration_ms == 1420

    jest_out = """
PASS src/app.test.js
  ✓ fast check (12 ms)
  ✓ slow integration (1250 ms)
Tests:       2 passed, 2 total
"""
    m_js = parse_test_output("jest", jest_out, "")
    assert m_js.passed == 2
    assert len(m_js.slow_tests) == 1
    assert m_js.slow_tests[0].name == "slow integration"
    assert m_js.slow_tests[0].duration_ms == 1250


def test_unittest_conserve_suite_complete_en_mode_rapide() -> None:
    engine_cache.clear_all_caches()
    with tempfile.TemporaryDirectory() as tmp:
        repo_dir = Path(tmp) / "demo-repo-unit"
        tdir = repo_dir / "tests"
        tdir.mkdir(parents=True)
        for i in range(5):
            (tdir / f"test_mod_{i}.py").write_text("import unittest\n", encoding="utf-8")

        insp = inspect_project("repo_unit_fast", repo_dir, use_cache=False)
        plan, selected, skipped, limitations = engine_service._build_mode_plan(
            insp.execution_plan, insp, repo_dir, "fast"
        )
        assert plan is not None and plan.runner == "unittest"
        assert len(selected) == 5
        assert skipped == []
        assert any("ne permet pas de filtrer" in lim for lim in limitations)


if __name__ == "__main__":
    old_cwd = os.getcwd()
    try:
        for name, obj in list(globals().items()):
            if name.startswith("test_") and callable(obj):
                obj()
                print(f"OK: {name}")
        print("Tous les tests modes/performance ont réussi.")
    finally:
        os.chdir(old_cwd)
