"use client";

import { KeyboardEvent, ReactNode, useEffect, useMemo, useState } from "react";
import {
  DepotInfo,
  FrameworkDetecte,
  MessageConversation,
  ProblemeCodeItem,
  ResultatImpactParse,
  ResultatTestsParse,
  Source,
  TreeResponse,
  calculerLangages,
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

type OngletId =
  | "overview"
  | "explorer"
  | "analysis"
  | "impact"
  | "tests"
  | "assistant";

const ONGLETS: Array<{ id: OngletId; label: string; court: string }> = [
  { id: "overview", label: "Vue d'ensemble", court: "Vue" },
  { id: "explorer", label: "Explorateur de fichiers", court: "Fichiers" },
  { id: "analysis", label: "Analyse du code", court: "Analyse" },
  { id: "impact", label: "Analyse d'impact", court: "Impact" },
  { id: "tests", label: "Tests suggérés", court: "Tests" },
  { id: "assistant", label: "Assistant IA", court: "Assistant" },
];

interface ChatApiResponse {
  reponse: string;
  sources: Source[];
  outil?: string;
}

interface ProjectResultsTabsProps {
  apiUrl: string;
  depot: DepotInfo;
  treeData: TreeResponse | null;
  chargementTree: boolean;
  erreurTree: string | null;
  conversation: MessageConversation[];
  chargementChatPrincipal: boolean;
  erreurChatPrincipal: string | null;
  onRechargerTree: () => void;
  onEnvoyerQuestionAssistant: (question: string) => Promise<void>;
  onOuvrirSource: (source: Source) => void;
  renderMarkdown: (texte: string) => ReactNode;
}

// Helper pour appeler POST /chat directement depuis les onglets spécialisés
async function appelerChat(
  apiUrl: string,
  repoId: string,
  question: string
): Promise<ChatApiResponse> {
  const res = await fetch(`${apiUrl}/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ repo_id: repoId, question }),
  });

  if (!res.ok) {
    let message = `Erreur serveur (${res.status}).`;
    try {
      const data = (await res.json()) as { detail?: string };
      if (data.detail) message = data.detail;
    } catch {
      // Garde le message par défaut
    }
    throw new Error(message);
  }

  const data = (await res.json()) as ChatApiResponse;
  return {
    reponse: data.reponse ?? "",
    sources: Array.isArray(data.sources) ? data.sources : [],
    outil: data.outil,
  };
}

export function ProjectResultsTabs({
  apiUrl,
  depot,
  treeData,
  chargementTree,
  erreurTree,
  conversation,
  chargementChatPrincipal,
  erreurChatPrincipal,
  onRechargerTree,
  onEnvoyerQuestionAssistant,
  onOuvrirSource,
  renderMarkdown,
}: ProjectResultsTabsProps) {
  const [ongletActif, setOngletActif] = useState<OngletId>("overview");

  // État par dépôt afin de préserver les résultats lors du changement d'onglet
  const [manifestes, setManifestes] = useState<{
    repoId: string;
    frameworks: FrameworkDetecte[];
  }>({ repoId: "", frameworks: [] });
  const [chargementManifestes, setChargementManifestes] = useState(false);

  const [resumeIa, setResumeIa] = useState<string | null>(null);
  const [chargementResume, setChargementResume] = useState(false);
  const [erreurResume, setErreurResume] = useState<string | null>(null);

  const [scoreQualite, setScoreQualite] = useState<number | null>(null);
  const [cibleQualite, setCibleQualite] = useState<string | null>(null);
  const [problemes, setProblemes] = useState<ProblemeCodeItem[]>([]);
  const [chargementQualite, setChargementQualite] = useState(false);
  const [erreurQualite, setErreurQualite] = useState<string | null>(null);

  const [diagnosticErreur, setDiagnosticErreur] = useState<{
    texte: string;
    sources: Source[];
    message: string;
  } | null>(null);
  const [chargementErreur, setChargementErreur] = useState(false);
  const [erreurDiagnostic, setErreurDiagnostic] = useState<string | null>(null);

  const [resultatImpact, setResultatImpact] = useState<ResultatImpactParse | null>(null);
  const [chargementImpact, setChargementImpact] = useState(false);
  const [erreurImpact, setErreurImpact] = useState<string | null>(null);

  const [resultatTests, setResultatTests] = useState<ResultatTestsParse | null>(null);
  const [chargementTests, setChargementTests] = useState(false);
  const [erreurTests, setErreurTests] = useState<string | null>(null);

  const fichiers = useMemo(() => treeData?.files ?? [], [treeData]);
  const langages = useMemo(() => calculerLangages(fichiers), [fichiers]);

  // Fichiers cités par les analyses/conversations du dépôt actif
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
    for (const p of problemes) {
      if (p.fichier) {
        ajouter({
          file: p.fichier,
          start_line: p.ligneDebut ?? 1,
          end_line: p.ligneFin ?? p.ligneDebut ?? 1,
        });
      }
    }
    for (const d of resultatImpact?.dependances ?? []) {
      ajouter({
        file: d.file,
        start_line: d.start_line,
        end_line: d.end_line,
      });
    }
    for (const s of diagnosticErreur?.sources ?? []) ajouter(s);
    return map;
  }, [conversation, problemes, resultatImpact, diagnosticErreur]);

  // Lecture réelle des manifestes (composer.json, package.json, requirements.txt, pyproject.toml)
  useEffect(() => {
    const cheminsManifestes = fichiers.filter((f) =>
      /(?:^|\/)(?:composer\.json|package\.json|requirements\.txt|pyproject\.toml)$/i.test(f)
    ).slice(0, 4);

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
          const texte = await res.text();
          return [chemin, texte] as const;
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

  // Actions connectées aux vrais outils via POST /chat
  // NB : formulations choisies pour respecter les regex de priorité de agent/orchestrator.py
  const handleGenererResume = async () => {
    setChargementResume(true);
    setErreurResume(null);
    try {
      const data = await appelerChat(
        apiUrl,
        depot.repo_id,
        "Résume la structure et l'architecture générale de ce projet à partir du code disponible."
      );
      setResumeIa(data.reponse);
    } catch (err) {
      setErreurResume(
        err instanceof Error ? err.message : "Impossible de générer la synthèse."
      );
    } finally {
      setChargementResume(false);
    }
  };

  const handleLancerQualite = async (fichierCible?: string) => {
    setChargementQualite(true);
    setErreurQualite(null);
    try {
      const prompt = fichierCible
        ? `Analyse la qualité du code dans ${fichierCible}`
        : "Analyse la qualité globale et la dette du code de ce dépôt";
      const data = await appelerChat(apiUrl, depot.repo_id, prompt);
      const parsed = parserReponseQualite(data.reponse, data.sources);
      setScoreQualite(parsed.score);
      setCibleQualite(parsed.cible);
      setProblemes(parsed.items);
    } catch (err) {
      setErreurQualite(
        err instanceof Error ? err.message : "Erreur lors de l'analyse de qualité."
      );
    } finally {
      setChargementQualite(false);
    }
  };

  const handleAnalyserErreur = async (messageErreur: string) => {
    setChargementErreur(true);
    setErreurDiagnostic(null);
    try {
      const data = await appelerChat(
        apiUrl,
        depot.repo_id,
        `Erreur : ${messageErreur}`
      );
      setDiagnosticErreur({
        texte: data.reponse,
        sources: data.sources,
        message: messageErreur,
      });
    } catch (err) {
      setErreurDiagnostic(
        err instanceof Error ? err.message : "Erreur lors du diagnostic."
      );
    } finally {
      setChargementErreur(false);
    }
  };

  const handleLancerImpact = async (fichierCible: string) => {
    setChargementImpact(true);
    setErreurImpact(null);
    try {
      const data = await appelerChat(
        apiUrl,
        depot.repo_id,
        `Quel est l'impact si je modifie ${fichierCible} ?`
      );
      setResultatImpact(parserReponseImpact(data.reponse, data.sources, fichierCible));
    } catch (err) {
      setErreurImpact(
        err instanceof Error ? err.message : "Erreur lors de l'analyse d'impact."
      );
    } finally {
      setChargementImpact(false);
    }
  };

  const handleLancerTests = async (fichierCible: string) => {
    setChargementTests(true);
    setErreurTests(null);
    try {
      const data = await appelerChat(
        apiUrl,
        depot.repo_id,
        `Suggère des tests pour ${fichierCible}`
      );
      setResultatTests(parserReponseTests(data.reponse, data.sources, fichierCible));
    } catch (err) {
      setErreurTests(
        err instanceof Error ? err.message : "Erreur lors de la suggestion de tests."
      );
    } finally {
      setChargementTests(false);
    }
  };

  const handleKeyDownOnglets = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      setOngletActif(ONGLETS[(idx + 1) % ONGLETS.length].id);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      setOngletActif(ONGLETS[(idx - 1 + ONGLETS.length) % ONGLETS.length].id);
    }
  };

  return (
    <section
      id="resultats-projet"
      aria-labelledby="titre-resultats-projet"
      className="animate-fade-in-up mt-8 overflow-hidden rounded-2xl border border-slate-700/60 bg-slate-900/70 shadow-2xl backdrop-blur-xl"
    >
      {/* En-tête de section */}
      <div className="gold-rule-bottom flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-4">
        <div>
          <h2 id="titre-resultats-projet" className="text-base font-bold text-slate-100 sm:text-lg">
            Résultats du projet
          </h2>
          <p className="text-xs text-slate-400">
            Espace d&apos;analyse interactif pour{" "}
            <span className="font-mono text-cyan-300">{depot.nom}</span>
          </p>
        </div>
        <span className="gold-badge rounded-full border px-3 py-1 font-mono text-[11px] font-medium">
          {fichiers.length || depot.nb_fichiers} fichiers · {treeData?.nb_chunks ?? depot.nb_chunks ?? 0} chunks
        </span>
      </div>

      {/* Barre d'onglets horizontale sur desktop, grille adaptative sans scroll forcé sur mobile */}
      <div
        role="tablist"
        aria-label="Sections des résultats du projet"
        className="grid grid-cols-2 gap-1.5 border-b border-slate-800 bg-slate-950/50 p-2.5 sm:grid-cols-3 lg:flex lg:flex-wrap lg:gap-1"
      >
        {ONGLETS.map((tab, idx) => {
          const actif = ongletActif === tab.id;
          return (
            <button
              key={tab.id}
              id={`tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={actif}
              aria-controls={`panel-${tab.id}`}
              tabIndex={actif ? 0 : -1}
              onClick={() => setOngletActif(tab.id)}
              onKeyDown={(e) => handleKeyDownOnglets(e, idx)}
              className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-cyan-400/60 lg:flex-1 ${
                actif
                  ? "border-cyan-400/60 bg-cyan-500/20 text-cyan-200 shadow-sm"
                  : "border-transparent text-slate-400 hover:bg-slate-800/60 hover:text-slate-100"
              }`}
            >
              <span className="sm:hidden">{tab.court}</span>
              <span className="hidden sm:inline">{tab.label}</span>
              {tab.id === "analysis" && problemes.length > 0 && (
                <span className="rounded-full bg-orange-500/20 px-1.5 py-0.5 font-mono text-[10px] text-orange-300">
                  {problemes.length}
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

      {/* Contenu des 6 onglets (monté et masqué avec hidden pour conserver les données/états) */}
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
            onGenererResume={() => void handleGenererResume()}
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
            scoreQualite={scoreQualite}
            cibleQualite={cibleQualite}
            problemes={problemes}
            chargementQualite={chargementQualite}
            erreurQualite={erreurQualite}
            diagnosticErreur={diagnosticErreur}
            chargementErreur={chargementErreur}
            erreurDiagnostic={erreurDiagnostic}
            onLancerQualite={(cible) => void handleLancerQualite(cible)}
            onAnalyserErreur={(msg) => void handleAnalyserErreur(msg)}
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
            onLancerImpact={(cible) => void handleLancerImpact(cible)}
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
            fichiers={fichiers}
            resultat={resultatTests}
            chargement={chargementTests}
            erreur={erreurTests}
            onLancerTests={(cible) => void handleLancerTests(cible)}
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
