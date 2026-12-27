"""Tests pytest de l'enquêteur GENIUS AI avec un faux LLM."""

from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException

from agent import orchestrator
from interface import api


def _creer_projet_test(racine: Path) -> None:
    """Crée un petit projet de test réaliste avec un fichier .env secret."""
    ctrl_dir = racine / "app"
    ctrl_dir.mkdir(parents=True, exist_ok=True)
    (ctrl_dir / "ProductController.php").write_text(
        "\n".join(
            [
                "<?php",
                "class ProductController {",
                "    public function update($request, $id) {",
                "        $product = Product::findOrFail($id);",
                "        $product->update($request->validated());",
                "        return response()->json($product, 200);",
                "    }",
                "}",
            ]
        ),
        encoding="utf-8",
    )
    (ctrl_dir / "Routes.php").write_text(
        "Route::put('/products/{id}', [ProductController::class, 'update']);\n",
        encoding="utf-8",
    )
    (racine / ".env").write_text("SECRET_TOKEN=TOP_SECRET_999\n", encoding="utf-8")
    (racine / ".env.example").write_text("SECRET_TOKEN=\n", encoding="utf-8")


def _creer_faux_llm(reponses: list[tuple[str | None, str | None]]):
    """Retourne un faux LLM qui renvoie les réponses prévues dans l'ordre et mémorise les prompts."""
    prompts_recus: list[tuple[str, str]] = []
    index = {"i": 0}

    def fake_llm(prompt_sys: str, msg_user: str) -> tuple[str | None, str | None]:
        prompts_recus.append((prompt_sys, msg_user))
        pos = index["i"]
        index["i"] += 1
        if pos >= len(reponses):
            return json.dumps({"action": "conclure", "reponse": "Fin", "preuves": []}), None
        return reponses[pos]

    return fake_llm, prompts_recus


def test_enquete_complete_chercher_lire_impact_conclure() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        repo_id = "repo_enq_ok"
        racine = Path(tmp) / f"demo-repo-{repo_id}"
        _creer_projet_test(racine)

        faux_llm, _ = _creer_faux_llm(
            [
                (json.dumps({"action": "chercher", "requete": "update product"}), None),
                (json.dumps({"action": "lire", "fichier": "app/ProductController.php", "debut": 1, "fin": 8}), None),
                (json.dumps({"action": "impact", "fichier": "app/ProductController.php"}), None),
                (
                    json.dumps(
                        {
                            "action": "conclure",
                            "reponse": "La mise à jour passe par ProductController::update().",
                            "preuves": [
                                {
                                    "fichier": "app/ProductController.php",
                                    "ligne": 5,
                                    "texte": "$product->update($request->validated());",
                                }
                            ],
                        }
                    ),
                    None,
                ),
            ]
        )

        etapes_live: list[int] = []
        old_cwd = os.getcwd()
        os.chdir(tmp)
        try:
            with patch.object(
                orchestrator,
                "chercher_code",
                return_value=[{"file": "app/ProductController.php", "start_line": 1, "end_line": 8, "content": ""}],
            ):
                res = orchestrator.repondre(
                    repo_id,
                    "Comment modifier un produit ?",
                    mode_enquete=True,
                    appel_llm=faux_llm,
                    on_step=lambda j: etapes_live.append(len(j)),
                )
        finally:
            os.chdir(old_cwd)

        assert res["outil"] == "enqueteur"
        assert res["status"] == "ok"
        assert "Preuves vérifiées" in res["reponse"]
        assert len(res["preuves"]) == 1
        assert res["preuves"][0]["file"] == "app/ProductController.php"
        assert res["preuves"][0]["start_line"] == 5
        assert [e["action"] for e in res["journal"]] == ["chercher", "lire", "impact", "conclure"]
        assert etapes_live == [1, 2, 3, 4]


def test_reformulation_en_anglais_si_recherche_inutile() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        repo_id = "repo_enq_en"
        racine = Path(tmp) / f"demo-repo-{repo_id}"
        _creer_projet_test(racine)

        faux_llm, prompts = _creer_faux_llm(
            [
                (json.dumps({"action": "chercher", "requete": "modifier un produit"}), None),
                (json.dumps({"action": "chercher", "requete": "update product"}), None),
                (json.dumps({"action": "lire", "fichier": "app/ProductController.php", "debut": 1, "fin": 8}), None),
                (
                    json.dumps(
                        {
                            "action": "conclure",
                            "reponse": "Trouvé via la recherche en anglais.",
                            "preuves": [
                                {
                                    "fichier": "app/ProductController.php",
                                    "ligne": 3,
                                    "texte": "public function update($request, $id) {",
                                }
                            ],
                        }
                    ),
                    None,
                ),
            ]
        )

        def fake_search(_repo: str, q: str, k: int = 5):
            if "modifier" in q:
                return []
            return [{"file": "app/ProductController.php", "start_line": 1, "end_line": 8, "content": ""}]

        old_cwd = os.getcwd()
        os.chdir(tmp)
        try:
            with patch.object(orchestrator, "chercher_code", side_effect=fake_search):
                res = orchestrator.repondre(repo_id, "Comment modifier un produit ?", mode_enquete=True, appel_llm=faux_llm)
        finally:
            os.chdir(old_cwd)

        assert res["status"] == "ok"
        assert res["journal"][0]["statut"] == "reformuler"
        assert "anglais" in prompts[1][1].lower()


def test_refuse_json_invalide_action_inconnue_et_action_repetee() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        repo_id = "repo_enq_bad"
        racine = Path(tmp) / f"demo-repo-{repo_id}"
        _creer_projet_test(racine)

        faux_llm, _ = _creer_faux_llm(
            [
                ("ceci n'est pas du json", None),
                (json.dumps({"action": "supprimer_tout"}), None),
                (json.dumps({"action": "lire", "fichier": "app/ProductController.php", "debut": 1, "fin": 8}), None),
                (json.dumps({"action": "lire", "fichier": "app/ProductController.php", "debut": 1, "fin": 8}), None),
                (
                    json.dumps(
                        {
                            "action": "conclure",
                            "reponse": "OK après corrections.",
                            "preuves": [
                                {
                                    "fichier": "app/ProductController.php",
                                    "ligne": 2,
                                    "texte": "class ProductController {",
                                }
                            ],
                        }
                    ),
                    None,
                ),
            ]
        )

        old_cwd = os.getcwd()
        os.chdir(tmp)
        try:
            res = orchestrator.repondre(repo_id, "Où est ProductController ?", mode_enquete=True, appel_llm=faux_llm)
        finally:
            os.chdir(old_cwd)

        assert res["status"] == "ok"
        statuts = [e["statut"] for e in res["journal"]]
        assert statuts == ["refusee", "refusee", "ok", "refusee", "termine"]
        assert res["journal"][0]["action"] == "invalide"
        assert res["journal"][1]["action"] == "refusee"
        assert "répétée" in res["journal"][3]["detail"].lower()


def test_refuse_preuves_absentes_non_lues_ou_fausses() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        repo_id = "repo_enq_proof"
        racine = Path(tmp) / f"demo-repo-{repo_id}"
        _creer_projet_test(racine)

        faux_llm, _ = _creer_faux_llm(
            [
                # 1. Conclusion sans preuve
                (json.dumps({"action": "conclure", "reponse": "Sans preuve", "preuves": []}), None),
                # 2. Preuve sur fichier non encore lu
                (
                    json.dumps(
                        {
                            "action": "conclure",
                            "reponse": "Pas lu",
                            "preuves": [{"fichier": "app/ProductController.php", "ligne": 2, "texte": "class ProductController {"}],
                        }
                    ),
                    None,
                ),
                # 3. Lecture réelle
                (json.dumps({"action": "lire", "fichier": "app/ProductController.php", "debut": 1, "fin": 8}), None),
                # 4. Preuve avec texte faux / inventé
                (
                    json.dumps(
                        {
                            "action": "conclure",
                            "reponse": "Texte faux",
                            "preuves": [{"fichier": "app/ProductController.php", "ligne": 2, "texte": "class FakeInvented {"}],
                        }
                    ),
                    None,
                ),
                # 5. Preuve exacte vérifiée en relisant le fichier
                (
                    json.dumps(
                        {
                            "action": "conclure",
                            "reponse": "Preuve exacte confirmée.",
                            "preuves": [{"fichier": "app/ProductController.php", "ligne": 2, "texte": "class ProductController {"}],
                        }
                    ),
                    None,
                ),
            ]
        )

        old_cwd = os.getcwd()
        os.chdir(tmp)
        try:
            res = orchestrator.repondre(repo_id, "Vérifie ProductController", mode_enquete=True, appel_llm=faux_llm)
        finally:
            os.chdir(old_cwd)

        assert res["status"] == "ok"
        assert res["journal"][0]["statut"] == "refusee"
        assert res["journal"][1]["statut"] == "refusee"
        assert res["journal"][3]["statut"] == "refusee"
        assert res["journal"][4]["statut"] == "termine"


def test_quota_groq_depasse_arrete_enquete_sans_boucle() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        repo_id = "repo_enq_quota"
        racine = Path(tmp) / f"demo-repo-{repo_id}"
        _creer_projet_test(racine)

        faux_llm, prompts = _creer_faux_llm(
            [(None, "Error code: 429 - rate_limit_exceeded")]
        )

        old_cwd = os.getcwd()
        os.chdir(tmp)
        try:
            res = orchestrator.repondre(repo_id, "Question", mode_enquete=True, appel_llm=faux_llm)
        finally:
            os.chdir(old_cwd)

        assert res["status"] == "quota_depasse"
        assert len(prompts) == 1
        assert "quota" in res["reponse"].lower()
        assert res["journal"][0]["statut"] == "erreur"


def test_secours_classique_apres_6_etapes_max() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        repo_id = "repo_enq_max"
        racine = Path(tmp) / f"demo-repo-{repo_id}"
        _creer_projet_test(racine)

        reponses = [
            (json.dumps({"action": "chercher", "requete": f"query {i}"}), None)
            for i in range(8)
        ]
        faux_llm, prompts = _creer_faux_llm(reponses)

        old_cwd = os.getcwd()
        os.chdir(tmp)
        try:
            with (
                patch.object(orchestrator, "chercher_code", return_value=[]),
                patch.object(
                    orchestrator,
                    "_repondre_classique",
                    return_value={"reponse": "Réponse de secours", "sources": [], "outil": "chercher_code"},
                ) as mock_secours,
            ):
                res = orchestrator.repondre(repo_id, "Question complexe", mode_enquete=True, appel_llm=faux_llm)
        finally:
            os.chdir(old_cwd)

        assert len(prompts) == 6
        assert len(res["journal"]) == 6
        assert res["enquete_statut"] == "max_etapes"
        assert res["reponse"] == "Réponse de secours"
        mock_secours.assert_called_once()


def test_securite_env_hors_dossier_et_404_projet_inconnu() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        repo_id = "repo_enq_sec"
        racine = Path(tmp) / f"demo-repo-{repo_id}"
        _creer_projet_test(racine)
        # Crée aussi un demo-repo piège pour vérifier qu'on ne retombe JAMAIS dessus
        piege = Path(tmp) / "demo-repo"
        piege.mkdir()
        (piege / "trap.txt").write_text("NE PAS LIRE", encoding="utf-8")

        faux_llm, prompts = _creer_faux_llm(
            [
                (json.dumps({"action": "lire", "fichier": ".env", "debut": 1, "fin": 5}), None),
                (json.dumps({"action": "lire", "fichier": ".env.example", "debut": 1, "fin": 5}), None),
                (json.dumps({"action": "lire", "fichier": "../demo-repo/trap.txt", "debut": 1, "fin": 5}), None),
                (json.dumps({"action": "lire", "fichier": "app/ProductController.php", "debut": 1, "fin": 8}), None),
                (
                    json.dumps(
                        {
                            "action": "conclure",
                            "reponse": "Seul le fichier autorisé a été lu.",
                            "preuves": [
                                {
                                    "fichier": "app/ProductController.php",
                                    "ligne": 2,
                                    "texte": "class ProductController {",
                                }
                            ],
                        }
                    ),
                    None,
                ),
            ]
        )

        old_cwd = os.getcwd()
        os.chdir(tmp)
        try:
            res = orchestrator.repondre(repo_id, "Lis les fichiers", mode_enquete=True, appel_llm=faux_llm)
            assert res["status"] == "ok"
            # Aucun secret .env ni trap.txt envoyé au LLM
            tout_envoye = "\n".join(msg for _, msg in prompts)
            assert "TOP_SECRET_999" not in tout_envoye
            assert "NE PAS LIRE" not in tout_envoye
            assert res["journal"][0]["statut"] == "refusee"
            assert res["journal"][1]["statut"] == "refusee"
            assert res["journal"][2]["statut"] == "refusee"

            # Projet inconnu dans repondre -> not_found sans utiliser demo-repo
            res_inconnu = orchestrator.repondre("projet_inconnu_xyz", "Bonjour", mode_enquete=True, appel_llm=faux_llm)
            assert res_inconnu["status"] == "not_found"

            # Projet inconnu dans API -> HTTP 404 sans utiliser demo-repo
            with patch.object(api.storage, "get_project", return_value=None):
                raised_404 = False
                try:
                    api._resolve_existing_repo_dir("projet_inconnu_xyz", "default")
                except HTTPException as exc:
                    assert exc.status_code == 404
                    raised_404 = True
                assert raised_404
        finally:
            os.chdir(old_cwd)


if __name__ == "__main__":
    old_cwd = os.getcwd()
    try:
        for name, obj in list(globals().items()):
            if name.startswith("test_") and callable(obj):
                obj()
                print(f"OK: {name}")
        print("Tous les tests enquêteur ont réussi.")
    finally:
        os.chdir(old_cwd)
