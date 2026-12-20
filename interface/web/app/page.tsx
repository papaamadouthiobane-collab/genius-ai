"use client";

import { FormEvent, useState } from "react";

// URL de base de l'API FastAPI locale
const API_URL = "http://localhost:8000";
const REPO_ID = "test1";

// Représente une source retournée par POST /chat
interface Source {
  file: string;
  start_line: number;
  end_line: number;
}

// Représente la réponse JSON de POST /chat
interface ChatResponse {
  reponse: string;
  sources: Source[];
}

export default function Home() {
  const [question, setQuestion] = useState("");
  const [reponse, setReponse] = useState<string | null>(null);
  const [sources, setSources] = useState<Source[]>([]);
  const [chargement, setChargement] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  // État du panneau latéral d'aperçu de fichier
  const [sourceActive, setSourceActive] = useState<Source | null>(null);
  const [contenuFichier, setContenuFichier] = useState<string>("");
  const [chargementFichier, setChargementFichier] = useState(false);
  const [erreurFichier, setErreurFichier] = useState<string | null>(null);

  // Envoie la question à l'agent via POST /chat
  const handleDemander = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const questionNettoyee = question.trim();
    if (!questionNettoyee) {
      setErreur("Veuillez saisir une question avant d'envoyer.");
      return;
    }

    setChargement(true);
    setErreur(null);
    setReponse(null);
    setSources([]);

    try {
      const res = await fetch(`${API_URL}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          repo_id: REPO_ID,
          question: questionNettoyee,
        }),
      });

      if (!res.ok) {
        let message = `Erreur serveur (${res.status}).`;
        try {
          const data = (await res.json()) as { detail?: string };
          if (data.detail) {
            message = data.detail;
          }
        } catch {
          // Conserve le message par défaut si la réponse n'est pas en JSON
        }
        throw new Error(message);
      }

      const data = (await res.json()) as ChatResponse;
      setReponse(data.reponse);
      setSources(Array.isArray(data.sources) ? data.sources : []);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Impossible de contacter l'API GENIUS AI.";
      setErreur(message);
    } finally {
      setChargement(false);
    }
  };

  // Charge le contenu du fichier sélectionné dans le panneau latéral
  const handleOuvrirSource = async (source: Source) => {
    setSourceActive(source);
    setChargementFichier(true);
    setErreurFichier(null);
    setContenuFichier("");

    try {
      const url = `${API_URL}/repo/${REPO_ID}/file?path=${encodeURIComponent(
        source.file
      )}`;
      const res = await fetch(url);

      if (!res.ok) {
        let message = `Impossible de charger le fichier (${res.status}).`;
        try {
          const data = (await res.json()) as { detail?: string };
          if (data.detail) {
            message = data.detail;
          }
        } catch {
          // Conserve le message par défaut si la réponse n'est pas en JSON
        }
        throw new Error(message);
      }

      const texte = await res.text();
      setContenuFichier(texte);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Erreur lors de la lecture du fichier.";
      setErreurFichier(message);
    } finally {
      setChargementFichier(false);
    }
  };

  const fermerPanneau = () => {
    setSourceActive(null);
    setContenuFichier("");
    setErreurFichier(null);
  };

  const lignes = contenuFichier.split(/\r?\n/);

  return (
    <div className="min-h-screen bg-slate-900 text-slate-100">
      <div className="mx-auto flex min-h-screen max-w-7xl flex-col gap-6 px-4 py-8 lg:flex-row">
        {/* Zone principale : en-tête, formulaire, réponse et sources */}
        <main className="flex-1 min-w-0">
          <header className="mb-8">
            <h1 className="text-4xl font-bold tracking-tight text-blue-400">
              GENIUS AI
            </h1>
            <p className="mt-2 text-lg text-slate-300">
              L&apos;agent intelligent pour comprendre ton code
            </p>
          </header>

          {/* Formulaire de question */}
          <form
            onSubmit={handleDemander}
            className="flex flex-col gap-3 sm:flex-row"
          >
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Pose ta question sur le projet Laravel..."
              disabled={chargement}
              className="flex-1 rounded-lg border border-slate-700 bg-slate-800 px-4 py-3 text-slate-100 placeholder-slate-400 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/40 disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={chargement}
              className="rounded-lg bg-blue-600 px-6 py-3 font-semibold text-white transition hover:bg-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-400 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {chargement ? "Analyse..." : "Demander"}
            </button>
          </form>

          {/* Indicateur de chargement */}
          {chargement && (
            <div className="mt-6 flex items-center gap-3 rounded-lg border border-blue-500/30 bg-slate-800/80 px-4 py-3 text-blue-300">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-blue-400 border-t-transparent" />
              <span>L&apos;agent analyse le dépôt et prépare sa réponse...</span>
            </div>
          )}

          {/* Message d'erreur */}
          {erreur && (
            <div
              role="alert"
              className="mt-6 rounded-lg border border-red-500/40 bg-red-950/60 px-4 py-3 text-red-300"
            >
              {erreur}
            </div>
          )}

          {/* Bloc de réponse */}
          {reponse !== null && (
            <section className="mt-6 rounded-xl border border-slate-700 bg-slate-800 p-6 shadow-lg">
              <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-blue-400">
                Réponse
              </h2>
              <div className="whitespace-pre-wrap leading-relaxed text-slate-100">
                {reponse}
              </div>

              {/* Boutons de sources cliquables */}
              {sources.length > 0 && (
                <div className="mt-6 border-t border-slate-700 pt-4">
                  <h3 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">
                    Sources
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {sources.map((source, index) => {
                      const label = `${source.file}:${source.start_line}-${source.end_line}`;
                      const estActive =
                        sourceActive?.file === source.file &&
                        sourceActive?.start_line === source.start_line &&
                        sourceActive?.end_line === source.end_line;

                      return (
                        <button
                          key={`${label}-${index}`}
                          type="button"
                          onClick={() => handleOuvrirSource(source)}
                          className={`rounded-md border px-3 py-1.5 font-mono text-sm transition ${
                            estActive
                              ? "border-blue-400 bg-blue-600/30 text-blue-200"
                              : "border-slate-600 bg-slate-900 text-blue-400 hover:border-blue-500 hover:bg-slate-700"
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          )}
        </main>

        {/* Panneau latéral d'affichage du fichier source */}
        {sourceActive && (
          <aside className="flex w-full flex-col rounded-xl border border-slate-700 bg-slate-950 shadow-xl lg:w-[46%] lg:max-h-[calc(100vh-4rem)] lg:sticky lg:top-8">
            <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate font-mono text-sm font-semibold text-blue-400">
                  {sourceActive.file}
                </p>
                <p className="text-xs text-slate-400">
                  Lignes {sourceActive.start_line}–{sourceActive.end_line}
                </p>
              </div>
              <button
                type="button"
                onClick={fermerPanneau}
                className="rounded-md border border-slate-700 px-3 py-1 text-xs font-medium text-slate-300 transition hover:border-slate-500 hover:bg-slate-800 hover:text-white"
              >
                Fermer
              </button>
            </div>

            <div className="flex-1 overflow-auto p-4 font-mono text-xs leading-5">
              {chargementFichier && (
                <div className="flex items-center gap-2 text-blue-300">
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-blue-400 border-t-transparent" />
                  <span>Chargement du fichier...</span>
                </div>
              )}

              {erreurFichier && (
                <div
                  role="alert"
                  className="rounded-md border border-red-500/40 bg-red-950/60 px-3 py-2 text-red-300"
                >
                  {erreurFichier}
                </div>
              )}

              {!chargementFichier && !erreurFichier && (
                <pre className="m-0">
                  <code>
                    {lignes.map((ligne, idx) => {
                      const numeroLigne = idx + 1;
                      const estSurlignee =
                        numeroLigne >= sourceActive.start_line &&
                        numeroLigne <= sourceActive.end_line;

                      return (
                        <div
                          key={numeroLigne}
                          className={`flex px-2 ${
                            estSurlignee
                              ? "border-l-2 border-blue-400 bg-blue-500/15"
                              : "border-l-2 border-transparent"
                          }`}
                        >
                          <span className="mr-4 w-10 shrink-0 select-none text-right text-slate-500">
                            {numeroLigne}
                          </span>
                          <span className="whitespace-pre text-slate-200">
                            {ligne || " "}
                          </span>
                        </div>
                      );
                    })}
                  </code>
                </pre>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
