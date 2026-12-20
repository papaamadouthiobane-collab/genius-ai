# Architecture — GENIUS AI

## Principe
GENIUS AI est un agent IA : il comprend une demande, choisit des outils,
agit sur un dépôt, observe, puis répond avec sources (`fichier:ligne`).

## Couches
1. Interface (Next.js) — `interface/web/app/page.tsx`
2. API (FastAPI) — `interface/api.py`
3. Orchestrateur — `agent/orchestrator.py`
4. Outil — `agent/tools/search.py` (chercher_code)
5. Index — `indexer/indexer.py` (embeddings locaux + ChromaDB)
6. Modèle IA — Groq (`openai/gpt-oss-120b`)

## Pipeline
- `indexer/indexer.py` : découpe `demo-repo/` en chunks de 60 lignes,
  préfixe `Fichier: {file}`, embeddings `all-MiniLM-L6-v2`, stockage ChromaDB
- `agent/tools/search.py` : embed la query, cherche k chunks, filtre
  `.gitignore`, `README.md`, `composer.json`, `config/*`, `storage/*`
- `agent/orchestrator.py` : prompt système (réponse sourcée uniquement) + Groq
- `interface/api.py` : `/chat`, `/repo/{id}/tree`, `/repo/{id}/file`
- `interface/web/app/page.tsx` : chat + sources cliquables + panneau latéral surligné

## Outils implémentés
- `chercher_code` — recherche sémantique dans le dépôt
- `lister_structure` — arborescence via `/repo/{id}/tree`
- `expliquer_fichier` — lecture via `/repo/{id}/file` + LLM

## Scénario de démo
Repo Laravel → question « Comment ajouter un produit ? »
→ l'agent cherche dans le dépôt → réponse sourcée avec sources cliquables
