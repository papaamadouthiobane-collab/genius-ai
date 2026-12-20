"use client";

import { Inter } from "next/font/google";
import { FormEvent, ReactNode, useEffect, useState } from "react";

// Police Inter chargée via next/font/google (fallback system-ui automatique)
const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

// URL de base de l'API FastAPI locale
const API_URL = "http://localhost:8000";

// Étapes affichées pendant l'analyse de l'agent
const ETAPES_ANALYSE = [
  "1. Recherche dans le dépôt…",
  "2. Analyse des chunks…",
  "3. Génération de la réponse…",
];

// Représente une source retournée par POST /chat
interface Source {
  file: string;
  start_line: number;
  end_line: number;
}

// Liste des outils disponibles affichée en légende dans le footer
const OUTILS_AGENT = [
  "chercher_code",
  "analyser_impact",
  "analyser_erreur",
  "suggerer_tests",
  "expliquer_fonction",
  "analyser_qualite",
];

// Styles visuels du badge selon l'outil utilisé par l'agent
const STYLES_OUTILS: Record<string, { badge: string; icone: string }> = {
  chercher_code: {
    badge: "border-cyan-500/40 bg-cyan-500/15 text-cyan-200",
    icone: "text-cyan-400",
  },
  analyser_impact: {
    badge: "border-blue-500/40 bg-blue-500/15 text-blue-200",
    icone: "text-blue-400",
  },
  analyser_erreur: {
    badge: "border-red-500/40 bg-red-500/15 text-red-300",
    icone: "text-red-400",
  },
  suggerer_tests: {
    badge: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
    icone: "text-emerald-400",
  },
  expliquer_fonction: {
    badge: "border-violet-500/40 bg-violet-500/15 text-violet-300",
    icone: "text-violet-400",
  },
  analyser_qualite: {
    badge: "border-orange-500/40 bg-orange-500/15 text-orange-300",
    icone: "text-orange-400",
  },
};

// Représente la réponse JSON de POST /chat
interface ChatResponse {
  reponse: string;
  sources: Source[];
  outil?: string;
}

// Représente la réponse JSON de POST /repo/upload
interface UploadResponse {
  repo_id: string;
  nb_fichiers: number;
  nb_chunks: number;
}

// Compte combien de sources retournées sont réellement citées dans la réponse
function compterSourcesCitees(reponse: string, sources: Source[]): number {
  if (!reponse || sources.length === 0) return 0;
  const texte = reponse.toLowerCase();
  return sources.filter((source) => {
    const chemin = source.file.toLowerCase();
    const nomFichier = chemin.split("/").pop() ?? chemin;
    return texte.includes(chemin) || (nomFichier.length > 0 && texte.includes(nomFichier));
  }).length;
}

// Rend le texte en ligne avec gestion du gras (**...**) et du code (`...`)
function rendreTexteEnLigne(texte: string, clePrefix: string): ReactNode[] {
  const tokens = texte.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((token, idx) => {
    if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      return (
        <strong key={`${clePrefix}-b-${idx}`} className="font-semibold text-white">
          {token.slice(2, -2)}
        </strong>
      );
    }
    if (token.startsWith("`") && token.endsWith("`") && token.length > 2) {
      return (
        <code
          key={`${clePrefix}-c-${idx}`}
          className="rounded-md border border-slate-700/70 bg-slate-950/70 px-1.5 py-0.5 font-mono text-[0.88em] text-cyan-300"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    return <span key={`${clePrefix}-t-${idx}`}>{token}</span>;
  });
}

// Formate une réponse Markdown légère (blocs de code, listes, gras, inline code) sans HTML brut
function ReponseFormatee({ texte }: { texte: string }) {
  const segments = texte.split(/(```[\s\S]*?```)/g);

  return (
    <div className="space-y-4 text-[15px] leading-relaxed text-slate-200">
      {segments.map((segment, segIdx) => {
        // Bloc de code délimité par triple backticks
        if (segment.startsWith("```") && segment.endsWith("```")) {
          const interieur = segment.slice(3, -3);
          const premiereLigneFin = interieur.indexOf("\n");
          const langage =
            premiereLigneFin !== -1
              ? interieur.slice(0, premiereLigneFin).trim()
              : "";
          const code =
            premiereLigneFin !== -1
              ? interieur.slice(premiereLigneFin + 1)
              : interieur;

          return (
            <div
              key={`code-${segIdx}`}
              className="overflow-hidden rounded-xl border border-slate-700/60 bg-slate-950/90"
            >
              {langage && (
                <div className="border-b border-slate-800 px-3 py-1.5 font-mono text-xs text-slate-400">
                  {langage}
                </div>
              )}
              <pre className="overflow-x-auto p-4 font-mono text-xs leading-6 text-cyan-100">
                <code>{code.replace(/\n$/, "")}</code>
              </pre>
            </div>
          );
        }

        // Découpe le texte hors code en lignes pour gérer listes et paragraphes
        const lignes = segment.split(/\r?\n/);
        const blocs: ReactNode[] = [];
        let listePuces: string[] = [];
        let listeNumerotee: string[] = [];

        const viderListes = (suffixe: number) => {
          if (listePuces.length > 0) {
            blocs.push(
              <ul
                key={`ul-${segIdx}-${suffixe}`}
                className="list-disc space-y-1.5 pl-6 text-slate-200 marker:text-cyan-400"
              >
                {listePuces.map((item, i) => (
                  <li key={i}>{rendreTexteEnLigne(item, `ul-${segIdx}-${suffixe}-${i}`)}</li>
                ))}
              </ul>
            );
            listePuces = [];
          }
          if (listeNumerotee.length > 0) {
            blocs.push(
              <ol
                key={`ol-${segIdx}-${suffixe}`}
                className="list-decimal space-y-1.5 pl-6 text-slate-200 marker:font-semibold marker:text-blue-400"
              >
                {listeNumerotee.map((item, i) => (
                  <li key={i}>{rendreTexteEnLigne(item, `ol-${segIdx}-${suffixe}-${i}`)}</li>
                ))}
              </ol>
            );
            listeNumerotee = [];
          }
        };

        lignes.forEach((ligne, idx) => {
          const trim = ligne.trim();
          if (!trim) {
            viderListes(idx);
            return;
          }

          const matchPuce = trim.match(/^[-*]\s+(.*)$/);
          if (matchPuce) {
            if (listeNumerotee.length > 0) viderListes(idx);
            listePuces.push(matchPuce[1]);
            return;
          }

          const matchNum = trim.match(/^\d+\.\s+(.*)$/);
          if (matchNum) {
            if (listePuces.length > 0) viderListes(idx);
            listeNumerotee.push(matchNum[1]);
            return;
          }

          viderListes(idx);
          blocs.push(
            <p key={`p-${segIdx}-${idx}`}>
              {rendreTexteEnLigne(trim, `p-${segIdx}-${idx}`)}
            </p>
          );
        });

        viderListes(lignes.length);

        return <div key={`seg-${segIdx}`} className="space-y-3">{blocs}</div>;
      })}
    </div>
  );
}

// Icône SVG cerveau / étincelle représentant GENIUS AI
function IconeGenius({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M9.5 2A2.5 2.5 0 0 1 12 4.5v15a2.5 2.5 0 0 1-4.96.44 2.5 2.5 0 0 1-2.96-3.08 3 3 0 0 1-.34-5.58 2.5 2.5 0 0 1 1.32-4.24 2.5 2.5 0 0 1 4.44-2Z" />
      <path d="M14.5 2A2.5 2.5 0 0 0 12 4.5v15a2.5 2.5 0 0 0 4.96.44 2.5 2.5 0 0 0 2.96-3.08 3 3 0 0 0 .34-5.58 2.5 2.5 0 0 0-1.32-4.24 2.5 2.5 0 0 0-4.44-2Z" />
      <path d="M12 8.5l.8 1.9 1.9.8-1.9.8-.8 1.9-.8-1.9-1.9-.8 1.9-.8.8-1.9Z" fill="currentColor" stroke="none" />
    </svg>
  );
}

// Icône SVG fichier pour les badges de sources
function IconeFichier({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="8" y1="13" x2="16" y2="13" />
      <line x1="8" y1="17" x2="13" y2="17" />
    </svg>
  );
}

// Icône SVG coche pour les étapes d'analyse terminées
function IconeCheck({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

// Icône SVG engrenage pour le badge de l'outil utilisé
function IconeOutil({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </svg>
  );
}

// Icône SVG upload pour la zone de dépôt ZIP
function IconeUpload({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" y1="3" x2="12" y2="15" />
    </svg>
  );
}

// Icône SVG triangle d'alerte pour le mode diagnostic d'erreur
function IconeAlerte({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
      <line x1="12" y1="9" x2="12" y2="13" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>
  );
}

export default function Home() {
  const [repoId, setRepoId] = useState("test1");
  const [uploadEnCours, setUploadEnCours] = useState(false);
  const [erreurUpload, setErreurUpload] = useState<string | null>(null);
  const [projetCharge, setProjetCharge] = useState<UploadResponse | null>(null);
  const [glisserActif, setGlisserActif] = useState(false);

  const [question, setQuestion] = useState("");
  const [reponse, setReponse] = useState<string | null>(null);
  const [sources, setSources] = useState<Source[]>([]);
  const [outilUtilise, setOutilUtilise] = useState<string | null>(null);
  const [chargement, setChargement] = useState(false);
  const [etapeAnalyse, setEtapeAnalyse] = useState(0);
  const [erreur, setErreur] = useState<string | null>(null);

  // État du panneau latéral d'aperçu de fichier
  const [sourceActive, setSourceActive] = useState<Source | null>(null);
  const [contenuFichier, setContenuFichier] = useState("");
  const [chargementFichier, setChargementFichier] = useState(false);
  const [erreurFichier, setErreurFichier] = useState<string | null>(null);

  // Fait progresser visuellement les 3 étapes de l'agent pendant l'appel API
  useEffect(() => {
    if (!chargement) return;

    const timerEtape2 = setTimeout(() => setEtapeAnalyse(1), 800);
    const timerEtape3 = setTimeout(() => setEtapeAnalyse(2), 1900);

    return () => {
      clearTimeout(timerEtape2);
      clearTimeout(timerEtape3);
    };
  }, [chargement]);

  // Envoie la question à l'agent via POST /chat
  const handleAnalyser = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const questionNettoyee = question.trim();
    if (!questionNettoyee) {
      setErreur("Veuillez saisir une question sur le projet avant d'analyser.");
      return;
    }

    setChargement(true);
    setEtapeAnalyse(0);
    setErreur(null);
    setReponse(null);
    setSources([]);
    setOutilUtilise(null);

    try {
      const res = await fetch(`${API_URL}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          repo_id: repoId,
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
          // Conserve le message par défaut si la réponse n'est pas au format JSON
        }
        throw new Error(message);
      }

      const data = (await res.json()) as ChatResponse;
      setReponse(data.reponse);
      setSources(Array.isArray(data.sources) ? data.sources : []);
      setOutilUtilise(data.outil ?? null);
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

  // Envoie une archive ZIP vers POST /repo/upload et met à jour le repoId actif
  const handleUploadZip = async (fichier: File) => {
    if (!fichier.name.toLowerCase().endsWith(".zip")) {
      setErreurUpload("Veuillez sélectionner un fichier au format .zip.");
      return;
    }

    setUploadEnCours(true);
    setErreurUpload(null);

    try {
      const formData = new FormData();
      formData.append("file", fichier);

      const res = await fetch(`${API_URL}/repo/upload`, {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        let message = `Erreur lors de l'upload (${res.status}).`;
        try {
          const data = (await res.json()) as { detail?: string };
          if (data.detail) {
            message = data.detail;
          }
        } catch {
          // Conserve le message par défaut si la réponse n'est pas au format JSON
        }
        throw new Error(message);
      }

      const data = (await res.json()) as UploadResponse;
      setRepoId(data.repo_id);
      setProjetCharge(data);
      setReponse(null);
      setSources([]);
      setOutilUtilise(null);
      setSourceActive(null);
      setErreur(null);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Impossible d'envoyer l'archive ZIP vers l'API.";
      setErreurUpload(message);
    } finally {
      setUploadEnCours(false);
    }
  };

  // Ouvre le panneau latéral et charge le fichier via GET /repo/{repoId}/file?path=...
  const handleOuvrirSource = async (source: Source) => {
    setSourceActive(source);
    setChargementFichier(true);
    setErreurFichier(null);
    setContenuFichier("");

    try {
      const url = `${API_URL}/repo/${repoId}/file?path=${encodeURIComponent(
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
          // Conserve le message par défaut si la réponse n'est pas au format JSON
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
  const nbExtraits = sources.length;
  const nbSourcesCitees = reponse ? compterSourcesCitees(reponse, sources) : 0;

  return (
    <div
      className={`${inter.className} relative flex min-h-screen flex-col overflow-x-clip bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 text-slate-100`}
    >
      {/* Animations CSS personnalisées (fade-in, stagger, slide-in, points pulsants) */}
      <style>{`
        @keyframes geniusFadeInUp {
          from {
            opacity: 0;
            transform: translateY(10px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
        @keyframes geniusSlideInRight {
          from {
            opacity: 0.6;
            transform: translateX(100%);
          }
          to {
            opacity: 1;
            transform: translateX(0);
          }
        }
        @keyframes geniusPulseDot {
          0%, 80%, 100% {
            transform: scale(0.75);
            opacity: 0.4;
          }
          40% {
            transform: scale(1.15);
            opacity: 1;
          }
        }
        .animate-fade-in-up {
          animation: geniusFadeInUp 500ms ease-out both;
        }
        .animate-slide-in-right {
          animation: geniusSlideInRight 300ms cubic-bezier(0.16, 1, 0.3, 1) both;
        }
        .genius-dot {
          animation: geniusPulseDot 1.2s infinite ease-in-out;
        }
      `}</style>

      {/* Halo lumineux décoratif discret en arrière-plan */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 -z-0 mx-auto h-80 max-w-4xl rounded-full bg-cyan-500/10 blur-3xl"
      />

      <div className="relative z-10 mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 py-10 sm:px-6 lg:py-14">
        {/* 1. Header : badge, logo, titre dégradé et sous-titre */}
        <header className="animate-fade-in-up mb-10 flex flex-col items-center text-center">
          <span className="mb-5 inline-flex items-center gap-2 rounded-full border border-cyan-400/50 bg-cyan-500/10 px-4 py-1.5 text-xs font-medium tracking-wide text-cyan-300 backdrop-blur-md">
            <span className="h-2 w-2 rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.8)]" />
            Agent IA · Hackathon ISI 2026
          </span>

          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-cyan-400/30 bg-gradient-to-br from-blue-500/20 to-cyan-500/20 text-cyan-300 shadow-lg shadow-cyan-500/10 backdrop-blur-md">
              <IconeGenius className="h-7 w-7" />
            </div>
            <h1 className="bg-gradient-to-r from-blue-400 to-cyan-400 bg-clip-text text-4xl font-bold tracking-tight text-transparent sm:text-5xl">
              GENIUS AI
            </h1>
          </div>

          <p className="mt-4 max-w-2xl text-base text-slate-300 sm:text-lg">
            L&apos;agent intelligent pour comprendre, analyser et faire évoluer ton code
          </p>
        </header>

        {/* Zone d'upload de projet ZIP (drag & drop ou sélection) */}
        <section
          className="animate-fade-in-up mb-5"
          style={{ animationDelay: "60ms" }}
        >
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setGlisserActif(true);
            }}
            onDragLeave={() => setGlisserActif(false)}
            onDrop={(e) => {
              e.preventDefault();
              setGlisserActif(false);
              const fichier = e.dataTransfer.files?.[0];
              if (fichier) void handleUploadZip(fichier);
            }}
            className={`flex cursor-pointer flex-col items-center justify-between gap-3 rounded-2xl border border-dashed px-5 py-4 backdrop-blur-xl transition sm:flex-row ${
              glisserActif
                ? "border-cyan-400 bg-cyan-500/15"
                : "border-slate-700/60 bg-slate-900/50 hover:border-cyan-500/50 hover:bg-slate-900/70"
            }`}
          >
            <input
              type="file"
              accept=".zip"
              disabled={uploadEnCours}
              onChange={(e) => {
                const fichier = e.target.files?.[0];
                if (fichier) void handleUploadZip(fichier);
                e.target.value = "";
              }}
              className="hidden"
            />
            <div className="flex items-center gap-3 text-sm">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cyan-500/30 bg-cyan-500/10 text-cyan-300">
                <IconeUpload className="h-4 w-4" />
              </div>
              <div>
                <p className="font-medium text-slate-200">
                  {uploadEnCours
                    ? "Envoi et indexation du projet en cours..."
                    : "Glisse un projet .zip ici ou clique pour importer"}
                </p>
                <p className="text-xs text-slate-400">
                  Taille max : 50 Mo · Indexation automatique dans ChromaDB
                </p>
              </div>
            </div>

            {uploadEnCours ? (
              <span className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-cyan-400 border-t-transparent" />
            ) : projetCharge ? (
              <span className="inline-flex items-center gap-2 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 font-mono text-xs text-emerald-300">
                Projet chargé : {projetCharge.repo_id} ({projetCharge.nb_fichiers} fichiers)
              </span>
            ) : (
              <span className="rounded-xl border border-slate-700/70 bg-slate-950/60 px-3 py-1.5 font-mono text-xs text-slate-300">
                Dépôt actif : {repoId}
              </span>
            )}
          </label>

          {erreurUpload && (
            <div
              role="alert"
              className="mt-3 rounded-xl border border-red-500/40 bg-red-950/60 px-4 py-2.5 text-xs text-red-200"
            >
              <strong className="font-semibold text-red-300">Erreur upload :</strong>{" "}
              {erreurUpload}
            </div>
          )}
        </section>

        {/* 2. Barre de question */}
        <section
          className="animate-fade-in-up rounded-2xl border border-slate-700/50 bg-slate-900/60 p-3 shadow-2xl backdrop-blur-xl sm:p-4"
          style={{ animationDelay: "100ms" }}
        >
          <form
            onSubmit={handleAnalyser}
            className="flex flex-col gap-3 sm:flex-row sm:items-center"
          >
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Pose ta question sur le projet Laravel..."
              disabled={chargement}
              className="flex-1 rounded-xl border border-slate-700/60 bg-slate-950/70 px-4 py-3.5 text-sm text-slate-100 placeholder-slate-400 outline-none transition focus:border-cyan-400/70 focus:ring-2 focus:ring-cyan-500/30 disabled:opacity-60 sm:text-base"
            />
            <button
              type="submit"
              disabled={chargement}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-500 to-cyan-500 px-7 py-3.5 text-sm font-semibold text-white shadow-lg shadow-blue-500/20 transition duration-200 hover:from-blue-400 hover:to-cyan-400 hover:shadow-[0_0_24px_rgba(34,211,238,0.45)] focus:outline-none focus:ring-2 focus:ring-cyan-400/60 disabled:cursor-not-allowed disabled:opacity-60 sm:text-base"
            >
              {chargement ? "Analyse..." : "Analyser"}
            </button>
          </form>
        </section>

        {/* Progression simulée en 3 étapes + spinner à 3 points pendant l'analyse */}
        {chargement && (
          <section className="animate-fade-in-up mt-6 rounded-2xl border border-cyan-500/30 bg-slate-900/65 p-6 shadow-2xl backdrop-blur-xl">
            <div className="mb-5 flex items-center gap-3">
              <div className="flex items-center gap-1.5" aria-hidden="true">
                <span
                  className="genius-dot h-2.5 w-2.5 rounded-full bg-blue-400"
                  style={{ animationDelay: "0ms" }}
                />
                <span
                  className="genius-dot h-2.5 w-2.5 rounded-full bg-cyan-400"
                  style={{ animationDelay: "180ms" }}
                />
                <span
                  className="genius-dot h-2.5 w-2.5 rounded-full bg-blue-300"
                  style={{ animationDelay: "360ms" }}
                />
              </div>
              <span className="text-sm font-medium text-cyan-200">
                L&apos;agent explore le dépôt...
              </span>
            </div>

            <ol className="space-y-2.5 text-sm">
              {ETAPES_ANALYSE.map((label, idx) => {
                const terminee = idx < etapeAnalyse;
                const enCours = idx === etapeAnalyse;

                return (
                  <li
                    key={label}
                    className={`flex items-center gap-3 rounded-xl border px-3.5 py-2.5 transition-all duration-300 ${
                      terminee
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                        : enCours
                          ? "border-cyan-500/40 bg-cyan-500/10 text-cyan-200"
                          : "border-slate-800 bg-slate-950/40 text-slate-500"
                    }`}
                  >
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full">
                      {terminee ? (
                        <IconeCheck className="h-4 w-4 text-emerald-400" />
                      ) : enCours ? (
                        <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-cyan-400" />
                      ) : (
                        <span className="h-2 w-2 rounded-full bg-slate-600" />
                      )}
                    </span>
                    <span>{label}</span>
                  </li>
                );
              })}
            </ol>
          </section>
        )}

        {/* Message d'erreur */}
        {erreur && (
          <div
            role="alert"
            className="animate-fade-in-up mt-6 rounded-2xl border border-red-500/40 bg-red-950/60 px-5 py-4 text-sm text-red-200 shadow-xl backdrop-blur-md"
          >
            <strong className="font-semibold text-red-300">Erreur :</strong>{" "}
            {erreur}
          </div>
        )}

        {/* 3. Zone de réponse */}
        {reponse !== null && (
          <section className="animate-fade-in-up mt-6 space-y-3">
            {/* Résumé métrique et outil utilisé au-dessus de la réponse */}
            <div className="flex flex-wrap items-center gap-2 px-1 text-xs font-medium text-slate-400">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700/60 bg-slate-900/60 px-3 py-1 backdrop-blur-md">
                <span className="h-1.5 w-1.5 rounded-full bg-cyan-400" />
                {nbExtraits} extrait{nbExtraits > 1 ? "s" : ""} analysé
                {nbExtraits > 1 ? "s" : ""} · {nbSourcesCitees} source
                {nbSourcesCitees > 1 ? "s" : ""} citée
                {nbSourcesCitees > 1 ? "s" : ""}
              </span>
              {outilUtilise && (() => {
                const styleOutil =
                  STYLES_OUTILS[outilUtilise] ?? STYLES_OUTILS.chercher_code;
                return (
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[11px] font-medium backdrop-blur-md ${styleOutil.badge}`}
                  >
                    <IconeOutil
                      className={`h-3.5 w-3.5 shrink-0 ${styleOutil.icone}`}
                    />
                    <span>Outil : {outilUtilise}</span>
                  </span>
                );
              })()}
            </div>

            {/* Card « Réponse de l'agent » */}
            <article
              className={`rounded-2xl border bg-slate-900/65 p-6 shadow-2xl backdrop-blur-xl sm:p-7 ${
                outilUtilise === "analyser_erreur"
                  ? "border-red-500/30"
                  : "border-slate-700/50"
              }`}
            >
              <div className="mb-5 flex items-center gap-3 border-b border-slate-700/50 pb-4">
                <div
                  className={`flex h-9 w-9 items-center justify-center rounded-xl border ${
                    outilUtilise === "analyser_erreur"
                      ? "border-red-500/40 bg-red-500/15 text-orange-300"
                      : "border-blue-500/30 bg-blue-500/15 text-blue-400"
                  }`}
                >
                  {outilUtilise === "analyser_erreur" ? (
                    <IconeAlerte className="h-5 w-5" />
                  ) : (
                    <IconeGenius className="h-5 w-5" />
                  )}
                </div>
                <h2 className="text-base font-semibold text-slate-100">
                  Réponse de l&apos;agent
                </h2>
              </div>

              <ReponseFormatee texte={reponse} />

              {/* Section « Sources » avec apparition progressive (stagger 100ms) */}
              {sources.length > 0 && (
                <div className="mt-7 border-t border-slate-700/50 pt-5">
                  <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Sources
                  </h3>
                  <div className="flex flex-wrap gap-2.5">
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
                          style={{ animationDelay: `${index * 100}ms` }}
                          className={`animate-fade-in-up inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 font-mono text-xs transition duration-200 hover:scale-105 hover:border-blue-400 ${
                            estActive
                              ? "border-blue-400 bg-blue-500/25 text-cyan-200 shadow-lg shadow-blue-500/20"
                              : "border-slate-700/70 bg-slate-950/60 text-blue-300 hover:bg-slate-800/80"
                          }`}
                        >
                          <IconeFichier className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </article>
          </section>
        )}

        {/* 5. Footer discret avec légende des outils de l'agent */}
        <footer className="mt-auto space-y-1.5 pt-12 text-center text-xs text-slate-500">
          <p>GENIUS AI — Hackathon Agents IA ISI 2026</p>
          <p className="font-mono text-[11px] text-slate-500/90">
            {OUTILS_AGENT.map((outil, index) => (
              <span key={outil}>
                {index > 0 && <span className="mx-1.5 text-slate-600">·</span>}
                <span className={outilUtilise === outil ? "text-cyan-400" : undefined}>
                  {outil}
                </span>
              </span>
            ))}
          </p>
        </footer>
      </div>

      {/* 4. Panneau latéral (slide-in depuis la droite) pour inspecter le fichier source */}
      {sourceActive && (
        <div className="fixed inset-0 z-50 flex justify-end">
          {/* Fond semi-transparent permettant de fermer le panneau au clic */}
          <div
            onClick={fermerPanneau}
            aria-hidden="true"
            className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm transition-opacity duration-300"
          />

          <aside
            role="dialog"
            aria-label={`Aperçu de ${sourceActive.file}`}
            className="animate-slide-in-right relative z-10 flex h-full w-full max-w-2xl flex-col border-l border-slate-700/60 bg-slate-950/95 shadow-2xl backdrop-blur-xl"
          >
            <div className="flex items-center justify-between gap-4 border-b border-slate-800 px-5 py-4">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cyan-500/30 bg-cyan-500/10 text-cyan-300">
                  <IconeFichier className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="truncate font-mono text-sm font-semibold text-blue-300">
                    {sourceActive.file}
                  </p>
                  <p className="text-xs text-slate-400">
                    Lignes {sourceActive.start_line}–{sourceActive.end_line} surlignées
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={fermerPanneau}
                className="shrink-0 rounded-xl border border-slate-700/70 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:bg-slate-800 hover:text-white"
              >
                Fermer
              </button>
            </div>

            <div className="flex-1 overflow-auto p-4 font-mono text-xs leading-6">
              {chargementFichier && (
                <div className="flex items-center gap-3 p-2 text-cyan-300">
                  <div className="flex items-center gap-1" aria-hidden="true">
                    <span
                      className="genius-dot h-2 w-2 rounded-full bg-blue-400"
                      style={{ animationDelay: "0ms" }}
                    />
                    <span
                      className="genius-dot h-2 w-2 rounded-full bg-cyan-400"
                      style={{ animationDelay: "180ms" }}
                    />
                    <span
                      className="genius-dot h-2 w-2 rounded-full bg-blue-300"
                      style={{ animationDelay: "360ms" }}
                    />
                  </div>
                  <span>Chargement du fichier...</span>
                </div>
              )}

              {erreurFichier && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-500/40 bg-red-950/60 px-4 py-3 text-red-200"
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
                          className={`flex rounded-sm px-2 transition-colors duration-300 ${
                            estSurlignee
                              ? "border-l-2 border-cyan-400 bg-blue-500/20 hover:bg-blue-500/30"
                              : "border-l-2 border-transparent hover:bg-slate-900/70"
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
        </div>
      )}
    </div>
  );
}
