"use client";

import { useState } from "react";
import {
  ResultatTestsParse,
  Source,
  StatutTestItem,
  TestRunResult,
} from "../../_lib/projectAnalysis";

interface SuggestedTestsTabProps {
  fichiers: string[];
  resultat: ResultatTestsParse | null;
  execution: TestRunResult | null;
  chargement: boolean;
  executionEnCours: boolean;
  erreur: string | null;
  erreurExecution: string | null;
  onLancerTestsProjet: () => void;
  onLancerTestsFichier: (fichierCible: string) => void;
  onExecuterTests: () => void;
  onOuvrirSource: (source: Source) => void;
}

const STYLES_STATUT_TEST: Record<StatutTestItem, { label: string; classe: string }> = {
  suggere: {
    label: "Suggéré",
    classe: "border-cyan-500/40 bg-cyan-500/15 text-cyan-300",
  },
  en_attente: {
    label: "En attente d'exécution",
    classe: "border-amber-500/40 bg-amber-500/15 text-amber-300",
  },
  reussi: {
    label: "Réussi",
    classe: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
  },
  echoue: {
    label: "Échoué",
    classe: "border-red-500/40 bg-red-500/15 text-red-300",
  },
};

const LABELS_CAS: Record<string, { label: string; classe: string }> = {
  nominal: {
    label: "Cas de réussite",
    classe: "border-emerald-500/35 bg-emerald-500/10 text-emerald-300",
  },
  echec: {
    label: "Cas d'échec",
    classe: "border-red-500/35 bg-red-500/10 text-red-300",
  },
  validation: {
    label: "Validation",
    classe: "border-orange-500/35 bg-orange-500/10 text-orange-300",
  },
  general: {
    label: "Scénario",
    classe: "border-slate-700 bg-slate-900 text-slate-300",
  },
};

export function SuggestedTestsTab({
  fichiers,
  resultat,
  execution,
  chargement,
  executionEnCours,
  erreur,
  erreurExecution,
  onLancerTestsProjet,
  onLancerTestsFichier,
  onExecuterTests,
  onOuvrirSource,
}: SuggestedTestsTabProps) {
  const [fichierCible, setFichierCible] = useState(fichiers[0] ?? "");
  const cibleActive = fichierCible || fichiers[0] || "";

  const nbSuggeres = resultat?.scenarios.length ?? 0;
  const nbReussis = execution?.nb_reussis ?? 0;
  const nbEchoues = execution?.nb_echoues ?? 0;
  const nbEnAttente = execution ? 0 : nbSuggeres;

  return (
    <div className="space-y-5">
      {/* Actions principales : plan global + exécution des tests */}
      <div className="rounded-2xl border border-slate-700/60 bg-slate-950/60 p-4 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h4 className="mb-1 text-sm font-bold text-slate-100">
              Tests du projet (
              <code className="font-mono text-xs text-emerald-300">suggerer_tests_projet</code>
              )
            </h4>
            <p className="text-xs text-slate-400">
              Analyse tout le dépôt pour détecter les tests existants, les méthodes à couvrir
              et exécuter automatiquement la suite de tests (Laravel, Python ou JS/TS).
            </p>
          </div>
          {typeof resultat?.nbFichiersAnalyses === "number" && (
            <span className="rounded-full border border-cyan-500/35 bg-cyan-500/10 px-2.5 py-1 font-mono text-[11px] text-cyan-300">
              {resultat.nbFichiersAnalyses} fichier{resultat.nbFichiersAnalyses > 1 ? "s" : ""} analysé
              {resultat.nbFichiersAnalyses > 1 ? "s" : ""}
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            disabled={chargement}
            onClick={onLancerTestsProjet}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-500 to-cyan-500 px-5 py-2.5 text-xs font-semibold text-white transition hover:from-blue-400 hover:to-cyan-400 disabled:opacity-50"
          >
            {chargement ? (
              <>
                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                <span>Génération…</span>
              </>
            ) : (
              <span>Suggérer des tests pour tout le projet</span>
            )}
          </button>

          <button
            type="button"
            disabled={executionEnCours}
            onClick={onExecuterTests}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-500/50 bg-emerald-500/15 px-5 py-2.5 text-xs font-semibold text-emerald-200 transition hover:border-emerald-400 hover:bg-emerald-500/25 disabled:opacity-50"
          >
            {executionEnCours ? (
              <>
                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-emerald-300 border-t-transparent" />
                <span>Exécution en cours…</span>
              </>
            ) : (
              <span>Exécuter les tests</span>
            )}
          </button>
        </div>

        {/* Option secondaire : cibler un fichier précis */}
        <div className="border-t border-slate-800/80 pt-3">
          <p className="mb-2 text-[11px] font-medium text-slate-400">
            Ou cibler un fichier précis (optionnel) :
          </p>
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <select
              value={cibleActive}
              onChange={(e) => setFichierCible(e.target.value)}
              aria-label="Fichier cible optionnel pour les suggestions de tests"
              className="min-w-0 flex-1 rounded-xl border border-slate-700/70 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-emerald-400/70"
            >
              {fichiers.length === 0 ? (
                <option value="">Aucun fichier disponible</option>
              ) : (
                fichiers.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              disabled={chargement || !cibleActive}
              onClick={() => onLancerTestsFichier(cibleActive)}
              className="shrink-0 rounded-xl border border-slate-600/70 bg-slate-800/80 px-4 py-2 text-xs font-medium text-slate-200 transition hover:border-cyan-400/60 hover:text-cyan-200 disabled:opacity-50"
            >
              Analyser ce fichier
            </button>
          </div>
        </div>
      </div>

      {erreur && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/40 bg-red-950/50 px-4 py-3 text-xs text-red-200"
        >
          {erreur}
        </div>
      )}

      {erreurExecution && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/40 bg-red-950/50 px-4 py-3 text-xs text-red-200"
        >
          {erreurExecution}
        </div>
      )}

      {/* Compteurs dynamiques */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-cyan-500/35 bg-slate-950/55 p-3">
          <p className="text-[11px] text-slate-400">Tests suggérés</p>
          <p className="mt-1 text-xl font-bold text-cyan-300">{nbSuggeres}</p>
        </div>
        <div className="rounded-xl border border-amber-500/35 bg-slate-950/55 p-3">
          <p className="text-[11px] text-slate-400">En attente</p>
          <p className="mt-1 text-xl font-bold text-amber-300">{nbEnAttente}</p>
        </div>
        <div className="rounded-xl border border-emerald-500/35 bg-slate-950/55 p-3">
          <p className="text-[11px] text-slate-400">Exécutés réussis</p>
          <p className="mt-1 text-xl font-bold text-emerald-300">{nbReussis}</p>
        </div>
        <div className="rounded-xl border border-red-500/35 bg-slate-950/55 p-3">
          <p className="text-[11px] text-slate-400">Exécutés échoués</p>
          <p className="mt-1 text-xl font-bold text-red-300">{nbEchoues}</p>
        </div>
      </div>

      {/* Résultats de l'exécution réelle des tests */}
      {execution && (
        <div
          className={`rounded-2xl border p-4 space-y-3 ${
            execution.statut === "reussi"
              ? "border-emerald-500/40 bg-emerald-950/20"
              : execution.statut === "echoue"
                ? "border-red-500/40 bg-red-950/20"
                : "border-amber-500/40 bg-amber-950/20"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                  execution.statut === "reussi"
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                    : execution.statut === "echoue"
                      ? "border-red-500/40 bg-red-500/15 text-red-300"
                      : "border-amber-500/40 bg-amber-500/15 text-amber-300"
                }`}
              >
                {execution.statut === "reussi"
                  ? "Exécution réussie"
                  : execution.statut === "echoue"
                    ? "Exécution échouée"
                    : "Non supporté"}
              </span>
              {execution.commande && (
                <code className="rounded-md border border-slate-700/70 bg-slate-950/70 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                  {execution.commande}
                </code>
              )}
            </div>

            <div className="flex items-center gap-3 font-mono text-[11px]">
              <span className="text-emerald-300">{execution.nb_reussis} réussi{execution.nb_reussis > 1 ? "s" : ""}</span>
              <span className="text-red-300">{execution.nb_echoues} échoué{execution.nb_echoues > 1 ? "s" : ""}</span>
              <span className="text-slate-400">{execution.duree_ms} ms</span>
            </div>
          </div>

          <pre className="max-h-72 overflow-auto rounded-xl border border-slate-800 bg-slate-950/90 p-3 font-mono text-xs leading-5 text-slate-200 whitespace-pre-wrap">
            {execution.sortie || "(Aucune sortie retournée)"}
          </pre>
        </div>
      )}

      {chargement ? (
        <div className="flex items-center gap-2.5 py-8 text-sm text-cyan-300">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-cyan-400 border-t-transparent" />
          <span>Analyse des méthodes et des tests existants…</span>
        </div>
      ) : !resultat ? (
        <div className="rounded-2xl border border-dashed border-slate-700/70 bg-slate-950/40 p-8 text-center text-xs text-slate-400">
          Clique sur <strong>« Suggérer des tests pour tout le projet »</strong> ou choisis un
          fichier précis pour générer un plan de tests.
        </div>
      ) : (
        <div className="space-y-5">
          {/* Tests existants */}
          <div className="rounded-2xl border border-slate-700/60 bg-slate-950/55 p-4">
            <h5 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Fichiers de tests existants détectés ({resultat.testsExistants.length})
            </h5>
            {resultat.testsExistants.length === 0 ? (
              <p className="text-xs text-slate-500">
                Aucun fichier de test détecté dans ce dépôt.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {resultat.testsExistants.map((testFile) => (
                  <button
                    key={testFile}
                    type="button"
                    onClick={() =>
                      onOuvrirSource({
                        file: testFile,
                        start_line: 1,
                        end_line: 1,
                        outil: "suggerer_tests",
                      })
                    }
                    className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 font-mono text-xs text-emerald-300 transition hover:border-emerald-400"
                  >
                    {testFile}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Fonctions / zones à tester */}
          {resultat.zones.length > 0 && (
            <div className="space-y-2.5">
              <h5 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Fonctions &amp; zones à tester ({resultat.zones.length})
              </h5>
              <div className="grid gap-2 sm:grid-cols-2">
                {resultat.zones.map((zone, idx) => (
                  <button
                    key={`${zone.file}-${zone.start_line}-${idx}`}
                    type="button"
                    onClick={() =>
                      onOuvrirSource({
                        file: zone.file,
                        start_line: zone.start_line,
                        end_line: zone.end_line,
                        outil: "suggerer_tests",
                      })
                    }
                    className="rounded-xl border border-slate-700/60 bg-slate-950/60 p-3 text-left transition hover:border-emerald-400/50"
                  >
                    <p className="font-mono text-xs font-semibold text-emerald-300">
                      {zone.file}:{zone.start_line}
                      {zone.end_line !== zone.start_line ? `-${zone.end_line}` : ""}
                    </p>
                    <p className="mt-1 text-xs text-slate-300">{zone.raison}</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Scénarios proposés */}
          <div className="space-y-2.5">
            <h5 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Scénarios de test proposés ({resultat.scenarios.length})
            </h5>
            {resultat.scenarios.length === 0 ? (
              <p className="text-xs text-slate-500">
                Aucun scénario détaillé retourné pour ce dépôt.
              </p>
            ) : (
              resultat.scenarios.map((sc) => {
                const st = STYLES_STATUT_TEST[sc.statut];
                const cas = LABELS_CAS[sc.typeCas] ?? LABELS_CAS.general;
                return (
                  <div
                    key={sc.id}
                    className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-slate-700/60 bg-slate-950/60 p-3.5"
                  >
                    <p className="min-w-0 flex-1 text-xs leading-relaxed text-slate-200">
                      {sc.description}
                    </p>
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${cas.classe}`}>
                        {cas.label}
                      </span>
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${st.classe}`}>
                        {st.label}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
