"""Tests pytest pour les correctifs de sécurité et bugs (points 1, 3, 7, 8 + vérifications 9 et 11)."""

from __future__ import annotations

import os
import tempfile
from pathlib import Path

from fastapi import HTTPException

from agent.orchestrator import REGEX_CHEMIN_FICHIER, _detecter_intention, repondre
from agent.tools.error import analyser_erreur
from agent.tools.explain import expliquer_fonction
from agent.tools.impact import analyser_impact
from agent.tools.quality import (
    _detecter_fonctions_longues_accolades,
    _detecter_fonctions_longues_python,
    analyser_qualite,
)
from agent.tools.search import _est_fichier_env_sensible, _est_fichier_ignore, chercher_code
from agent.tools.tests import suggerer_tests, suggerer_tests_projet
from indexer.indexer import index_repo, is_sensitive_env_file, list_files
from interface.api import _assert_repo_accessible, _filter_tree_sensitive_files, get_repo_file

INVALID_REPO_IDS = [
    "",
    "..\\secret",
    "../secret",
    "a/b",
    "a\\b",
    "test;rm",
    "repo id",
    "repo.id",
    "..\\demo-repo",
]


# ---------------------------------------------------------------------------
# Point 1 : Validation stricte de repo_id dans tous les endpoints et outils
# ---------------------------------------------------------------------------

def test_point1_repo_id_invalide_rejete_partout() -> None:
    for bad_id in INVALID_REPO_IDS:
        raised = False
        try:
            _assert_repo_accessible(bad_id, "default")
        except HTTPException as exc:
            assert exc.status_code == 400
            raised = True
        assert raised, f"_assert_repo_accessible aurait dû rejeter {bad_id!r}"

        raised_idx = False
        try:
            index_repo("demo-repo", bad_id)
        except ValueError:
            raised_idx = True
        assert raised_idx, f"index_repo aurait dû rejeter {bad_id!r}"

        assert chercher_code(bad_id, "product") == []
        res_err = analyser_erreur(bad_id, "TypeError")
        assert res_err.get("extraits_pertinents", []) == []
        res_exp = expliquer_fonction(bad_id, "store")
        assert res_exp.get("extraits", []) == []
        res_imp = analyser_impact(bad_id, "app/Models/Product.php")
        assert res_imp.get("fichiers_impactes", []) == []
        res_qua = analyser_qualite(bad_id)
        assert res_qua.get("signaux", []) == []
        res_tst = suggerer_tests(bad_id, "app.py")
        assert res_tst.get("zones_a_tester", []) == []
        res_tst_all = suggerer_tests_projet(bad_id)
        assert res_tst_all.get("nb_fichiers_analyses", 0) == 0
        res_rep = repondre(bad_id, "Comment fonctionne login ?")
        assert res_rep.get("outil") == "aucun"


def test_point1_repo_id_valide_accepte() -> None:
    for good_id in ["repo_abc123", "demo-1", "test_01", "A1-b2_c3"]:
        _assert_repo_accessible(good_id, "default")


# ---------------------------------------------------------------------------
# Point 3 : Exclusion de .env et .env.* (sauf .env.example)
# ---------------------------------------------------------------------------

def test_point3_detection_env_sensibles() -> None:
    for sensitive in [".env", ".env.local", ".env.production", "sub/.env", "sub\\.env.staging", ".ENV"]:
        assert is_sensitive_env_file(sensitive) is True, f"{sensitive!r} devrait être exclu"

    assert is_sensitive_env_file(".env.example") is False
    assert is_sensitive_env_file("config/.env.example") is False
    assert is_sensitive_env_file("app.py") is False


def test_point3_env_exclu_indexation_tree_et_file_endpoint() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        (root / ".env").write_text("SECRET=123", encoding="utf-8")
        (root / ".env.local").write_text("SECRET=456", encoding="utf-8")
        (root / ".env.example").write_text("KEY=", encoding="utf-8")
        (root / "app.py").write_text("print('ok')", encoding="utf-8")
        sub = root / "config"
        sub.mkdir()
        (sub / ".env.production").write_text("SECRET=789", encoding="utf-8")

        files = list_files(str(root))
        assert ".env" not in files
        assert ".env.local" not in files
        assert "config/.env.production" not in files
        assert ".env.example" in files
        assert "app.py" in files

    filtered = _filter_tree_sensitive_files(
        {
            "files": [".env", ".env.local", ".env.example", "app.py", "sub/.env.dev"],
            "nb_chunks": 2,
        }
    )
    assert filtered["files"] == [".env.example", "app.py"]

    for env_path in [".env", ".env.local", "sub/.env.production"]:
        blocked = False
        try:
            get_repo_file("test_valid_repo", path=env_path, x_owner_id=None)
        except HTTPException as exc:
            assert exc.status_code == 403
            blocked = True
        assert blocked, f"get_repo_file aurait dû bloquer {env_path!r} avec 403"

    trav_blocked = False
    try:
        get_repo_file("test_valid_repo", path="..\\secret.txt", x_owner_id=None)
    except HTTPException as exc:
        assert exc.status_code == 400
        trav_blocked = True
    assert trav_blocked


# ---------------------------------------------------------------------------
# Point 7 : REGEX_CHEMIN_FICHIER (.tsx, .json, .blade.php, .jsx)
# ---------------------------------------------------------------------------

def test_point7_regex_chemin_fichier_extensions_completes() -> None:
    cas = [
        ("Regarde interface/web/app/page.tsx stp", "interface/web/app/page.tsx"),
        ("Que contient package.json ?", "package.json"),
        ("Ouvre resources/views/welcome.blade.php", "resources/views/welcome.blade.php"),
        ("Vérifie src/components/App.jsx", "src/components/App.jsx"),
        ("Vérifie config/app.yaml", "config/app.yaml"),
    ]
    for phrase, attendu in cas:
        match = REGEX_CHEMIN_FICHIER.search(phrase)
        assert match is not None, f"Aucun match pour {phrase!r}"
        assert match.group(1) == attendu, f"Attendu {attendu!r}, obtenu {match.group(1)!r}"


# ---------------------------------------------------------------------------
# Point 8 : Détection d'intention
# ---------------------------------------------------------------------------

def test_point8_detection_intention() -> None:
    assert _detecter_intention("Comment modifier un produit ?") == "chercher_code"
    assert _detecter_intention("J'ai une erreur dans mon test") == "analyser_erreur"
    assert _detecter_intention("TypeError: cannot read properties of undefined") == "analyser_erreur"
    assert _detecter_intention("NullPointerException lors de la connexion") == "analyser_erreur"
    assert _detecter_intention("Comment tester ProductController ?") == "suggerer_tests"
    assert _detecter_intention("Quel est l'impact si je modifie Product.php ?") == "analyser_impact"


# ---------------------------------------------------------------------------
# Vérifications rapides des points 9 et 11
# ---------------------------------------------------------------------------

def test_point9_fonctions_longues_multilignes_et_arrow() -> None:
    py_lines = [
        "def longue_fonction(",
        "    param1: int,",
        "    param2: str,",
        ") -> None:",
        *[f"    x = {i}" for i in range(42)],
    ]
    signaux_py = _detecter_fonctions_longues_python(py_lines, "mod.py")
    assert len(signaux_py) == 1
    assert signaux_py[0]["type"] == "fonction_longue"
    assert "longue_fonction" in signaux_py[0]["description"]

    js_lines = [
        "export const maFlechee = async (a, b) => {",
        *[f"  const v{i} = {i};" for i in range(42)],
        "};",
    ]
    signaux_js = _detecter_fonctions_longues_accolades(js_lines, "mod.ts")
    assert len(signaux_js) == 1
    assert "maFlechee" in signaux_js[0]["description"]


def test_point11_filtre_ignore_avec_dossier_racine_zip() -> None:
    assert _est_fichier_ignore("mon-projet-root/config/app.php") is True
    assert _est_fichier_ignore("mon-projet-root/README.md") is True
    assert _est_fichier_ignore("mon-projet-root/app/Models/Product.php") is False
    assert _est_fichier_ignore("mon-projet-root/.env") is True
    # .env.example n'est pas considéré comme secret, mais figure dans IGNORE_FILES de search.py
    assert _est_fichier_env_sensible("mon-projet-root/.env.example") is False
    assert _est_fichier_ignore("mon-projet-root/.env.example") is True


if __name__ == "__main__":
    old_cwd = os.getcwd()
    try:
        for name, obj in list(globals().items()):
            if name.startswith("test_") and callable(obj):
                obj()
                print(f"OK: {name}")
        print("Tous les tests ont réussi.")
    finally:
        os.chdir(old_cwd)

