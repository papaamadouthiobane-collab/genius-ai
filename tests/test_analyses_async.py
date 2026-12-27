"""Test de non-régression pour POST /repo/{repo_id}/analyses/async ('Suggérer pour ce fichier')."""

from __future__ import annotations

import os
import tempfile
from pathlib import Path
from unittest.mock import MagicMock, patch

from fastapi import HTTPException

from interface import api


def test_start_analysis_async_tests_pour_fichier_js() -> None:
    """Vérifie que start_analysis_async définit owner, valide le projet et démarre le job sans NameError."""
    with tempfile.TemporaryDirectory() as tmp:
        repo_id = "repo_test_navbar"
        fichier_cible = "TP_GestiShop_Authentification_Role/js/ui/navbar.js"
        chemin_js = Path(tmp) / f"demo-repo-{repo_id}" / fichier_cible
        chemin_js.parent.mkdir(parents=True, exist_ok=True)
        chemin_js.write_text(
            "export const renderNavbar = (session) => { return session ? 'ok' : 'login'; };\n",
            encoding="utf-8",
        )

        old_cwd = os.getcwd()
        os.chdir(tmp)
        try:
            payload = api.AnalysisRequest(analysis_type="tests", target=fichier_cible)
            fake_job = {"id": "job_test_1", "status": "pending"}
            fake_analysis = {"id": "an_test_1", "analysis_type": "tests", "status": "pending"}

            with (
                patch.object(api.storage, "find_active_job_by_key", return_value=None),
                patch.object(api.storage, "create_job", return_value=fake_job) as mock_create_job,
                patch.object(api.storage, "create_analysis", return_value=fake_analysis) as mock_create_analysis,
                patch.object(api.storage, "update_job", return_value=fake_job),
                patch.object(api.threading, "Thread") as mock_thread_cls,
            ):
                mock_thread = MagicMock()
                mock_thread_cls.return_value = mock_thread

                res = api.start_analysis_async(repo_id, payload, x_owner_id=None)

            assert res["job_id"] == "job_test_1"
            assert res["analysis_id"] == "an_test_1"
            assert res["analysis_type"] == "tests"
            assert res["status"] == "pending"
            assert res["deduplicated"] is False
            mock_create_job.assert_called_once()
            mock_create_analysis.assert_called_once()
            mock_thread.start.assert_called_once()

            # Vérifie aussi qu'un projet inconnu renvoie bien HTTP 404
            with patch.object(api.storage, "get_project", return_value=None):
                raised_404 = False
                try:
                    api.start_analysis_async("projet_inconnu_999", payload, x_owner_id=None)
                except HTTPException as exc:
                    assert exc.status_code == 404
                    raised_404 = True
                assert raised_404
        finally:
            os.chdir(old_cwd)


if __name__ == "__main__":
    test_start_analysis_async_tests_pour_fichier_js()
    print("OK: test_start_analysis_async_tests_pour_fichier_js")
