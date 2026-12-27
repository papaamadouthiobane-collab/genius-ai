"""Tests pytest du mode rapide par défaut (1 outil, 1 appel Groq max, FR->EN, sources vérifiées)."""

from __future__ import annotations

import os
import tempfile
from pathlib import Path
from unittest.mock import patch

from agent import orchestrator


def _creer_projet_demo(racine: Path) -> None:
    js_dir = racine / "js" / "ui"
    js_dir.mkdir(parents=True, exist_ok=True)
    (js_dir / "navbar.js").write_text(
        "\n".join(
            [
                "// Barre de navigation",
                "export const renderNavbar = (session) => {",
                "  const role = session?.role ?? 'visiteur';",
                "  return role;",
                "};",
                "",
                "export const logoutUser = () => {",
                "  return 'ok';",
                "};",
            ]
        ),
        encoding="utf-8",
    )
    (racine / ".env").write_text("SECRET_KEY=DO_NOT_EXPOSE\n", encoding="utf-8")


def test_mode_rapide_par_defaut_un_seul_appel_groq() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        repo_id = "repo_fast_default"
        _creer_projet_demo(Path(tmp) / f"demo-repo-{repo_id}")

        old_cwd = os.getcwd()
        os.chdir(tmp)
        try:
            with (
                patch.object(orchestrator, "chercher_code", return_value=[]) as mock_search,
                patch.object(orchestrator, "_appeler_groq", return_value=("Réponse rapide.", None)) as mock_groq,
                patch.object(orchestrator, "_executer_enquete") as mock_enquete,
            ):
                res = orchestrator.repondre(repo_id, "Comment fonctionne renderNavbar dans navbar.js ?")

            mock_enquete.assert_not_called()
            assert mock_groq.call_count <= 1
            assert mock_search.call_count <= 1
            assert res["reponse"] == "Réponse rapide."
            assert "journal" not in res
            assert any(s["file"] == "js/ui/navbar.js" for s in res["sources"])
        finally:
            os.chdir(old_cwd)


def test_equivalents_anglais_fr_en() -> None:
    q_add = orchestrator._enrichir_requete_anglais("Comment ajouter un produit ?")
    assert "store" in q_add and "create" in q_add

    q_mod = orchestrator._enrichir_requete_anglais("Comment modifier un produit ?")
    assert "update" in q_mod and "edit" in q_mod

    q_del = orchestrator._enrichir_requete_anglais("Comment supprimer un produit ?")
    assert "destroy" in q_del and "delete" in q_del

    q_en = orchestrator._enrichir_requete_anglais("Where is navbar rendered?")
    assert q_en == "Where is navbar rendered?"


def test_reconnaissance_fichier_et_fonction_sans_env() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        repo_id = "repo_fast_recog"
        racine = Path(tmp) / f"demo-repo-{repo_id}"
        _creer_projet_demo(racine)

        old_cwd = os.getcwd()
        os.chdir(tmp)
        try:
            extraits = orchestrator._extraire_extraits_cites_dans_question(
                repo_id,
                "Que fait la fonction renderNavbar() dans navbar.js ?",
                racine.resolve(),
            )
            assert len(extraits) == 1
            assert extraits[0]["file"] == "js/ui/navbar.js"
            assert extraits[0]["start_line"] == 2
            assert "renderNavbar" in extraits[0]["content"]
            assert "logoutUser" not in extraits[0]["content"]

            extraits_env = orchestrator._extraire_extraits_cites_dans_question(
                repo_id,
                "Montre .env",
                racine.resolve(),
            )
            assert extraits_env == []
        finally:
            os.chdir(old_cwd)


def test_filtrage_sources_et_lignes_existantes() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        racine = Path(tmp) / "demo-repo-check"
        _creer_projet_demo(racine)
        resolu = racine.resolve()

        valides = orchestrator._filtrer_sources_existantes(
            resolu,
            [
                {"file": "js/ui/navbar.js", "start_line": 2, "end_line": 50},  # end_line borné à 9
                {"file": "js/ui/navbar.js", "start_line": 999, "end_line": 999},  # hors bornes -> rejeté
                {"file": "inconnu.js", "start_line": 1, "end_line": 1},  # inexistant -> rejeté
                {"file": ".env", "start_line": 1, "end_line": 1},  # .env -> rejeté
                {"file": "../secret.txt", "start_line": 1, "end_line": 1},  # traversal -> rejeté
            ],
        )
        assert len(valides) == 1
        assert valides[0] == {"file": "js/ui/navbar.js", "start_line": 2, "end_line": 9}


if __name__ == "__main__":
    old_cwd = os.getcwd()
    try:
        for name, obj in list(globals().items()):
            if name.startswith("test_") and callable(obj):
                obj()
                print(f"OK: {name}")
        print("Tous les tests du mode rapide ont réussi.")
    finally:
        os.chdir(old_cwd)
