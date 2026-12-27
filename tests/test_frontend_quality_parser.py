"""Tests de la logique frontend de parsing/catégorisation de qualité (via tsc + node)."""

from __future__ import annotations

import json
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT / "interface" / "web"
TS_FILE = WEB_DIR / "app" / "_lib" / "projectAnalysis.ts"


def test_parser_qualite_sans_cartes_generiques_et_compteurs_coherents() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        out_dir = Path(tmp)
        tsc_bin = WEB_DIR / "node_modules" / "typescript" / "bin" / "tsc"
        subprocess.run(
            [
                "node",
                str(tsc_bin),
                str(TS_FILE),
                "--target",
                "ES2020",
                "--module",
                "CommonJS",
                "--moduleResolution",
                "node",
                "--esModuleInterop",
                "--skipLibCheck",
                "--outDir",
                str(out_dir),
            ],
            check=True,
        )

        compiled = str(out_dir / "projectAnalysis.js").replace("\\", "\\\\")
        js_code = f"""
const assert = require("assert");
const mod = require("{compiled}");

// 1. Aucun "Passage à relire" même si la réponse contient des sources mais aucune puce exploitable
const cssRes = mod.parserReponseQualite(
  "**Analyse de qualité de `CSS/style.css`** — Score (règles uniquement) : **100/100**\\nAucun signal de dette technique détecté.",
  [
    {{ file: "CSS/style.css", start_line: 16, end_line: 16 }},
    {{ file: "CSS/style.css", start_line: 21, end_line: 21 }},
    {{ file: "CSS/style.css", start_line: 24, end_line: 24 }}
  ]
);
assert.strictEqual(cssRes.items.length, 0);
assert.strictEqual(cssRes.score, 100);

// 2. Parsing du nouveau format Markdown backend (règles + IA + gravité mineure -> faible + couverture)
const md = [
  "**Analyse de qualité de `demo-repo/ (top 20)`** — Score (règles uniquement) : **94/100**",
  "**Couverture :** 5 fichier(s) analysé(s) (120 ligne(s)).",
  "**Fichiers laissés de côté (2) :** `.env (exclu : fichier sensible)`, `empty.php (fichier vide)`",
  "",
  "### Problèmes détectés par les règles (2)",
  "- **[moyenne]** `app/A.php:10-55` — **Fonction volumineuse : store()** : Trop longue pour la lecture.",
  "  - *Correction proposée :* Découper store().",
  "- **[faible]** `app/A.php:60` — **Tâche restante (TODO)** : Un commentaire TODO subsiste.",
  "",
  "### Suggestions de l'IA — à vérifier (n'affecte pas le score)",
  "- **[critique]** `app/A.php:20` — **Injection potentielle** : Saisie non filtrée.",
  "  - *Correction proposée :* Utiliser une requête préparée.",
].join("\\n");
const parsed = mod.parserReponseQualite(md, []);
assert.strictEqual(parsed.score, 94);
assert.strictEqual(parsed.couverture.nbFichiersAnalyses, 5);
assert.strictEqual(parsed.couverture.fichiersLaissesDeCote.length, 2);
assert.strictEqual(parsed.items.length, 3);
assert.strictEqual(parsed.items[0].type, "qualite");
assert.strictEqual(parsed.items[0].correction, "Découper store().");
assert.strictEqual(parsed.items[1].type, "avertissement");
assert.ok(parsed.items[1].verification);
assert.strictEqual(parsed.items[2].type, "suggestion");
assert.strictEqual(parsed.items[2].sourceType, "ia");

// 3. Rapport structuré : erreur réelle, qualité != erreur, gravité inconnue => indeterminee, dédoublonnage
const struct = mod.construireRapportQualiteDepuisResult(
  {{
    quality_report: {{
      score: 80,
      cible: "app.py",
      nb_fichiers_analyses: 1,
      nb_lignes_analysees: 50,
      fichiers_laisses_de_cote: ["big.py (au-delà du top 20)"],
      fichiers_non_envoyes_ia: [],
      statut_ia: "ok",
      items: [
        {{
          titre: "SyntaxError détectée",
          categorie: "erreur",
          gravite: "critique",
          source_type: "outil",
          file: "app.py",
          start_line: 3,
          end_line: 3,
          extrait: "if x = 1:",
          explication: "Affectation au lieu d'une comparaison dans la condition.",
          correction: "Remplacer '=' par '=='.",
          verifie: true,
        }},
        {{
          titre: "Fonction volumineuse : run()",
          categorie: "qualite",
          gravite: "moyenne",
          source_type: "regle",
          file: "app.py",
          start_line: 10,
          end_line: 60,
          explication: "Difficile à relire.",
          verifie: true,
        }},
        {{
          titre: "Point sans gravité connue",
          categorie: "avertissement",
          gravite: "",
          source_type: "regle",
          file: "app.py",
          start_line: 7,
          end_line: 7,
          explication: "Hypothèse à vérifier sur entrée nulle.",
          verifie: false,
        }},
        {{
          titre: "Point sans gravité connue",
          categorie: "avertissement",
          gravite: "",
          source_type: "regle",
          file: "app.py",
          start_line: 7,
          end_line: 7,
          explication: "Doublon.",
          verifie: false,
        }},
        {{
          titre: "",
          categorie: "avertissement",
          gravite: "moyenne",
          file: "app.py",
          start_line: 1,
          end_line: 1,
          explication: "",
        }},
      ],
    }},
  }},
  "",
  []
);
assert.strictEqual(struct.items.length, 3);
assert.strictEqual(struct.items[0].type, "erreur");
assert.strictEqual(struct.items[0].extrait, "if x = 1:");
assert.strictEqual(struct.items[1].type, "qualite");
assert.strictEqual(struct.items[2].type, "avertissement");
assert.strictEqual(struct.items[2].gravite, "indeterminee");

// 4. Vérification de la cohérence des compteurs après filtrage par gravité
const filtreGravite = "indeterminee";
const parGrav = struct.items.filter((i) => i.gravite === filtreGravite);
assert.strictEqual(parGrav.length, 1);
assert.strictEqual(parGrav.filter((i) => i.type === "erreur").length, 0);
assert.strictEqual(parGrav.filter((i) => i.type === "avertissement").length, 1);

// 5. Fallback historique (sans crochets de gravité) => gravité indeterminee si absente et pas de "Passage à relire"
const legacy = mod.parserReponseQualite(
  "**Analyse de qualité de `demo-repo/`** — Score : **90/100** (1 signal détecté)\\n- `foo.js:12` — Signal exotique inconnu",
  [{{ file: "foo.js", start_line: 12, end_line: 12 }}]
);
assert.strictEqual(legacy.items.length, 0);

console.log({json.dumps("OK: test_parser_qualite_sans_cartes_generiques_et_compteurs_coherents")});
"""
        res = subprocess.run(["node", "-e", js_code], capture_output=True, text=True)
        if res.returncode != 0:
            raise AssertionError(f"Échec Node test :\nSTDOUT: {res.stdout}\nSTDERR: {res.stderr}")
        print(res.stdout.strip())


if __name__ == "__main__":
    test_parser_qualite_sans_cartes_generiques_et_compteurs_coherents()
