"use client";

import { useState } from "react";
import {
  DockerStatusInfo,
  PlanTestsProjetResponse,
  ProjectInspectionInfo,
  ResultatTestsParse,
  Source,
  StatutTestItem,
<<<<<<< HEAD
  TestGenerationProposal,
  TestRunRecord,
=======
  TestRunResult,
>>>>>>> 3ef4e5b972c1fbc5377cca1ff0c3a39442fee7be
} from "../../_lib/projectAnalysis";

interface SuggestedTestsTabProps {
  repoId: string;
  projectName: string;
  fichiers: string[];
  // Exécution réelle
  inspection: ProjectInspectionInfo | null;
  dockerStatus: DockerStatusInfo | null;
  localRunnerEnabled: boolean;
  chargementInspect: boolean;
  erreurInspect: string | null;
  testRuns: TestRunRecord[];
  activeRun: TestRunRecord | null;
  runningTests: boolean;
  runProgressStep: string | null;
  erreurRun: string | null;
  onRefreshInspect: () => void;
  onRunRealTests: (preferredRunner?: string) => void;
  onSelectRun: (runId: string) => void;
  // Génération encadrée pour projets sans tests
  proposal: TestGenerationProposal | null;
  chargementProposal: boolean;
  enregistrementTests: boolean;
  savedGeneratedFiles: string[];
  erreurGeneration: string | null;
  onProposeTests: () => void;
  onApproveAndSaveTests: () => void;
  onCancelProposal: () => void;
  // Suggestions existantes (conservées)
  resultat: ResultatTestsParse | null;
  execution: TestRunResult | null;
  chargement: boolean;
  executionEnCours: boolean;
  erreur: string | null;
<<<<<<< HEAD
  resultatProjet: PlanTestsProjetResponse | null;
  chargementProjet: boolean;
  erreurProjet: string | null;
  onLancerTests: (fichierCible: string) => void;
  onLancerTestsProjet: () => void;
=======
  erreurExecution: string | null;
  onLancerTestsProjet: () => void;
  onLancerTestsFichier: (fichierCible: string) => void;
  onExecuterTests: () => void;
>>>>>>> 3ef4e5b972c1fbc5377cca1ff0c3a39442fee7be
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

const STATUS_META: Record<
  TestRunRecord["status"],
  { label: string; badge: string; banner: string }
> = {
  pending: {
    label: "En attente",
    badge: "border-cyan-500/40 bg-cyan-500/15 text-cyan-200",
    banner: "border-cyan-500/35 bg-cyan-950/30 text-cyan-200",
  },
  running: {
    label: "Exécution en cours",
    badge: "border-cyan-500/40 bg-cyan-500/15 text-cyan-200",
    banner: "border-cyan-500/35 bg-cyan-950/30 text-cyan-200",
  },
  passed: {
    label: "Tests réussis",
    badge: "border-emerald-500/45 bg-emerald-500/15 text-emerald-300",
    banner: "border-emerald-500/40 bg-emerald-950/30 text-emerald-200",
  },
  failed: {
    label: "Tests échoués",
    badge: "border-red-500/45 bg-red-500/15 text-red-300",
    banner: "border-red-500/40 bg-red-950/35 text-red-200",
  },
  timeout: {
    label: "Délai dépassé",
    badge: "border-orange-500/45 bg-orange-500/15 text-orange-300",
    banner: "border-orange-500/40 bg-orange-500/10 text-orange-200",
  },
  docker_unavailable: {
    label: "Docker indisponible",
    badge: "border-orange-500/45 bg-orange-500/15 text-orange-300",
    banner: "border-orange-500/40 bg-orange-500/10 text-orange-200",
  },
  docker_error: {
    label: "Erreur Docker",
    badge: "border-red-500/45 bg-red-500/15 text-red-300",
    banner: "border-red-500/40 bg-red-950/35 text-red-200",
  },
  missing_dependency: {
    label: "Dépendance manquante",
    badge: "border-amber-500/45 bg-amber-500/15 text-amber-300",
    banner: "border-amber-500/40 bg-amber-500/10 text-amber-200",
  },
  config_error: {
    label: "Erreur de configuration",
    badge: "border-red-500/45 bg-red-500/15 text-red-300",
    banner: "border-red-500/40 bg-red-950/35 text-red-200",
  },
  no_tests: {
    label: "Aucun test détecté",
    badge: "border-slate-600 bg-slate-800/80 text-slate-300",
    banner: "border-slate-700 bg-slate-900/70 text-slate-300",
  },
  execution_error: {
    label: "Erreur d'exécution",
    badge: "border-red-500/45 bg-red-500/15 text-red-300",
    banner: "border-red-500/40 bg-red-950/35 text-red-200",
  },
  interrupted: {
    label: "Interrompu",
    badge: "border-orange-500/45 bg-orange-500/15 text-orange-300",
    banner: "border-orange-500/40 bg-orange-500/10 text-orange-200",
  },
};

function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(2).replace(".", ",")} s`;
}

export function SuggestedTestsTab({
  repoId,
  projectName,
  fichiers,
  inspection,
  dockerStatus,
  localRunnerEnabled,
  chargementInspect,
  erreurInspect,
  testRuns,
  activeRun,
  runningTests,
  runProgressStep,
  erreurRun,
  onRefreshInspect,
  onRunRealTests,
  onSelectRun,
  proposal,
  chargementProposal,
  enregistrementTests,
  savedGeneratedFiles,
  erreurGeneration,
  onProposeTests,
  onApproveAndSaveTests,
  onCancelProposal,
  resultat,
  execution,
  chargement,
  executionEnCours,
  erreur,
<<<<<<< HEAD
  resultatProjet,
  chargementProjet,
  erreurProjet,
  onLancerTests,
  onLancerTestsProjet,
=======
  erreurExecution,
  onLancerTestsProjet,
  onLancerTestsFichier,
  onExecuterTests,
>>>>>>> 3ef4e5b972c1fbc5377cca1ff0c3a39442fee7be
  onOuvrirSource,
}: SuggestedTestsTabProps) {
  const [fichierCible, setFichierCible] = useState(fichiers[0] ?? "");
  const [selectedRunner, setSelectedRunner] = useState("");
  const cibleActive = fichierCible || fichiers[0] || "";

<<<<<<< HEAD
  const availablePlans = inspection?.execution_plan
    ? [inspection.execution_plan, ...(inspection.alternative_plans ?? [])]
    : [];

  const activeRunMeta = activeRun ? STATUS_META[activeRun.status] : null;
  const displayedDiscovered = activeRun?.discovered ?? null;
  const displayedPassed = activeRun?.passed ?? 0;
  const displayedFailed = activeRun ? activeRun.failed + activeRun.errors : 0;
  const displayedSkipped = activeRun?.skipped ?? 0;

  const nbSuggeresTotal =
    (resultat?.scenarios.length ?? 0) +
    (resultatProjet?.suggestions_globales.length ?? 0);

  const resultatProjetVide =
    resultatProjet !== null &&
    resultatProjet.tests_existants.length === 0 &&
    resultatProjet.zones_a_tester.length === 0 &&
    resultatProjet.suggestions_globales.length === 0;

  const ai = activeRun?.ai_interpretation ?? null;

  return (
    <div className="space-y-6">
      {/* =================================================================
          1. MOTEUR D'EXÉCUTION RÉELLE DES TESTS (Docker isolé + Groq)
         ================================================================= */}
      <section className="space-y-4 rounded-2xl border border-cyan-500/35 bg-slate-950/65 p-4 sm:p-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div className="space-y-1">
            <h3 className="text-base font-bold text-slate-100">
              Exécution réelle des tests
            </h3>
            <p className="text-xs text-slate-400">
              Projet :{" "}
              <strong className="font-mono text-cyan-300">{projectName}</strong> (
              <span className="font-mono">{repoId}</span>)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Statut d'isolation Docker */}
            {dockerStatus?.available ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 text-[11px] font-medium text-emerald-300">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                Docker isolé actif{dockerStatus.version ? ` (v${dockerStatus.version})` : ""}
              </span>
            ) : localRunnerEnabled ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/45 bg-amber-500/15 px-3 py-1 text-[11px] font-medium text-amber-300">
                <span className="h-2 w-2 rounded-full bg-amber-400" />
                Mode local restreint (Docker arrêté)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-500/45 bg-orange-500/15 px-3 py-1 text-[11px] font-medium text-orange-300">
                <span className="h-2 w-2 rounded-full bg-orange-400" />
                Docker requis (non démarré)
              </span>
            )}

            <button
              type="button"
              onClick={onRefreshInspect}
              disabled={chargementInspect}
              className="rounded-xl border border-slate-700/70 bg-slate-900 px-3 py-1.5 text-xs text-slate-300 transition hover:border-cyan-400/60 hover:text-cyan-200 disabled:opacity-50"
            >
              {chargementInspect ? "Inspection…" : "Réinspecter"}
            </button>
          </div>
        </div>

        {/* Erreur inspection */}
        {erreurInspect && (
          <div
            role="alert"
            className="rounded-xl border border-red-500/40 bg-red-950/50 px-3.5 py-2.5 text-xs text-red-200"
          >
            <strong>Inspection impossible :</strong> {erreurInspect}
          </div>
        )}

        {/* Résumé de l'inspection réelle */}
        {inspection && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
              <p className="text-[11px] text-slate-400">Langages détectés</p>
              <p className="mt-1 text-xs font-semibold text-slate-100">
                {inspection.languages.length > 0
                  ? inspection.languages.join(", ")
                  : "Non détecté"}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
              <p className="text-[11px] text-slate-400">Frameworks / runners</p>
              <p className="mt-1 text-xs font-semibold text-cyan-300">
                {inspection.frameworks.length > 0
                  ? inspection.frameworks.join(", ")
                  : "Aucun framework identifié"}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
              <p className="text-[11px] text-slate-400">Fichiers de tests réels</p>
              <p className="mt-1 text-xs font-semibold text-slate-100">
                {inspection.test_files.length}
                {inspection.generated_test_files.length > 0
                  ? ` (+${inspection.generated_test_files.length} générés)`
                  : ""}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
              <p className="text-[11px] text-slate-400">Commande sélectionnée</p>
              <p
                className="mt-1 truncate font-mono text-[11px] text-emerald-300"
                title={inspection.execution_plan?.command.join(" ") ?? "Aucune"}
              >
                {inspection.execution_plan
                  ? inspection.execution_plan.command.join(" ")
                  : "Aucune suite détectée"}
              </p>
            </div>
          </div>
        )}

        {/* Alertes de sécurité statiques éventuelles */}
        {inspection && inspection.security_findings.length > 0 && (
          <div className="rounded-xl border border-orange-500/40 bg-orange-500/10 p-3 text-xs text-orange-200">
            <p className="font-semibold text-orange-300">
              Avertissement sécurité : {inspection.security_findings.length} motif(s) à
              risque repéré(s) statiquement avant exécution.
            </p>
            <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[11px]">
              {inspection.security_findings.slice(0, 4).map((f, idx) => (
                <li key={`${f.file}-${f.line}-${idx}`}>
                  <code className="font-mono">
                    {f.file}:{f.line}
                  </code>{" "}
                  — {f.message}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Action principale : Lancer / Relancer les tests */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          {availablePlans.length > 1 && (
            <select
              value={selectedRunner || availablePlans[0]?.runner || ""}
              onChange={(e) => setSelectedRunner(e.target.value)}
              aria-label="Choisir le moteur de tests"
              className="rounded-xl border border-slate-700/70 bg-slate-900 px-3 py-2.5 font-mono text-xs text-slate-100 outline-none focus:border-cyan-400/70"
            >
              {availablePlans.map((p) => (
                <option key={p.runner} value={p.runner}>
                  {p.runner} ({p.language})
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            disabled={runningTests || !repoId || (!inspection?.has_tests && !chargementInspect)}
            onClick={() => onRunRealTests(selectedRunner || availablePlans[0]?.runner)}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-500 to-cyan-500 px-6 py-2.5 text-sm font-semibold text-white shadow-lg shadow-blue-500/20 transition hover:from-blue-400 hover:to-cyan-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {runningTests && (
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
            )}
            <span>
              {runningTests
                ? "Exécution en cours…"
                : activeRun
                  ? "Relancer les tests"
                  : "Lancer les tests"}
            </span>
          </button>

          {testRuns.length > 1 && (
            <select
              value={activeRun?.id ?? ""}
              onChange={(e) => onSelectRun(e.target.value)}
              aria-label="Historique des exécutions de tests"
              className="min-w-0 rounded-xl border border-slate-700/70 bg-slate-900 px-3 py-2.5 text-xs text-slate-200 outline-none focus:border-cyan-400/70 sm:ml-auto"
            >
              {testRuns.map((run) => (
                <option key={run.id} value={run.id}>
                  {new Date(run.created_at).toLocaleString("fr-FR")} —{" "}
                  {STATUS_META[run.status]?.label ?? run.status}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* État réel pendant l'exécution */}
        {runningTests && (
          <div className="flex items-center gap-3 rounded-xl border border-cyan-500/35 bg-cyan-950/30 px-4 py-3 text-xs text-cyan-200">
            <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-cyan-400 border-t-transparent" />
            <span>{runProgressStep || "Exécution des tests en environnement isolé…"}</span>
          </div>
        )}

        {erreurRun && (
          <div
            role="alert"
            className="rounded-xl border border-red-500/40 bg-red-950/50 px-4 py-3 text-xs text-red-200"
          >
            <strong>Erreur :</strong> {erreurRun}
          </div>
        )}

        {/* Workflow encadré pour les projets SANS aucun test */}
        {inspection && !inspection.has_tests && (
          <div className="space-y-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4 text-xs">
            <div className="space-y-1">
              <p className="font-semibold text-amber-300">
                Aucun test automatisé détecté dans ce projet
              </p>
              <p className="text-slate-200">
                Générer des tests n&apos;est pas la même chose que les exécuter. Tu peux
                demander à GENIUS AI de <strong>proposer</strong> des tests unitaires : ils
                ne seront enregistrés qu&apos;après ton autorisation explicite (dans un
                dossier isolé, sans modifier ton projet original).
              </p>
            </div>

            {savedGeneratedFiles.length > 0 && (
              <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-emerald-300">
                Tests validés et enregistrés :{" "}
                <span className="font-mono">{savedGeneratedFiles.join(", ")}</span>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={chargementProposal}
                onClick={onProposeTests}
                className="rounded-xl border border-amber-400/50 bg-slate-900 px-4 py-2 text-xs font-semibold text-amber-200 transition hover:bg-slate-800 disabled:opacity-50"
              >
                {chargementProposal
                  ? "Génération de la proposition…"
                  : "Proposer des tests unitaires (aperçu)"}
              </button>
            </div>

            {erreurGeneration && (
              <div
                role="alert"
                className="rounded-xl border border-red-500/40 bg-red-950/50 px-3 py-2 text-red-200"
              >
                {erreurGeneration}
              </div>
            )}

            {proposal && proposal.files.length > 0 && (
              <div className="space-y-3 rounded-xl border border-slate-700 bg-slate-950/80 p-3.5">
                <p className="font-semibold text-slate-100">{proposal.summary}</p>
                {proposal.files.map((file) => (
                  <div
                    key={file.filename}
                    className="overflow-hidden rounded-lg border border-slate-700/70"
                  >
                    <div className="bg-slate-900 px-3 py-1.5 font-mono text-[11px] text-cyan-300">
                      {file.filename} ({file.language})
                    </div>
                    <pre className="max-h-56 overflow-auto bg-slate-950 p-3 font-mono text-[11px] text-slate-200">
                      <code>{file.content}</code>
                    </pre>
                  </div>
                ))}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={enregistrementTests}
                    onClick={onApproveAndSaveTests}
                    className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
                  >
                    {enregistrementTests
                      ? "Enregistrement…"
                      : "Autoriser et créer ces tests"}
                  </button>
                  <button
                    type="button"
                    onClick={onCancelProposal}
                    className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs text-slate-300 hover:bg-slate-800"
                  >
                    Annuler
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Résultats réels de la dernière exécution sélectionnée */}
        {activeRun && activeRunMeta && (
          <div className="space-y-4 border-t border-slate-800 pt-4">
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-xs ${activeRunMeta.banner}`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-full border px-2.5 py-0.5 font-semibold ${activeRunMeta.badge}`}>
                  {activeRunMeta.label}
                </span>
                {activeRun.sandbox_mode === "docker" && (
                  <span className="rounded-full border border-emerald-500/30 bg-slate-950/60 px-2 py-0.5 text-[10px] text-emerald-300">
                    Exécuté dans Docker (réseau désactivé)
                  </span>
                )}
                {activeRun.sandbox_mode === "local_restricted" && (
                  <span className="rounded-full border border-amber-500/40 bg-slate-950/60 px-2 py-0.5 text-[10px] text-amber-300">
                    Mode local restreint
                  </span>
                )}
                {activeRun.error_message && <span>{activeRun.error_message}</span>}
              </div>
              <span className="font-mono text-[11px] opacity-80">
                Code retour : {activeRun.exit_code ?? "—"}
              </span>
            </div>

            {/* Cartes de compteurs réels */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <div className="rounded-xl border border-slate-700/70 bg-slate-900/70 p-3">
                <p className="text-[11px] text-slate-400">Découverts</p>
                <p className="mt-1 text-xl font-bold text-slate-100">
                  {displayedDiscovered ?? "—"}
                </p>
              </div>
              <div className="rounded-xl border border-emerald-500/35 bg-slate-900/70 p-3">
                <p className="text-[11px] text-slate-400">Réussis</p>
                <p className="mt-1 text-xl font-bold text-emerald-300">
                  {displayedPassed}
                </p>
              </div>
              <div className="rounded-xl border border-red-500/35 bg-slate-900/70 p-3">
                <p className="text-[11px] text-slate-400">Échoués / erreurs</p>
                <p className="mt-1 text-xl font-bold text-red-300">
                  {displayedFailed}
                </p>
              </div>
              <div className="rounded-xl border border-amber-500/35 bg-slate-900/70 p-3">
                <p className="text-[11px] text-slate-400">Ignorés / non exécutés</p>
                <p className="mt-1 text-xl font-bold text-amber-300">
                  {displayedSkipped}
                </p>
              </div>
              <div className="col-span-2 rounded-xl border border-cyan-500/35 bg-slate-900/70 p-3 sm:col-span-1">
                <p className="text-[11px] text-slate-400">Temps réel</p>
                <p className="mt-1 font-mono text-lg font-bold text-cyan-300">
                  {formatDuration(activeRun.duration_ms)}
                </p>
              </div>
            </div>

            {/* Interprétation IA (Groq) strictement fondée sur les résultats réels */}
            {ai && (
              <div className="space-y-3 rounded-2xl border border-slate-700/70 border-l-4 border-l-cyan-400 bg-slate-900/70 p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-slate-100">
                    Explications &amp; recommandations de l&apos;IA (Groq)
                  </h4>
                  <span className="rounded-full border border-cyan-500/35 bg-cyan-500/10 px-2.5 py-0.5 text-[10px] text-cyan-300">
                    Interprétation des résultats réels
                  </span>
                </div>
                <p className="leading-relaxed text-slate-200">{ai.summary}</p>
                {ai.passed_explanation && (
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-emerald-200">
                    <strong className="text-emerald-300">Tests réussis :</strong>{" "}
                    {ai.passed_explanation}
                  </div>
                )}
                {ai.failures_analysis && (
                  <div className="rounded-xl border border-red-500/30 bg-red-950/35 p-3 text-red-200">
                    <strong className="text-red-300">Analyse des échecs :</strong>{" "}
                    {ai.failures_analysis}
                  </div>
                )}
                {ai.technical_errors && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-amber-200">
                    <strong className="text-amber-300">Erreurs techniques :</strong>{" "}
                    {ai.technical_errors}
                  </div>
                )}
                {ai.recommendations && ai.recommendations.length > 0 && (
                  <div>
                    <p className="mb-1.5 font-semibold text-slate-200">
                      Recommandations :
                    </p>
                    <ul className="list-disc space-y-1 pl-5 text-slate-300">
                      {ai.recommendations.map((rec, idx) => (
                        <li key={`rec-${idx}`}>{rec}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {/* Logs techniques repliables */}
            <details className="rounded-2xl border border-slate-800 bg-slate-950/65 px-4 py-3 text-xs">
              <summary className="cursor-pointer select-none font-medium text-slate-300 transition hover:text-cyan-300">
                Logs techniques (stdout / stderr)
              </summary>
              <div className="mt-3 space-y-3 border-t border-slate-800 pt-3">
                <p className="font-mono text-[11px] text-slate-400">
                  Commande :{" "}
                  <span className="text-cyan-300">
                    {activeRun.command.join(" ") || "—"}
                  </span>
                  {activeRun.docker_image && (
                    <span> · Image : {activeRun.docker_image}</span>
                  )}
                </p>
                {activeRun.stdout && (
                  <div>
                    <p className="mb-1 font-mono text-[10px] uppercase text-emerald-300">
                      stdout
                    </p>
                    <pre className="max-h-64 overflow-auto rounded-lg border border-slate-800 bg-slate-900 p-3 font-mono text-[11px] leading-5 text-slate-200">
                      <code>{activeRun.stdout}</code>
                    </pre>
                  </div>
                )}
                {activeRun.stderr && (
                  <div>
                    <p className="mb-1 font-mono text-[10px] uppercase text-red-300">
                      stderr
                    </p>
                    <pre className="max-h-64 overflow-auto rounded-lg border border-red-500/25 bg-slate-900 p-3 font-mono text-[11px] leading-5 text-red-200">
                      <code>{activeRun.stderr}</code>
                    </pre>
                  </div>
                )}
                {!activeRun.stdout && !activeRun.stderr && (
                  <p className="text-slate-500">
                    Aucune sortie console capturée pour cette exécution.
                  </p>
                )}
              </div>
            </details>
          </div>
        )}
      </section>

      {/* =================================================================
          2. SUGGESTIONS DE TESTS (conservées telles quelles)
         ================================================================= */}
      <div className="rounded-2xl border border-emerald-500/35 bg-slate-950/60 p-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h4 className="text-sm font-bold text-slate-100">
              Plan de tests global suggéré
            </h4>
            <p className="mt-0.5 text-xs text-slate-400">
              Liste statique des zones et scénarios à tester pour{" "}
              <code className="font-mono text-cyan-300">{repoId}</code> ({nbSuggeresTotal}{" "}
              suggestion{nbSuggeresTotal > 1 ? "s" : ""}).
            </p>
          </div>
          <button
            type="button"
            disabled={chargementProjet || !repoId}
            onClick={onLancerTestsProjet}
            className="shrink-0 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 px-5 py-2.5 text-xs font-semibold text-white transition hover:from-emerald-400 hover:to-cyan-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {chargementProjet
              ? "Analyse du projet…"
              : "Suggérer des tests pour tout le projet"}
          </button>
        </div>
      </div>

      {erreurProjet && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/40 bg-red-950/50 px-4 py-3 text-xs text-red-200"
        >
          <strong>Erreur :</strong> {erreurProjet}
        </div>
      )}

      {chargementProjet && (
        <div className="flex items-center gap-2.5 rounded-xl border border-emerald-500/30 bg-slate-950/60 px-4 py-3 text-sm text-cyan-300">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-emerald-400 border-t-transparent" />
          <span>Génération du plan de tests pour tout le projet…</span>
        </div>
      )}

      {!chargementProjet && resultatProjet && (
        <div className="space-y-4 rounded-2xl border border-emerald-500/30 bg-slate-950/50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <h5 className="text-sm font-bold text-emerald-300">
              Résultats du plan de tests global suggéré
            </h5>
            <span className="rounded-full border border-cyan-500/40 bg-cyan-500/15 px-3 py-1 font-mono text-xs text-cyan-200">
              {resultatProjet.nb_fichiers_analyses} fichier
              {resultatProjet.nb_fichiers_analyses > 1 ? "s" : ""} analysé
              {resultatProjet.nb_fichiers_analyses > 1 ? "s" : ""}
            </span>
          </div>

          {resultatProjetVide ? (
            <div className="rounded-xl border border-dashed border-slate-700/70 bg-slate-950/40 p-6 text-center text-xs text-slate-400">
              Aucune suggestion trouvée
            </div>
          ) : (
            <div className="space-y-5">
              <div className="rounded-2xl border border-slate-700/60 bg-slate-950/55 p-4">
                <h6 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Tests existants ({resultatProjet.tests_existants.length})
                </h6>
                {resultatProjet.tests_existants.length === 0 ? (
                  <p className="text-xs text-slate-500">Aucun test existant</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {resultatProjet.tests_existants.map((testFile) => (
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

              <div className="space-y-2.5">
                <h6 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Zones à tester ({resultatProjet.zones_a_tester.length})
                </h6>
                {resultatProjet.zones_a_tester.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Aucune zone spécifique détectée.
                  </p>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {resultatProjet.zones_a_tester.map((zone, idx) => (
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
                )}
              </div>

              <div className="space-y-2.5">
                <h6 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Suggestions globales ({resultatProjet.suggestions_globales.length})
                </h6>
                {resultatProjet.suggestions_globales.length === 0 ? (
                  <p className="text-xs text-slate-500">Aucune suggestion trouvée</p>
                ) : (
                  <ul className="list-disc space-y-2 pl-5 text-xs leading-relaxed text-slate-200 marker:text-cyan-400">
                    {resultatProjet.suggestions_globales.map((suggestion, idx) => (
                      <li key={`sg-${idx}`} className="pr-2">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <span className="min-w-0 flex-1">{suggestion}</span>
                          <span className="shrink-0 rounded-full border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 text-[10px] font-medium text-cyan-300">
                            Suggéré
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Plan de tests ciblé par fichier */}
      <div className="rounded-2xl border border-slate-700/60 bg-slate-950/60 p-4">
        <h4 className="mb-1 text-sm font-bold text-slate-100">
          Générer un plan de tests ciblé
        </h4>
        <p className="mb-3 text-xs text-slate-400">
          Sélectionne un fichier précis pour identifier ses méthodes et scénarios à
          couvrir.
        </p>

        <div className="flex flex-col gap-2.5 sm:flex-row">
          <select
            value={cibleActive}
            onChange={(e) => setFichierCible(e.target.value)}
            aria-label="Fichier cible pour les suggestions de tests"
            className="min-w-0 flex-1 rounded-xl border border-slate-700/70 bg-slate-900 px-3 py-2.5 font-mono text-xs text-slate-100 outline-none focus:border-emerald-400/70"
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
            onClick={() => onLancerTests(cibleActive)}
            className="shrink-0 rounded-xl border border-slate-600/80 bg-slate-800 px-5 py-2.5 text-xs font-semibold text-slate-100 transition hover:border-cyan-400/60 hover:bg-slate-700 disabled:opacity-50"
          >
            {chargement ? "Génération…" : "Suggérer pour ce fichier"}
=======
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
>>>>>>> 3ef4e5b972c1fbc5377cca1ff0c3a39442fee7be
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

<<<<<<< HEAD
      {resultat && (
        <div className="space-y-4">
          {resultat.scenarios.map((sc) => {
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
          })}
=======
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
>>>>>>> 3ef4e5b972c1fbc5377cca1ff0c3a39442fee7be
        </div>
      )}
    </div>
  );
}
