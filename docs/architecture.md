# Architecture — GENIUS AI

## Principe
GENIUS AI est un agent IA : il comprend une demande, choisit l'outil adapté,
agit sur un dépôt, observe, puis répond avec sources (`fichier:ligne`).

## Couches
1. Interface (Next.js) — `interface/web/app/page.tsx`
2. API (FastAPI) — `interface/api.py`
3. Orchestrateur — `agent/orchestrator.py` (routage par intention)
4. Outils — `agent/tools/` (4 outils)
5. Index — `indexer/indexer.py` (embeddings locaux + ChromaDB)
6. Modèle IA — Groq (`openai/gpt-oss-120b`)

## Les 4 outils de l'agent
| Outil | Rôle | Déclencheur |
|---|---|---|
| `chercher_code` | Comprendre le code, retrouver les fichiers | Question générale |
| `analyser_impact` | Anticiper les effets d'une modification | « impact », « affecté », « modifier » |
| `analyser_erreur` | Diagnostiquer un bug | « erreur », « bug », « exception » |
| `suggerer_tests` | Proposer des vérifications | « test », « vérifier » |

## Pipeline
- `indexer/indexer.py` : découpe `demo-repo/` en chunks de 60 lignes,
  préfixe `Fichier: {file}`, embeddings `all-MiniLM-L6-v2`, stockage ChromaDB
- `agent/tools/search.py` : embed la query, cherche k chunks, filtre
  `.gitignore`, `README.md`, `composer.json`, `config/*`, `storage/*`
- `agent/orchestrator.py` : détecte l'intention → appelle le bon outil → Groq → réponse sourcée
- `interface/api.py` : `/chat`, `/repo/{id}/tree`, `/repo/{id}/file`
- `interface/web/app/page.tsx` : chat + badge outil + sources cliquables + panneau latéral surligné

## Démo — 4 questions, 4 outils
1. « Comment ajouter un produit ? » → `chercher_code`
2. « Quels fichiers impactés si je modifie Product.php ? » → `analyser_impact`
3. « J'ai une erreur SQLSTATE[42S02]... » → `analyser_erreur`
4. « Quels tests après avoir modifié ProductController ? » → `suggerer_tests`

## Différenciateur vs chatbot
- L'agent **choisit seul** son outil selon la question (badge visible dans l'interface)
- Chaque réponse cite `fichier:ligne` réel du dépôt
- Si l'info n'est pas dans le dépôt, il le dit explicitement

## Upload de projet par l'étudiant
- `POST /repo/upload` : reçoit un ZIP (max 50 Mo), l'extrait dans `demo-repo-{repo_id}/`
- `index_repo` est appelé automatiquement → embeddings + ChromaDB
- `repo_id` dynamique côté interface (state React)
- Les 4 outils lisent `demo-repo-{repo_id}/` si le dossier existe, sinon `demo-repo/`
- L'étudiant peut donc déposer son propre projet et poser ses questions

| `expliquer_fonction` | Expliquer une fonction/méthode précise | « fonction », « méthode », « comment fonctionne » |
| `analyser_qualite` | Évaluer la qualité du code (dette technique) | « qualité », « propre », « dette », « smell » |