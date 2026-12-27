# GENIUS AI

Agent IA pour comprendre un projet que l'on n'a pas écrit : poser des questions sur le code, analyser une erreur, évaluer l'impact d'une modification et obtenir des suggestions de tests.

Projet réalisé pour le Hackathon Agents IA ISI 2026, filière Génie logiciel.

## Fonctionnalités

- Import d'un projet au format ZIP (50 Mo maximum pour l'archive)
- Arborescence du projet et affichage du code avec les sources citées
- Recherche dans le code et explications
- Analyse d'erreur, d'impact et de qualité
- Suggestions de tests

## Technologies

- **API** : Python, FastAPI
- **Recherche** : ChromaDB, sentence-transformers (`all-MiniLM-L6-v2`)
- **Modèle de langage** : Groq (`openai/gpt-oss-120b`)
- **Interface** : Next.js, React

## Structure

```text
agent/        orchestrateur et outils de l'agent
indexer/      indexation du code
interface/    API (api.py) et site web (web/)
demo-repo/    application Laravel de démonstration
docs/         documentation
```

## Installation (Windows, PowerShell)

Prérequis : Python 3.10 ou plus récent, Node.js 20.9 ou plus récent, et une clé API Groq.

Depuis la racine du projet :

```powershell
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

Ouvrez `.env` et remplacez la valeur de `GROQ_API_KEY` par votre clé. Ne publiez jamais ce fichier.

## Lancement

Terminal 1, à la racine du projet, avec l'environnement virtuel activé :

```powershell
python -m uvicorn interface.api:app --host 127.0.0.1 --port 8000
```

Terminal 2 :

```powershell
cd interface/web
npm install
npm run dev
```

Ouvrez ensuite http://localhost:3000.

Au premier lancement, le modèle de recherche est téléchargé : une connexion internet est nécessaire.

## Utilisation

1. Compressez un projet en ZIP, sans fichiers secrets ni dépendances (`node_modules`, `vendor`).
2. Importez-le dans l'interface et attendez la fin de l'indexation.
3. Posez une question, par exemple :
   - « Comment ajouter un produit ? »
   - « Quel est l'impact d'une modification de Product.php ? »
   - « Quels tests pour ProductController.php ? »
   - « Analyse la qualité de ProductController.php »

Pour la démonstration, compressez le dossier `demo-repo` et importez-le.

## Confidentialité

Des extraits du code importé peuvent être envoyés à Groq pour produire les réponses. N'importez pas un projet contenant des mots de passe ou des clés.

## Limites

- Les réponses de l'IA peuvent être fausses : vérifiez les fichiers et les lignes cités.
- Les tests suggérés doivent être relus et exécutés par vous.
- L'application est prévue pour un usage local, sans authentification.

## Projet de démonstration

`demo-repo` est une application Laravel de gestion de produits.
Origine : [https://github.com/allphptricks/laravel-10-crud.git]

## Équipe

| Membre | Rôle |
|---|---|
| Papa Amadou Thiobane | Capitaine, coordination, intégration finale |
| Bintou Fofana | Interface web |
| Oumou Kalsoum Camara | Indexeur et recherche |
| Ezechiel Jhonson | Agent et API |