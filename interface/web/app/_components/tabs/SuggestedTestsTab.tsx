"use client";

import { useState } from "react";
import {
  DockerStatusInfo,
  PlanTestsProjetResponse,
  ProjectInspectionInfo,
  ResultatTestsParse,
  Source,
  StatutTestItem,
  TestExecutionMode,
  TestGenerationProposal,
  TestRunRecord,
  ZoneATester,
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
  runInProgressCount?: number;
  runElapsedMs?: number;
  erreurRun: string | null;
  onRefreshInspect: () => void;
  onRunRealTests: (
    preferredRunner?: string,
    mode?: TestExecutionMode,
    allowCache?: boolean
  ) => void;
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
  chargement: boolean;
  erreur: string | null;
  resultatProjet: PlanTestsProjetResponse | null;
  chargementProjet: boolean;
  erreurProjet: string | null;
  onLancerTests: (fichierCible: string) => void;
  onLancerTestsProjet: () => void;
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

const EXECUTION_MODES: Array<{
  id: TestExecutionMode;
  label: string;
  sousTitre: string;
  description: string;
  badge: string;
  cardActif: string;
}> = [
  {
    id: "fast",
    label: "Rapide",
    sousTitre: "Démonstration",
    description: "Tests prioritaires uniquement, sans qualité ni IA (limites affichées).",
    badge: "border-amber-500/45 bg-amber-500/15 text-amber-300",
    cardActif: "border-amber-400/70 bg-amber-500/10",
  },
  {
    id: "standard",
    label: "Standard",
    sousTitre: "Quotidien",
    description: "Tests habituels + cohérence et contrôle qualité en parallèle.",
    badge: "border-cyan-500/45 bg-cyan-500/15 text-cyan-200",
    cardActif: "border-cyan-400/70 bg-cyan-500/10",
  },
  {
    id: "complete",
    label: "Complet",
    sousTitre: "Approfondi",
    description: "Tous les tests, scan sécurité, qualité et analyse IA Groq.",
    badge: "border-emerald-500/45 bg-emerald-500/15 text-emerald-300",
    cardActif: "border-emerald-400/70 bg-emerald-500/10",
  },
];

function getModeMeta(mode?: string | null) {
  return (
    EXECUTION_MODES.find((m) => m.id === mode) ?? EXECUTION_MODES[1]
  );
}

function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(2).replace(".", ",")} s`;
}

function escapeRegExp(valeur: string): string {
  return valeur.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normaliserChemin(chemin: string): string {
  return chemin.replace(/\\/g, "/");
}

function compacterChemin(chemin: string): { compact: string; estCompresse: boolean } {
  const norm = normaliserChemin(chemin);
  const parts = norm.split("/").filter(Boolean);
  if (norm.length <= 44 && parts.length <= 3) {
    return { compact: norm, estCompresse: false };
  }
  if (parts.length >= 2) {
    const suffixe = `${parts[parts.length - 2]}/${parts[parts.length - 1]}`;
    return { compact: `…/${suffixe}`, estCompresse: true };
  }
  return { compact: norm, estCompresse: norm.length > 44 };
}

function extraireInfoZone(
  zone: ZoneATester,
  suggestionsGlobales: string[]
): {
  titreMethode: string;
  estMethode: boolean;
  cheminNorm: string;
  cheminCompact: string;
  cheminEstCompresse: boolean;
  scenarios: string[];
  detailRaison: string | null;
} {
  const cheminNorm = normaliserChemin(zone.file);
  const { compact: cheminCompact, estCompresse: cheminEstCompresse } =
    compacterChemin(cheminNorm);
  const nomFichier = cheminNorm.split("/").pop() || cheminNorm;

  const raisonTrim = zone.raison.trim();
  const matchMethode = raisonTrim.match(
    /(?:m[eé]thode|fonction)\s+['"]([^'"]+)['"]/i
  );
  const nomBrut = matchMethode ? matchMethode[1].trim() : "";
  const nomSansParens = nomBrut.replace(/\(\)$/, "");
  const estMethode = Boolean(nomSansParens);
  const titreMethode = estMethode ? `${nomSansParens}()` : nomFichier;

  // Extrait les vrais scénarios issus de suggestions_globales correspondant à ce fichier / cette méthode
  const prefixeFichier = `${cheminNorm} :`;
  const regexMethode = estMethode
    ? new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(nomSansParens)}(?![A-Za-z0-9])`, "i")
    : null;

  const scenarios: string[] = [];
  for (const raw of suggestionsGlobales) {
    const sugNorm = raw.trim();
    const matchPrefixe =
      sugNorm.startsWith(prefixeFichier) ||
      normaliserChemin(sugNorm).startsWith(prefixeFichier);
    if (!matchPrefixe) continue;

    const indexSep = sugNorm.indexOf(" : ");
    if (indexSep === -1) continue;
    const texteScenario = sugNorm.slice(indexSep + 3).trim();
    if (!texteScenario) continue;
    if (regexMethode && !regexMethode.test(texteScenario)) continue;
    if (!scenarios.includes(texteScenario)) {
      scenarios.push(texteScenario);
    }
  }

  // Conserve toute raison non redondante sans répéter le long chemin déjà affiché
  const estRaisonGeneriqueMethode =
    /^m[eé]thode\s+['"][^'"]+['"]\s+d[eé]tect[eé]e\s+dans\s+['"][^'"]+['"]$/i.test(
      raisonTrim
    ) ||
    /^m[eé]thode\s+['"][^'"]+['"]\s+d[eé]tect[eé]e\s+dans\s+le\s+fichier\s+cible$/i.test(
      raisonTrim
    );

  const detailRaison =
    !estRaisonGeneriqueMethode && raisonTrim ? raisonTrim : null;

  return {
    titreMethode,
    estMethode,
    cheminNorm,
    cheminCompact,
    cheminEstCompresse,
    scenarios,
    detailRaison,
  };
}

function ZoneATesterCard({
  zone,
  suggestionsGlobales,
  onOuvrirSource,
}: {
  zone: ZoneATester;
  suggestionsGlobales: string[];
  onOuvrirSource: (source: Source) => void;
}) {
  const [afficherCheminComplet, setAfficherCheminComplet] = useState(false);
  const info = extraireInfoZone(zone, suggestionsGlobales);
  const libelleLigne =
    zone.end_line !== zone.start_line
      ? `Lignes ${zone.start_line}–${zone.end_line}`
      : `Ligne ${zone.start_line}`;

  const ouvrirZone = () =>
    onOuvrirSource({
      file: zone.file,
      start_line: zone.start_line,
      end_line: zone.end_line,
      outil: "suggerer_tests",
    });

  return (
    <article className="flex h-full min-w-0 flex-col gap-3 overflow-hidden rounded-xl border border-slate-700/60 bg-slate-950/60 p-4 transition hover:border-emerald-400/50">
      {/* En-tête : nom de la méthode (titre principal) + badge de ligne */}
      <div className="flex min-w-0 items-start justify-between gap-2.5">
        <button
          type="button"
          onClick={ouvrirZone}
          className="min-w-0 flex-1 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/60 rounded"
        >
          <p className="break-words font-mono text-sm font-semibold leading-snug text-emerald-300 hover:underline">
            {info.titreMethode}
          </p>
        </button>
        <span className="shrink-0 rounded-md border border-cyan-500/35 bg-cyan-500/10 px-2 py-0.5 font-mono text-[11px] font-medium text-cyan-200">
          {libelleLigne}
        </span>
      </div>

      {/* Chemin du fichier compact avec ellipsis + affichage complet à la demande */}
      <div className="flex min-w-0 flex-wrap items-start gap-x-2 gap-y-1 text-[11px] text-slate-400">
        <span
          title={info.cheminNorm}
          className={
            afficherCheminComplet
              ? "min-w-0 max-w-full break-all font-mono text-slate-300"
              : "min-w-0 max-w-full truncate font-mono text-slate-400"
          }
        >
          {afficherCheminComplet ? info.cheminNorm : info.cheminCompact}
        </span>
        {(info.cheminEstCompresse || info.cheminNorm.length > 36) && (
          <button
            type="button"
            onClick={() => setAfficherCheminComplet((prev) => !prev)}
            className="shrink-0 text-[11px] font-medium text-cyan-300 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/60 rounded"
          >
            {afficherCheminComplet ? "Réduire" : "Chemin complet"}
          </button>
        )}
      </div>

      {/* Zone clairement identifiable pour le scénario de test proposé */}
      <div className="min-w-0 rounded-lg border border-slate-800 bg-slate-900/65 px-3 py-2.5">
        <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          {info.scenarios.length > 0
            ? info.scenarios.length > 1
              ? "Scénarios de test proposés"
              : "Scénario de test proposé"
            : "Contexte détecté"}
        </p>

        {info.scenarios.length > 0 ? (
          <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-slate-200 marker:text-cyan-400">
            {info.scenarios.map((scenario, sIdx) => (
              <li key={sIdx} className="break-words">
                {scenario}
              </li>
            ))}
          </ul>
        ) : (
          <p className="break-words text-xs leading-relaxed text-slate-300">
            {info.detailRaison ??
              "Méthode détectée dans ce fichier (à couvrir par un test adapté)."}
          </p>
        )}

        {info.scenarios.length > 0 && info.detailRaison && (
          <p className="mt-2 break-words border-t border-slate-800 pt-2 text-[11px] leading-relaxed text-slate-400">
            {info.detailRaison}
          </p>
        )}
      </div>

      {/* Pied de carte : accès rapide à l'extrait source */}
      <div className="mt-auto flex items-center justify-end pt-0.5">
        <button
          type="button"
          onClick={ouvrirZone}
          className="text-xs font-medium text-cyan-300 transition hover:text-cyan-200 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/60 rounded"
        >
          Ouvrir le code →
        </button>
      </div>
    </article>
  );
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
  runInProgressCount = 0,
  runElapsedMs = 0,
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
  chargement,
  erreur,
  resultatProjet,
  chargementProjet,
  erreurProjet,
  onLancerTests,
  onLancerTestsProjet,
  onOuvrirSource,
}: SuggestedTestsTabProps) {
  const [fichierCible, setFichierCible] = useState(fichiers[0] ?? "");
  const [selectedRunner, setSelectedRunner] = useState("");
  const [executionMode, setExecutionMode] = useState<TestExecutionMode>("standard");
  const [allowCache, setAllowCache] = useState(false);
  const [resultatsProjetOuverts, setResultatsProjetOuverts] = useState(false);
  const cibleActive = fichierCible || fichiers[0] || "";

  const availablePlans = inspection?.execution_plan
    ? [inspection.execution_plan, ...(inspection.alternative_plans ?? [])]
    : [];

  const activeRunMeta = activeRun ? STATUS_META[activeRun.status] : null;
  const activeRunModeMeta = activeRun ? getModeMeta(activeRun.execution?.mode) : null;
  const activeExec = activeRun?.execution ?? null;
  const skippedByMode = activeExec?.skipped_by_mode ?? 0;
  const skippedFiles = activeExec?.skipped_test_files ?? [];
  const modeLimitations = activeExec?.mode_limitations ?? [];
  const slowTests = activeExec?.metrics?.slow_tests ?? [];
  const timings = activeExec?.timings_ms ?? null;
  const displayedDiscovered = activeRun?.discovered ?? null;
  const displayedPassed = activeRun?.passed ?? 0;
  const displayedFailed = activeRun ? activeRun.failed + activeRun.errors : 0;
  const displayedSkipped = activeRun?.skipped ?? 0;
  const displayedInProgress = runningTests
    ? runInProgressCount || (activeRun?.status === "running" ? 1 : 0)
    : 0;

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

        {/* Sélecteur de mode d'exécution (Rapide / Standard / Complet) */}
        <div className="space-y-2.5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {EXECUTION_MODES.map((m) => {
              const actif = executionMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  disabled={runningTests}
                  onClick={() => setExecutionMode(m.id)}
                  className={`rounded-xl border p-3 text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/60 disabled:opacity-60 ${
                    actif
                      ? m.cardActif
                      : "border-slate-800 bg-slate-900/50 hover:border-slate-600"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-100">{m.label}</span>
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${m.badge}`}>
                      {m.sousTitre}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-snug text-slate-400">
                    {m.description}
                  </p>
                </button>
              );
            })}
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] text-slate-400 select-none">
            <input
              type="checkbox"
              checked={allowCache}
              disabled={runningTests}
              onChange={(e) => setAllowCache(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 text-cyan-500 focus:ring-cyan-400/60"
            />
            <span>
              Réutiliser le cache si aucun fichier n&apos;a changé (désactivé par défaut, toujours signalé)
            </span>
          </label>
        </div>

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
            onClick={() =>
              onRunRealTests(
                selectedRunner || availablePlans[0]?.runner,
                executionMode,
                allowCache
              )
            }
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-500 to-cyan-500 px-6 py-2.5 text-sm font-semibold text-white shadow-lg shadow-blue-500/20 transition hover:from-blue-400 hover:to-cyan-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {runningTests && (
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
            )}
            <span>
              {runningTests
                ? "Exécution en cours…"
                : activeRun
                  ? `Relancer (${getModeMeta(executionMode).label})`
                  : `Lancer les tests (${getModeMeta(executionMode).label})`}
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
                  [{getModeMeta(run.execution?.mode).label}]{" "}
                  {new Date(run.created_at).toLocaleString("fr-FR")} —{" "}
                  {STATUS_META[run.status]?.label ?? run.status}
                  {run.execution?.from_cache ? " (cache)" : ""}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* État réel pendant l'exécution */}
        {runningTests && (
          <div className="space-y-1.5 rounded-xl border border-cyan-500/35 bg-cyan-950/30 px-4 py-3 text-xs text-cyan-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-cyan-400 border-t-transparent" />
                <span>{runProgressStep || "Exécution des tests en environnement isolé…"}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                {displayedInProgress > 0 && (
                  <span className="rounded-full border border-cyan-500/40 bg-slate-950/60 px-2 py-0.5 text-cyan-200">
                    {displayedInProgress} en cours
                  </span>
                )}
                {runElapsedMs > 0 && (
                  <span className="text-slate-300">{formatDuration(runElapsedMs)}</span>
                )}
              </div>
            </div>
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
                {activeRunModeMeta && (
                  <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${activeRunModeMeta.badge}`}>
                    Mode {activeRunModeMeta.label}
                  </span>
                )}
                {activeExec?.from_cache && (
                  <span className="rounded-full border border-slate-600 bg-slate-900/80 px-2.5 py-0.5 text-[10px] text-slate-200">
                    Résultat issu du cache
                    {activeExec.cached_at
                      ? ` (${new Date(activeExec.cached_at).toLocaleTimeString("fr-FR")})`
                      : ""}
                  </span>
                )}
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

            {/* Avertissement transparent sur les limites du mode rapide / tests non exécutés */}
            {(modeLimitations.length > 0 || skippedFiles.length > 0) && (
              <div className="space-y-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-200">
                <p className="font-semibold text-amber-300">
                  Limites du mode {activeRunModeMeta?.label ?? activeExec?.mode}
                  {skippedByMode > 0
                    ? ` — ${skippedByMode} fichier(s) non exécuté(s) (non comptés comme réussis)`
                    : ""}
                </p>
                {modeLimitations.length > 0 && (
                  <ul className="list-disc space-y-0.5 pl-5 text-[11px]">
                    {modeLimitations.map((lim, idx) => (
                      <li key={`lim-${idx}`}>{lim}</li>
                    ))}
                  </ul>
                )}
                {skippedFiles.length > 0 && (
                  <p className="break-all font-mono text-[11px] text-amber-100/90">
                    Non exécutés : {skippedFiles.join(", ")}
                  </p>
                )}
              </div>
            )}

            {/* Cartes de compteurs réels */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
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
              <div className="rounded-xl border border-blue-500/35 bg-slate-900/70 p-3">
                <p className="text-[11px] text-slate-400">En cours</p>
                <p className="mt-1 text-xl font-bold text-blue-300">
                  {displayedInProgress}
                </p>
              </div>
              <div className="rounded-xl border border-cyan-500/35 bg-slate-900/70 p-3">
                <p className="text-[11px] text-slate-400">Durée totale</p>
                <p className="mt-1 font-mono text-lg font-bold text-cyan-300">
                  {formatDuration(timings?.total_ms ?? activeRun.duration_ms)}
                </p>
              </div>
            </div>

            {/* Tests particulièrement lents identifiés dans la sortie réelle */}
            {slowTests.length > 0 && (
              <div className="rounded-xl border border-orange-500/35 bg-orange-500/10 p-3 text-xs text-orange-200">
                <p className="font-semibold text-orange-300">
                  Tests lents détectés ({slowTests.length})
                </p>
                <ul className="mt-1.5 space-y-1 font-mono text-[11px]">
                  {slowTests.map((st, idx) => (
                    <li key={`${st.name}-${idx}`} className="flex flex-wrap items-center justify-between gap-2">
                      <span className="min-w-0 break-all">{st.name}</span>
                      <span className="shrink-0 text-orange-300">{formatDuration(st.duration_ms)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Résumé qualité parallèle (modes Standard et Complet) */}
            {activeExec?.quality_summary && activeExec.quality_summary.score_qualite !== null && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2 text-xs text-slate-300">
                <span>
                  Vérification qualité exécutée en parallèle :{" "}
                  <strong className="text-slate-100">
                    {activeExec.quality_summary.nb_signaux ?? 0} signal(aux)
                  </strong>{" "}
                  sur {activeExec.quality_summary.nb_fichiers_analyses ?? 0} fichier(s).
                </span>
                <span className="font-mono font-semibold text-cyan-300">
                  Score : {activeExec.quality_summary.score_qualite}/100
                </span>
              </div>
            )}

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
                {timings && (
                  <p className="font-mono text-[11px] text-slate-400">
                    Temps détaillés — inspection : {formatDuration(timings.inspection_ms ?? 0)} · exécution : {formatDuration(timings.execution_ms ?? 0)} · qualité : {formatDuration(timings.quality_ms ?? 0)} · IA : {formatDuration(timings.ai_ms ?? 0)} · total : {formatDuration(timings.total_ms ?? activeRun.duration_ms)}
                  </p>
                )}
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
          2. SUGGESTIONS DE TESTS — PLAN GLOBAL
         ================================================================= */}
      <section
        aria-labelledby="titre-plan-tests-global"
        className="rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-slate-900/90 via-slate-950/85 to-cyan-950/25 p-5 shadow-lg transition-colors"
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 flex-1 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                Plan global
              </span>
              <h4
                id="titre-plan-tests-global"
                className="text-base font-bold tracking-tight text-slate-100"
              >
                Plan de tests global suggéré
              </h4>
            </div>

            <p className="max-w-2xl text-xs leading-relaxed text-slate-400">
              Analyse statique de l&apos;ensemble du projet pour repérer les tests
              existants, les méthodes à couvrir et les scénarios recommandés.
            </p>

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <span
                title={projectName || repoId}
                className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-slate-700/70 bg-slate-900/80 px-2.5 py-1 text-[11px] text-slate-300"
              >
                <span className="shrink-0 text-slate-500">Projet :</span>
                <span className="truncate font-mono font-medium text-cyan-300">
                  {projectName || repoId}
                </span>
              </span>

              <span className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 font-mono text-[11px] font-medium text-cyan-200">
                {nbSuggeresTotal} suggestion{nbSuggeresTotal > 1 ? "s" : ""}
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={chargementProjet || !repoId}
            onClick={() => {
              setResultatsProjetOuverts(false);
              onLancerTestsProjet();
            }}
            className="inline-flex w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 px-5 py-3 text-xs font-semibold text-white shadow-md shadow-emerald-950/40 transition-all duration-200 hover:-translate-y-0.5 hover:from-emerald-400 hover:to-cyan-400 hover:shadow-lg hover:shadow-emerald-500/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 sm:w-auto sm:text-sm"
          >
            {chargementProjet ? (
              <span
                className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent"
                aria-hidden="true"
              />
            ) : (
              <svg
                className="h-4 w-4 shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M9 11l3 3L22 4" />
                <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
              </svg>
            )}
            <span>
              {chargementProjet
                ? "Analyse du projet…"
                : "Suggérer des tests pour tout le projet"}
            </span>
          </button>
        </div>
      </section>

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
        <section
          aria-labelledby="titre-resultats-plan-global"
          className="overflow-hidden rounded-2xl border border-emerald-500/30 bg-slate-950/55 shadow-md"
        >
          {/* En-tête cliquable (titre + résumé toujours visibles, même replié) */}
          <button
            type="button"
            aria-expanded={resultatsProjetOuverts}
            aria-controls="contenu-resultats-plan-global"
            onClick={() => setResultatsProjetOuverts((prev) => !prev)}
            className="flex w-full flex-col gap-3 p-4 text-left transition-colors duration-200 hover:bg-slate-900/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cyan-400/60 sm:flex-row sm:items-center sm:justify-between sm:p-5"
          >
            <div className="min-w-0 flex-1 space-y-2">
              <h5
                id="titre-resultats-plan-global"
                className="text-sm font-bold text-emerald-300"
              >
                Résultats du plan de tests global suggéré
              </h5>

              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="rounded-full border border-cyan-500/35 bg-cyan-500/10 px-2.5 py-0.5 font-mono text-cyan-200">
                  {resultatProjet.nb_fichiers_analyses} fichier
                  {resultatProjet.nb_fichiers_analyses > 1 ? "s" : ""} analysé
                  {resultatProjet.nb_fichiers_analyses > 1 ? "s" : ""}
                </span>
                <span className="rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-emerald-200">
                  {resultatProjet.suggestions_globales.length} scénario
                  {resultatProjet.suggestions_globales.length > 1 ? "s" : ""} proposé
                  {resultatProjet.suggestions_globales.length > 1 ? "s" : ""}
                </span>
                <span className="rounded-full border border-slate-700/80 bg-slate-900/70 px-2.5 py-0.5 font-mono text-slate-300">
                  {resultatProjet.zones_a_tester.length} zone
                  {resultatProjet.zones_a_tester.length > 1 ? "s" : ""}
                </span>
                <span className="rounded-full border border-slate-700/80 bg-slate-900/70 px-2.5 py-0.5 font-mono text-slate-300">
                  {resultatProjet.tests_existants.length} test
                  {resultatProjet.tests_existants.length > 1 ? "s" : ""} existant
                  {resultatProjet.tests_existants.length > 1 ? "s" : ""}
                </span>
              </div>
            </div>

            <span className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-xl border border-slate-700/70 bg-slate-900/80 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-cyan-400/50 sm:self-center">
              <span>{resultatsProjetOuverts ? "Réduire" : "Développer"}</span>
              <svg
                className={`h-4 w-4 text-cyan-300 transition-transform duration-300 ease-in-out ${
                  resultatsProjetOuverts ? "rotate-180" : ""
                }`}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </span>
          </button>

          {/* Contenu pliable avec transition fluide (sans hauteur fixe qui coupe les éléments) */}
          <div
            id="contenu-resultats-plan-global"
            aria-hidden={!resultatsProjetOuverts}
            className={`grid transition-[grid-template-rows,opacity] duration-300 ease-in-out ${
              resultatsProjetOuverts
                ? "visible grid-rows-[1fr] opacity-100"
                : "invisible grid-rows-[0fr] opacity-0"
            }`}
          >
            <div className="overflow-hidden">
              <div className="border-t border-slate-800/90 p-4 sm:p-5">
                {resultatProjetVide ? (
                  <div className="rounded-xl border border-dashed border-slate-700/70 bg-slate-950/40 p-6 text-center text-xs text-slate-400">
                    Aucune suggestion trouvée
                  </div>
                ) : (
                  <div className="space-y-5">
                    {/* Tests existants */}
                    <div className="rounded-2xl border border-slate-700/60 bg-slate-950/55 p-4">
                      <h6 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                        Tests existants ({resultatProjet.tests_existants.length})
                      </h6>
                      {resultatProjet.tests_existants.length === 0 ? (
                        <p className="text-xs text-slate-500">Aucun test existant</p>
                      ) : (
                        <div className="flex max-h-48 flex-wrap gap-2 overflow-y-auto pr-1">
                          {resultatProjet.tests_existants.map((testFile) => (
                            <button
                              key={testFile}
                              type="button"
                              title={testFile}
                              onClick={() =>
                                onOuvrirSource({
                                  file: testFile,
                                  start_line: 1,
                                  end_line: 1,
                                  outil: "suggerer_tests",
                                })
                              }
                              className="max-w-full break-all rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-left font-mono text-xs text-emerald-300 transition hover:border-emerald-400"
                            >
                              {testFile}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Zones à tester */}
                    <div className="space-y-3">
                      <h6 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                        Zones à tester ({resultatProjet.zones_a_tester.length})
                      </h6>
                      {resultatProjet.zones_a_tester.length === 0 ? (
                        <p className="text-xs text-slate-500">
                          Aucune zone spécifique détectée.
                        </p>
                      ) : (
                        <div className="grid max-h-[38rem] grid-cols-1 gap-3 overflow-y-auto pr-1 md:grid-cols-2">
                          {resultatProjet.zones_a_tester.map((zone, idx) => (
                            <ZoneATesterCard
                              key={`${zone.file}-${zone.start_line}-${idx}`}
                              zone={zone}
                              suggestionsGlobales={resultatProjet.suggestions_globales}
                              onOuvrirSource={onOuvrirSource}
                            />
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Scénarios de tests suggérés */}
                    <div className="space-y-2.5">
                      <h6 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                        Scénarios de tests suggérés (
                        {resultatProjet.suggestions_globales.length})
                      </h6>
                      {resultatProjet.suggestions_globales.length === 0 ? (
                        <p className="text-xs text-slate-500">
                          Aucune suggestion trouvée
                        </p>
                      ) : (
                        <ul className="max-h-96 space-y-2 overflow-y-auto pr-1 text-xs leading-relaxed text-slate-200">
                          {resultatProjet.suggestions_globales.map((suggestion, idx) => {
                            const sep = suggestion.indexOf(" : ");
                            const aPrefixeFichier =
                              sep > 0 && !suggestion.slice(0, sep).includes(" ");
                            const fichierSug = aPrefixeFichier
                              ? normaliserChemin(suggestion.slice(0, sep))
                              : null;
                            const texteSug = aPrefixeFichier
                              ? suggestion.slice(sep + 3)
                              : suggestion;
                            const compact = fichierSug
                              ? compacterChemin(fichierSug).compact
                              : null;

                            return (
                              <li
                                key={`sg-${idx}`}
                                className="flex flex-col gap-2 rounded-xl border border-slate-800 bg-slate-900/55 px-3.5 py-2.5 sm:flex-row sm:items-start sm:justify-between"
                              >
                                <div className="min-w-0 flex-1 space-y-1">
                                  {fichierSug && compact && (
                                    <span
                                      title={fichierSug}
                                      className="inline-block max-w-full truncate rounded-md border border-slate-700/70 bg-slate-950/70 px-2 py-0.5 font-mono text-[10px] text-slate-300"
                                    >
                                      {compact}
                                    </span>
                                  )}
                                  <p className="break-words text-xs text-slate-200">
                                    {texteSug}
                                  </p>
                                </div>
                                <span className="shrink-0 self-start rounded-full border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 text-[10px] font-medium text-cyan-300">
                                  Suggéré
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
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
          </button>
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
        </div>
      )}
    </div>
  );
}
