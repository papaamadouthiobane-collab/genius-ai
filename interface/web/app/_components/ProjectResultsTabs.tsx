"use client";

import { KeyboardEvent, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DepotInfo,
  DockerStatusInfo,
  FrameworkDetecte,
  InspectTestsResponse,
  MessageConversation,
  OngletId,
  PersistedAnalysis,
  PersistedJob,
  PlanTestsProjetResponse,
  ProblemeCodeItem,
  ProjectInspectionInfo,
  ResultatImpactParse,
  ResultatTestsParse,
  Source,
<<<<<<< HEAD
  TestGenerationProposal,
  TestRunRecord,
=======
  TestRunResult,
>>>>>>> 3ef4e5b972c1fbc5377cca1ff0c3a39442fee7be
  TreeResponse,
  calculerLangages,
  construireResultatTestsDepuisApi,
  detecterFrameworksDansManifestes,
  parserReponseImpact,
  parserReponseQualite,
  parserReponseTests,
} from "../_lib/projectAnalysis";
import { OverviewTab } from "./tabs/OverviewTab";
import { FileExplorerTab } from "./tabs/FileExplorerTab";
import { CodeAnalysisTab } from "./tabs/CodeAnalysisTab";
import { ImpactAnalysisTab } from "./tabs/ImpactAnalysisTab";
import { SuggestedTestsTab } from "./tabs/SuggestedTestsTab";
import { AssistantTab } from "./tabs/AssistantTab";

const ONGLETS: Array<{ id: OngletId; label: string; court: string }> = [
  { id: "overview", label: "Vue d'ensemble", court: "Vue" },
  { id: "explorer", label: "Explorateur de fichiers", court: "Fichiers" },
  { id: "analysis", label: "Analyse du code", court: "Analyse" },
  { id: "impact", label: "Analyse d'impact", court: "Impact" },
  { id: "tests", label: "Tests suggérés", court: "Tests" },
  { id: "assistant", label: "Assistant IA", court: "Assistant" },
];

type AnalysisKind = PersistedAnalysis["analysis_type"];

interface StartAnalysisResponse {
  job_id: string;
  analysis_id?: string;
  analysis?: PersistedAnalysis;
  analysis_type: AnalysisKind;
  status: string;
  deduplicated?: boolean;
}

interface ProjectResultsTabsProps {
  apiUrl: string;
  depot: DepotInfo;
  treeData: TreeResponse | null;
  chargementTree: boolean;
  erreurTree: string | null;
  conversation: MessageConversation[];
  analysesPersistees: PersistedAnalysis[];
  activeJobs: PersistedJob[];
  ongletActif: OngletId;
  onChangeOnglet: (onglet: OngletId) => void;
  chargementChatPrincipal: boolean;
  erreurChatPrincipal: string | null;
  onRechargerTree: () => void;
  onAnalysesUpdated: (analyses: PersistedAnalysis[]) => void;
  onEnvoyerQuestionAssistant: (question: string) => Promise<void>;
  onOuvrirSource: (source: Source) => void;
  renderMarkdown: (texte: string) => ReactNode;
}

export function ProjectResultsTabs({
  apiUrl,
  depot,
  treeData,
  chargementTree,
  erreurTree,
  conversation,
  analysesPersistees,
  activeJobs,
  ongletActif,
  onChangeOnglet,
  chargementChatPrincipal,
  erreurChatPrincipal,
  onRechargerTree,
  onAnalysesUpdated,
  onEnvoyerQuestionAssistant,
  onOuvrirSource,
  renderMarkdown,
}: ProjectResultsTabsProps) {
  const [manifestes, setManifestes] = useState<{
    repoId: string;
    frameworks: FrameworkDetecte[];
  }>({ repoId: "", frameworks: [] });
  const [chargementManifestes, setChargementManifestes] = useState(false);

  // États locaux pour l'exécution en cours + erreurs par type d'analyse
  const [jobsEnCours, setJobsEnCours] = useState<Partial<Record<AnalysisKind, string>>>({});
  const [erreursParType, setErreursParType] = useState<Partial<Record<AnalysisKind, string>>>({});
<<<<<<< HEAD
  const [testsProjetParDepot, setTestsProjetParDepot] = useState<
    Record<string, PlanTestsProjetResponse>
  >({});
  const [chargementTestsProjet, setChargementTestsProjet] = useState(false);
  const [erreurTestsProjet, setErreurTestsProjet] = useState<string | null>(null);
  // États pour l'inspection, l'exécution réelle et la génération encadrée de tests
  const [inspection, setInspection] = useState<ProjectInspectionInfo | null>(null);
  const [dockerStatus, setDockerStatus] = useState<DockerStatusInfo | null>(null);
  const [localRunnerEnabled, setLocalRunnerEnabled] = useState(false);
  const [chargementInspect, setChargementInspect] = useState(false);
  const [erreurInspect, setErreurInspect] = useState<string | null>(null);
  const [testRuns, setTestRuns] = useState<TestRunRecord[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [runningTests, setRunningTests] = useState(false);
  const [runProgressStep, setRunProgressStep] = useState<string | null>(null);
  const [erreurRun, setErreurRun] = useState<string | null>(null);
  const [proposal, setProposal] = useState<TestGenerationProposal | null>(null);
  const [chargementProposal, setChargementProposal] = useState(false);
  const [enregistrementTests, setEnregistrementTests] = useState(false);
  const [savedGeneratedFiles, setSavedGeneratedFiles] = useState<string[]>([]);
  const [erreurGeneration, setErreurGeneration] = useState<string | null>(null);
=======
  const [suggestionTestsEnCours, setSuggestionTestsEnCours] = useState(false);
  const [executionTestsEnCours, setExecutionTestsEnCours] = useState(false);
>>>>>>> 3ef4e5b972c1fbc5377cca1ff0c3a39442fee7be
  const pollingTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  // Derive automatiquement le dernier résultat persisté pour chaque onglet
  const latestByType = useMemo(() => {
    const map: Partial<Record<AnalysisKind, PersistedAnalysis>> = {};
    for (const item of analysesPersistees) {
      const existing = map[item.analysis_type];
      if (!existing) {
        map[item.analysis_type] = item;
      } else if (
        existing.status !== "completed" &&
        item.status === "completed"
      ) {
        map[item.analysis_type] = item;
      }
    }
    return map;
  }, [analysesPersistees]);

  const resumeEntry = latestByType.overview_summary;
  const resumeIa = resumeEntry?.status === "completed" ? resumeEntry.response_text : null;

  const qualiteEntry = latestByType.quality;
  const parsedQualite = useMemo(() => {
    if (!qualiteEntry || qualiteEntry.status !== "completed") {
      return { score: null, cible: null, items: [] as ProblemeCodeItem[] };
    }
    return parserReponseQualite(qualiteEntry.response_text, qualiteEntry.sources ?? []);
  }, [qualiteEntry]);

  const errorEntry = latestByType.error;
  const diagnosticErreur = useMemo(() => {
    if (!errorEntry || errorEntry.status !== "completed") return null;
    return {
      texte: errorEntry.response_text,
      sources: errorEntry.sources ?? [],
      message: errorEntry.target ?? errorEntry.question ?? "",
    };
  }, [errorEntry]);

  const impactEntry = latestByType.impact;
  const resultatImpact: ResultatImpactParse | null = useMemo(() => {
    if (!impactEntry || impactEntry.status !== "completed") return null;
    return parserReponseImpact(
      impactEntry.response_text,
      impactEntry.sources ?? [],
      impactEntry.target ?? ""
    );
  }, [impactEntry]);

  const testsEntry = latestByType.tests;
  const resultatTests: ResultatTestsParse | null = useMemo(() => {
    if (!testsEntry || testsEntry.status !== "completed") return null;
    const resObj = testsEntry.result;
    if (
      resObj &&
      typeof resObj === "object" &&
      ("suggestions_globales" in resObj || "zones_a_tester" in resObj || "tests_existants" in resObj)
    ) {
      return construireResultatTestsDepuisApi(
        resObj,
        testsEntry.sources ?? [],
        testsEntry.target ?? ""
      );
    }
    return parserReponseTests(
      testsEntry.response_text,
      testsEntry.sources ?? [],
      testsEntry.target ?? ""
    );
  }, [testsEntry]);

  const testsRunEntry = latestByType.tests_run;
  const executionTests: TestRunResult | null = useMemo(() => {
    if (!testsRunEntry || testsRunEntry.status !== "completed") return null;
    const res = testsRunEntry.result;
    if (!res || typeof res !== "object") return null;
    return {
      commande: String(res.commande ?? ""),
      statut: (res.statut === "reussi" || res.statut === "echoue" || res.statut === "non_supporte"
        ? res.statut
        : "non_supporte"),
      sortie: String(res.sortie ?? testsRunEntry.response_text ?? ""),
      nb_reussis: Number(res.nb_reussis ?? 0),
      nb_echoues: Number(res.nb_echoues ?? 0),
      duree_ms: Number(res.duree_ms ?? 0),
    };
  }, [testsRunEntry]);

  // Nettoie tous les timers de polling au démontage
  useEffect(() => {
    const timers = pollingTimersRef.current;
    return () => {
      for (const t of timers.values()) {
        clearTimeout(t);
      }
      timers.clear();
    };
  }, []);

  // Poll un job d'analyse asynchrone jusqu'à sa fin réelle côté serveur
  const suivreJobAnalyse = useCallback(
    (jobId: string, analysisType: AnalysisKind) => {
      if (pollingTimersRef.current.has(jobId)) return;

      const tick = async () => {
        try {
          const res = await fetch(`${apiUrl}/jobs/${jobId}`);
          if (!res.ok) {
            throw new Error(`Impossible de suivre le traitement (${res.status}).`);
          }
          const data = (await res.json()) as { job: PersistedJob };
          const job = data.job;

          if (job.status === "pending" || job.status === "running") {
            const timer = setTimeout(() => {
              void tick();
            }, 900);
            pollingTimersRef.current.set(jobId, timer);
            return;
          }

          pollingTimersRef.current.delete(jobId);
          setJobsEnCours((prev) => {
            const next = { ...prev };
            if (next[analysisType] === jobId) delete next[analysisType];
            return next;
          });

          // Rafraîchit la liste complète persistée depuis le serveur
          const stateRes = await fetch(`${apiUrl}/repo/${depot.repo_id}`);
          if (stateRes.ok) {
            const stateData = (await stateRes.json()) as {
              analyses?: PersistedAnalysis[];
            };
            if (Array.isArray(stateData.analyses)) {
              onAnalysesUpdated(stateData.analyses);
            }
          }

          if (job.status === "failed" || job.status === "interrupted") {
            setErreursParType((prev) => ({
              ...prev,
              [analysisType]:
                job.error_message ?? "Le traitement a échoué ou a été interrompu.",
            }));
          }
        } catch (err) {
          pollingTimersRef.current.delete(jobId);
          setJobsEnCours((prev) => {
            const next = { ...prev };
            if (next[analysisType] === jobId) delete next[analysisType];
            return next;
          });
          setErreursParType((prev) => ({
            ...prev,
            [analysisType]:
              err instanceof Error ? err.message : "Erreur réseau pendant le suivi.",
          }));
        }
      };

      void tick();
    },
    [apiUrl, depot.repo_id, onAnalysesUpdated]
  );

  // Reprise automatique des jobs d'analyse actifs après actualisation de la page
  useEffect(() => {
    const actives = activeJobs.filter(
      (j) =>
        j.job_type === "analysis" &&
        (j.status === "pending" || j.status === "running")
    );
    if (actives.length === 0) return;

    const updates: Partial<Record<AnalysisKind, string>> = {};
    for (const job of actives) {
      const type = String(job.payload?.analysis_type ?? "") as AnalysisKind;
      if (!type) continue;
      updates[type] = job.id;
      suivreJobAnalyse(job.id, type);
    }

    if (Object.keys(updates).length > 0) {
      queueMicrotask(() => {
        setJobsEnCours((prev) => ({ ...prev, ...updates }));
      });
    }
  }, [activeJobs, suivreJobAnalyse]);

  // Inspection réelle + historique des sessions de tests pour le dépôt actif
  const chargerInspectionEtRuns = useCallback(async () => {
    const repoActif = depot.repo_id;
    if (!repoActif) return;

    setChargementInspect(true);
    setErreurInspect(null);
    try {
      const [insRes, runsRes] = await Promise.all([
        fetch(`${apiUrl}/repo/${encodeURIComponent(repoActif)}/tests/inspect`),
        fetch(`${apiUrl}/repo/${encodeURIComponent(repoActif)}/tests/runs`),
      ]);
      if (insRes.ok) {
        const insData = (await insRes.json()) as InspectTestsResponse;
        setInspection(insData.inspection);
        setDockerStatus(insData.docker);
        setLocalRunnerEnabled(Boolean(insData.local_runner_enabled));
      } else {
        setErreurInspect(`Impossible d'inspecter le projet (HTTP ${insRes.status}).`);
      }
      if (runsRes.ok) {
        const runsData = (await runsRes.json()) as { runs?: TestRunRecord[] };
        const list = Array.isArray(runsData.runs) ? runsData.runs : [];
        setTestRuns(list);
        setSelectedRunId((prev) => prev ?? list[0]?.id ?? null);
      }
    } catch {
      setErreurInspect("Impossible de contacter l'API pour inspecter les tests du projet.");
    } finally {
      setChargementInspect(false);
    }
  }, [apiUrl, depot.repo_id]);

  useEffect(() => {
    if (ongletActif === "tests") {
      void chargerInspectionEtRuns();
    }
  }, [ongletActif, chargerInspectionEtRuns]);

  const suivreJobTestRun = useCallback(
    (jobId: string, runId?: string | null) => {
      if (pollingTimersRef.current.has(jobId)) return;

      const tick = async () => {
        try {
          const res = await fetch(`${apiUrl}/jobs/${jobId}`);
          if (!res.ok) {
            throw new Error(`Impossible de suivre l'exécution (${res.status}).`);
          }
          const data = (await res.json()) as { job: PersistedJob };
          const job = data.job;
          setRunProgressStep(job.progress_step ?? "Exécution des tests en cours…");

          if (job.status === "pending" || job.status === "running") {
            const timer = setTimeout(() => {
              void tick();
            }, 900);
            pollingTimersRef.current.set(jobId, timer);
            return;
          }

          pollingTimersRef.current.delete(jobId);
          setRunningTests(false);
          setRunProgressStep(null);

          const runsRes = await fetch(
            `${apiUrl}/repo/${encodeURIComponent(depot.repo_id)}/tests/runs`
          );
          if (runsRes.ok) {
            const runsData = (await runsRes.json()) as { runs?: TestRunRecord[] };
            const list = Array.isArray(runsData.runs) ? runsData.runs : [];
            setTestRuns(list);
            if (runId) {
              setSelectedRunId(runId);
            } else if (list[0]) {
              setSelectedRunId(list[0].id);
            }
          }
        } catch (err) {
          pollingTimersRef.current.delete(jobId);
          setRunningTests(false);
          setRunProgressStep(null);
          setErreurRun(
            err instanceof Error ? err.message : "Erreur pendant le suivi de l'exécution."
          );
        }
      };

      void tick();
    },
    [apiUrl, depot.repo_id]
  );

  // Reprise automatique d'un test_run actif après actualisation
  useEffect(() => {
    const activeTestJobs = activeJobs.filter(
      (j) =>
        j.job_type === "test_run" &&
        (j.status === "pending" || j.status === "running")
    );
    if (activeTestJobs.length === 0) return;
    const job = activeTestJobs[0];
    const runId = typeof job.payload?.run_id === "string" ? job.payload.run_id : null;
    queueMicrotask(() => {
      setRunningTests(true);
      setRunProgressStep(job.progress_step ?? "Reprise du suivi des tests en cours…");
    });
    suivreJobTestRun(job.id, runId);
  }, [activeJobs, suivreJobTestRun]);

  const handleRunRealTests = async (preferredRunner?: string) => {
    const repoActif = depot.repo_id;
    setRunningTests(true);
    setErreurRun(null);
    setRunProgressStep("Démarrage de la session isolée…");

    try {
      const res = await fetch(
        `${apiUrl}/repo/${encodeURIComponent(repoActif)}/tests/run`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            runner: preferredRunner || null,
            timeout_seconds: 30,
            use_ai_interpretation: true,
          }),
        }
      );
      if (!res.ok) {
        let detail = "";
        try {
          const data = (await res.json()) as { detail?: string };
          if (data.detail) detail = data.detail;
        } catch {
          // Ignore
        }
        throw new Error(
          detail
            ? `Erreur HTTP ${res.status} (${detail})`
            : `Erreur HTTP ${res.status} lors du lancement des tests.`
        );
      }
      const data = (await res.json()) as {
        job_id: string;
        run_id?: string;
        test_run?: TestRunRecord;
      };
      if (data.test_run) {
        setTestRuns((prev) => [data.test_run as TestRunRecord, ...prev]);
        setSelectedRunId(data.test_run.id);
      }
      suivreJobTestRun(data.job_id, data.run_id ?? null);
    } catch (err) {
      setRunningTests(false);
      setRunProgressStep(null);
      setErreurRun(
        err instanceof Error ? err.message : "Impossible de lancer les tests."
      );
    }
  };

  const handleProposeTests = async () => {
    setChargementProposal(true);
    setErreurGeneration(null);
    try {
      const res = await fetch(
        `${apiUrl}/repo/${encodeURIComponent(depot.repo_id)}/tests/generate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ confirmed: false }),
        }
      );
      if (!res.ok) {
        throw new Error(`Erreur serveur (HTTP ${res.status}).`);
      }
      const data = (await res.json()) as { proposal: TestGenerationProposal };
      setProposal(data.proposal);
      if (!data.proposal.available && data.proposal.error) {
        setErreurGeneration(data.proposal.error);
      }
    } catch (err) {
      setErreurGeneration(
        err instanceof Error ? err.message : "Impossible de proposer des tests."
      );
    } finally {
      setChargementProposal(false);
    }
  };

  const handleApproveAndSaveTests = async () => {
    if (!proposal || proposal.files.length === 0) return;
    setEnregistrementTests(true);
    setErreurGeneration(null);
    try {
      const res = await fetch(
        `${apiUrl}/repo/${encodeURIComponent(depot.repo_id)}/tests/generate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ confirmed: true, files: proposal.files }),
        }
      );
      if (!res.ok) {
        let detail = "";
        try {
          const d = (await res.json()) as { detail?: string };
          if (d.detail) detail = d.detail;
        } catch {
          // Ignore
        }
        throw new Error(detail || `Erreur serveur (HTTP ${res.status}).`);
      }
      const data = (await res.json()) as { saved_files: string[] };
      setSavedGeneratedFiles(data.saved_files);
      setProposal(null);
      await chargerInspectionEtRuns();
    } catch (err) {
      setErreurGeneration(
        err instanceof Error ? err.message : "Impossible d'enregistrer les tests."
      );
    } finally {
      setEnregistrementTests(false);
    }
  };

  const activeRun =
    testRuns.find((r) => r.id === selectedRunId) ?? testRuns[0] ?? null;

  // Appel direct au plan de tests global : POST /repo/{repoId}/tests/suggest (SANS paramètre file)
  const handleLancerTestsProjet = async () => {
    const repoActif = depot.repo_id;
    if (!repoActif) {
      setErreurTestsProjet("Aucun projet actif sélectionné.");
      return;
    }

    const baseUrl = apiUrl.replace(/\/+$/, "");
    const endpointUrl = `${baseUrl}/repo/${encodeURIComponent(repoActif)}/tests/suggest`;

    setChargementTestsProjet(true);
    setErreurTestsProjet(null);

    try {
      const res = await fetch(endpointUrl, {
        method: "POST",
      });

      if (!res.ok) {
        let detail = "";
        try {
          const data = (await res.json()) as { detail?: string };
          if (data.detail) detail = data.detail;
        } catch {
          // Ignore si la réponse n'est pas en JSON
        }
        const message = detail
          ? `Erreur HTTP ${res.status} (${detail}) sur POST ${endpointUrl}`
          : `Erreur HTTP ${res.status} sur POST ${endpointUrl}`;
        throw new Error(message);
      }

      const raw = (await res.json()) as Partial<PlanTestsProjetResponse>;
      const parsed: PlanTestsProjetResponse = {
        tests_existants: Array.isArray(raw.tests_existants)
          ? raw.tests_existants.map(String)
          : [],
        zones_a_tester: Array.isArray(raw.zones_a_tester)
          ? raw.zones_a_tester
          : [],
        suggestions_globales: Array.isArray(raw.suggestions_globales)
          ? raw.suggestions_globales.map(String)
          : [],
        nb_fichiers_analyses:
          typeof raw.nb_fichiers_analyses === "number" &&
          Number.isFinite(raw.nb_fichiers_analyses)
            ? raw.nb_fichiers_analyses
            : 0,
      };

      setTestsProjetParDepot((prev) => ({ ...prev, [repoActif]: parsed }));
    } catch (err) {
      setErreurTestsProjet(
        err instanceof Error
          ? err.message
          : `Impossible de contacter POST ${endpointUrl}.`
      );
    } finally {
      setChargementTestsProjet(false);
    }
  };

  // Lance une analyse persistée en arrière-plan (dédupliquée côté serveur)
  const lancerAnalyseAsync = async (
    analysisType: AnalysisKind,
    options?: { target?: string; question?: string }
  ) => {
    setErreursParType((prev) => ({ ...prev, [analysisType]: undefined }));
    try {
      const res = await fetch(`${apiUrl}/repo/${depot.repo_id}/analyses/async`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          analysis_type: analysisType,
          target: options?.target ?? null,
          question: options?.question ?? null,
        }),
      });
      if (!res.ok) {
        let message = `Erreur serveur (${res.status}).`;
        try {
          const data = (await res.json()) as { detail?: string };
          if (data.detail) message = data.detail;
        } catch {
          // Conserve le message par défaut
        }
        throw new Error(message);
      }

      const data = (await res.json()) as StartAnalysisResponse;
      setJobsEnCours((prev) => ({ ...prev, [analysisType]: data.job_id }));
      if (data.analysis) {
        onAnalysesUpdated([data.analysis, ...analysesPersistees]);
      }
      suivreJobAnalyse(data.job_id, analysisType);
    } catch (err) {
      setErreursParType((prev) => ({
        ...prev,
        [analysisType]:
          err instanceof Error ? err.message : "Impossible de lancer l'analyse.",
      }));
    }
  };

  const fichiers = useMemo(() => treeData?.files ?? [], [treeData]);
  const langages = useMemo(() => calculerLangages(fichiers), [fichiers]);

  // Fichiers cités par les analyses/conversations persistées
  const fichiersUtilises = useMemo(() => {
    const map = new Map<string, Source[]>();
    const ajouter = (src: Source) => {
      if (!src.file) return;
      const existants = map.get(src.file) ?? [];
      existants.push(src);
      map.set(src.file, existants);
    };
    for (const msg of conversation) {
      for (const s of msg.sources ?? []) ajouter(s);
    }
    for (const p of parsedQualite.items) {
      if (p.fichier) {
        ajouter({
          file: p.fichier,
          start_line: p.ligneDebut ?? 1,
          end_line: p.ligneFin ?? p.ligneDebut ?? 1,
        });
      }
    }
    for (const d of resultatImpact?.dependances ?? []) {
      ajouter({ file: d.file, start_line: d.start_line, end_line: d.end_line });
    }
    for (const s of diagnosticErreur?.sources ?? []) ajouter(s);
    return map;
  }, [conversation, parsedQualite.items, resultatImpact, diagnosticErreur]);

  // Lecture réelle des manifestes pour la détection de frameworks
  useEffect(() => {
    const cheminsManifestes = fichiers
      .filter((f) =>
        /(?:^|\/)(?:composer\.json|package\.json|requirements\.txt|pyproject\.toml)$/i.test(f)
      )
      .slice(0, 4);

    if (cheminsManifestes.length === 0) return;

    let annule = false;
    queueMicrotask(() => {
      if (!annule) setChargementManifestes(true);
    });

    Promise.all(
      cheminsManifestes.map(async (chemin) => {
        try {
          const res = await fetch(
            `${apiUrl}/repo/${depot.repo_id}/file?path=${encodeURIComponent(chemin)}`
          );
          if (!res.ok) return null;
          return [chemin, await res.text()] as const;
        } catch {
          return null;
        }
      })
    )
      .then((entries) => {
        if (annule) return;
        const contenus: Record<string, string> = {};
        for (const entry of entries) {
          if (entry) contenus[entry[0]] = entry[1];
        }
        setManifestes({
          repoId: depot.repo_id,
          frameworks: detecterFrameworksDansManifestes(contenus),
        });
      })
      .finally(() => {
        if (!annule) setChargementManifestes(false);
      });

    return () => {
      annule = true;
    };
  }, [apiUrl, depot.repo_id, fichiers]);

  const frameworksActifs =
    manifestes.repoId === depot.repo_id ? manifestes.frameworks : [];

  const handleKeyDownOnglets = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      onChangeOnglet(ONGLETS[(idx + 1) % ONGLETS.length].id);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      onChangeOnglet(ONGLETS[(idx - 1 + ONGLETS.length) % ONGLETS.length].id);
    }
  };

  // Lance POST /repo/{repo_id}/tests/suggest (projet entier ou fichier précis)
  const lancerSuggestionTests = async (fichierCible?: string) => {
    setSuggestionTestsEnCours(true);
    setErreursParType((prev) => ({ ...prev, tests: undefined }));
    try {
      const qs = fichierCible
        ? `?file=${encodeURIComponent(fichierCible)}`
        : "";
      const res = await fetch(`${apiUrl}/repo/${depot.repo_id}/tests/suggest${qs}`, {
        method: "POST",
      });
      if (!res.ok) {
        let message = `Erreur serveur (${res.status}).`;
        try {
          const data = (await res.json()) as { detail?: string };
          if (data.detail) message = data.detail;
        } catch {
          // Conserve le message par défaut
        }
        throw new Error(message);
      }
      const data = (await res.json()) as { analysis?: PersistedAnalysis };
      if (data.analysis) {
        onAnalysesUpdated([data.analysis, ...analysesPersistees]);
      }
    } catch (err) {
      setErreursParType((prev) => ({
        ...prev,
        tests:
          err instanceof Error
            ? err.message
            : "Impossible de suggérer des tests.",
      }));
    } finally {
      setSuggestionTestsEnCours(false);
    }
  };

  // Lance POST /repo/{repo_id}/tests/run et persiste le résultat en SQLite
  const lancerExecutionTests = async () => {
    setExecutionTestsEnCours(true);
    setErreursParType((prev) => ({ ...prev, tests_run: undefined }));
    try {
      const res = await fetch(`${apiUrl}/repo/${depot.repo_id}/tests/run`, {
        method: "POST",
      });
      if (!res.ok) {
        let message = `Erreur serveur (${res.status}).`;
        try {
          const data = (await res.json()) as { detail?: string };
          if (data.detail) message = data.detail;
        } catch {
          // Conserve le message par défaut
        }
        throw new Error(message);
      }
      const data = (await res.json()) as { analysis?: PersistedAnalysis };
      if (data.analysis) {
        onAnalysesUpdated([data.analysis, ...analysesPersistees]);
      }
    } catch (err) {
      setErreursParType((prev) => ({
        ...prev,
        tests_run:
          err instanceof Error
            ? err.message
            : "Impossible d'exécuter les tests.",
      }));
    } finally {
      setExecutionTestsEnCours(false);
    }
  };

  const chargementResume = Boolean(jobsEnCours.overview_summary);
  const chargementQualite = Boolean(jobsEnCours.quality);
  const chargementErreur = Boolean(jobsEnCours.error);
  const chargementImpact = Boolean(jobsEnCours.impact);
  const chargementTests = Boolean(jobsEnCours.tests) || suggestionTestsEnCours;

  const erreurResume =
    erreursParType.overview_summary ??
    (resumeEntry?.status === "failed" || resumeEntry?.status === "interrupted"
      ? resumeEntry.error_message
      : null);
  const erreurQualite =
    erreursParType.quality ??
    (qualiteEntry?.status === "failed" || qualiteEntry?.status === "interrupted"
      ? qualiteEntry.error_message
      : null);
  const erreurDiagnostic =
    erreursParType.error ??
    (errorEntry?.status === "failed" || errorEntry?.status === "interrupted"
      ? errorEntry.error_message
      : null);
  const erreurImpact =
    erreursParType.impact ??
    (impactEntry?.status === "failed" || impactEntry?.status === "interrupted"
      ? impactEntry.error_message
      : null);
  const erreurTests =
    erreursParType.tests ??
    (testsEntry?.status === "failed" || testsEntry?.status === "interrupted"
      ? testsEntry.error_message
      : null);
  const erreurExecutionTests =
    erreursParType.tests_run ??
    (testsRunEntry?.status === "failed" || testsRunEntry?.status === "interrupted"
      ? testsRunEntry.error_message
      : null);

  return (
    <section
      id="resultats-projet"
      aria-labelledby="titre-resultats-projet"
      className="animate-fade-in-up mt-8 overflow-hidden rounded-2xl border border-slate-700/60 bg-slate-900/70 shadow-2xl backdrop-blur-xl"
    >
      {/* En-tête de section + avertissement de cohérence éventuel */}
      <div className="gold-rule-bottom flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-4">
        <div>
          <h2 id="titre-resultats-projet" className="text-base font-bold text-slate-100 sm:text-lg">
            Résultats du projet
          </h2>
          <p className="text-xs text-slate-400">
            Persistés côté serveur (SQLite) pour{" "}
            <span className="font-mono text-cyan-300">{depot.nom}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {analysesPersistees.length > 0 && (
            <span className="rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1 text-[10px] font-medium text-emerald-300">
              {analysesPersistees.length} analyse{analysesPersistees.length > 1 ? "s" : ""} sauvegardée{analysesPersistees.length > 1 ? "s" : ""}
            </span>
          )}
          <span className="gold-badge rounded-full border px-3 py-1 font-mono text-[11px] font-medium">
            {fichiers.length || depot.nb_fichiers} fichiers · {treeData?.nb_chunks ?? depot.nb_chunks ?? 0} chunks
          </span>
        </div>
      </div>

      {depot.consistency && !depot.consistency.ok && (
        <div
          role="alert"
          className="border-b border-orange-500/30 bg-orange-500/10 px-5 py-2.5 text-xs text-orange-300"
        >
          <strong>Incohérence détectée :</strong> {depot.consistency.warnings.join(" ")}
        </div>
      )}

      {/* Barre d'onglets horizontale sur desktop, grille adaptative sur mobile */}
      <div
        role="tablist"
        aria-label="Sections des résultats du projet"
        className="grid grid-cols-2 gap-1.5 border-b border-slate-800 bg-slate-950/50 p-2.5 sm:grid-cols-3 lg:flex lg:flex-wrap lg:gap-1"
      >
        {ONGLETS.map((tab, idx) => {
          const actif = ongletActif === tab.id;
          const enCoursTab =
            (tab.id === "overview" && chargementResume) ||
            (tab.id === "analysis" && (chargementQualite || chargementErreur)) ||
            (tab.id === "impact" && chargementImpact) ||
            (tab.id === "tests" && chargementTests);

          return (
            <button
              key={tab.id}
              id={`tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={actif}
              aria-controls={`panel-${tab.id}`}
              tabIndex={actif ? 0 : -1}
              onClick={() => onChangeOnglet(tab.id)}
              onKeyDown={(e) => handleKeyDownOnglets(e, idx)}
              className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-cyan-400/60 lg:flex-1 ${
                actif
                  ? "border-cyan-400/60 bg-cyan-500/20 text-cyan-200 shadow-sm"
                  : "border-transparent text-slate-400 hover:bg-slate-800/60 hover:text-slate-100"
              }`}
            >
              {enCoursTab && (
                <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-cyan-400" aria-hidden="true" />
              )}
              <span className="sm:hidden">{tab.court}</span>
              <span className="hidden sm:inline">{tab.label}</span>
              {tab.id === "analysis" && parsedQualite.items.length > 0 && (
                <span className="rounded-full bg-orange-500/20 px-1.5 py-0.5 font-mono text-[10px] text-orange-300">
                  {parsedQualite.items.length}
                </span>
              )}
              {tab.id === "assistant" && conversation.length > 0 && (
                <span className="rounded-full bg-cyan-500/20 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">
                  {conversation.length}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Contenu des 6 onglets */}
      <div className="p-4 sm:p-5">
        <div
          id="panel-overview"
          role="tabpanel"
          aria-labelledby="tab-overview"
          hidden={ongletActif !== "overview"}
        >
          <OverviewTab
            depot={depot}
            treeData={treeData}
            chargementTree={chargementTree}
            erreurTree={erreurTree}
            langages={langages}
            frameworks={frameworksActifs}
            chargementManifestes={chargementManifestes}
            resumeIa={resumeIa}
            chargementResume={chargementResume}
            erreurResume={erreurResume}
            onGenererResume={() => void lancerAnalyseAsync("overview_summary")}
            onRechargerTree={onRechargerTree}
            renderMarkdown={renderMarkdown}
          />
        </div>

        <div
          id="panel-explorer"
          role="tabpanel"
          aria-labelledby="tab-explorer"
          hidden={ongletActif !== "explorer"}
        >
          <FileExplorerTab
            apiUrl={apiUrl}
            repoId={depot.repo_id}
            treeData={treeData}
            chargementTree={chargementTree}
            erreurTree={erreurTree}
            fichiersUtilises={fichiersUtilises}
          />
        </div>

        <div
          id="panel-analysis"
          role="tabpanel"
          aria-labelledby="tab-analysis"
          hidden={ongletActif !== "analysis"}
        >
          <CodeAnalysisTab
            fichiers={fichiers}
            scoreQualite={parsedQualite.score}
            cibleQualite={parsedQualite.cible}
            problemes={parsedQualite.items}
            chargementQualite={chargementQualite}
            erreurQualite={erreurQualite}
            diagnosticErreur={diagnosticErreur}
            chargementErreur={chargementErreur}
            erreurDiagnostic={erreurDiagnostic}
            onLancerQualite={(cible) =>
              void lancerAnalyseAsync("quality", { target: cible })
            }
            onAnalyserErreur={(msg) =>
              void lancerAnalyseAsync("error", { target: msg })
            }
            onOuvrirSource={onOuvrirSource}
            renderMarkdown={renderMarkdown}
          />
        </div>

        <div
          id="panel-impact"
          role="tabpanel"
          aria-labelledby="tab-impact"
          hidden={ongletActif !== "impact"}
        >
          <ImpactAnalysisTab
            fichiers={fichiers}
            resultat={resultatImpact}
            chargement={chargementImpact}
            erreur={erreurImpact}
            onLancerImpact={(cible) =>
              void lancerAnalyseAsync("impact", { target: cible })
            }
            onOuvrirSource={onOuvrirSource}
          />
        </div>

        <div
          id="panel-tests"
          role="tabpanel"
          aria-labelledby="tab-tests"
          hidden={ongletActif !== "tests"}
        >
          <SuggestedTestsTab
            repoId={depot.repo_id}
            projectName={depot.nom}
            fichiers={fichiers}
            inspection={inspection}
            dockerStatus={dockerStatus}
            localRunnerEnabled={localRunnerEnabled}
            chargementInspect={chargementInspect}
            erreurInspect={erreurInspect}
            testRuns={testRuns}
            activeRun={activeRun}
            runningTests={runningTests}
            runProgressStep={runProgressStep}
            erreurRun={erreurRun}
            onRefreshInspect={() => void chargerInspectionEtRuns()}
            onRunRealTests={(runner) => void handleRunRealTests(runner)}
            onSelectRun={(id) => setSelectedRunId(id)}
            proposal={proposal}
            chargementProposal={chargementProposal}
            enregistrementTests={enregistrementTests}
            savedGeneratedFiles={savedGeneratedFiles}
            erreurGeneration={erreurGeneration}
            onProposeTests={() => void handleProposeTests()}
            onApproveAndSaveTests={() => void handleApproveAndSaveTests()}
            onCancelProposal={() => setProposal(null)}
            resultat={resultatTests}
            execution={executionTests}
            chargement={chargementTests}
            executionEnCours={executionTestsEnCours}
            erreur={erreurTests}
<<<<<<< HEAD
            resultatProjet={testsProjetParDepot[depot.repo_id] ?? null}
            chargementProjet={chargementTestsProjet}
            erreurProjet={erreurTestsProjet}
            onLancerTests={(cible) =>
              void lancerAnalyseAsync("tests", { target: cible })
            }
            onLancerTestsProjet={() => void handleLancerTestsProjet()}
=======
            erreurExecution={erreurExecutionTests}
            onLancerTestsProjet={() => void lancerSuggestionTests()}
            onLancerTestsFichier={(cible) => void lancerSuggestionTests(cible)}
            onExecuterTests={() => void lancerExecutionTests()}
>>>>>>> 3ef4e5b972c1fbc5377cca1ff0c3a39442fee7be
            onOuvrirSource={onOuvrirSource}
          />
        </div>

        <div
          id="panel-assistant"
          role="tabpanel"
          aria-labelledby="tab-assistant"
          hidden={ongletActif !== "assistant"}
        >
          <AssistantTab
            repoId={depot.repo_id}
            repoNom={depot.nom}
            conversation={conversation}
            chargement={chargementChatPrincipal}
            erreur={erreurChatPrincipal}
            onEnvoyerQuestion={onEnvoyerQuestionAssistant}
            onOuvrirSource={onOuvrirSource}
            renderMarkdown={renderMarkdown}
          />
        </div>
      </div>
    </section>
  );
}
