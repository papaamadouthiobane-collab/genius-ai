"use client";

import { Inter } from "next/font/google";
import { FormEvent, MouseEvent as ReactMouseEvent, ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { ConfirmDeleteDialog } from "./_components/ConfirmDeleteDialog";
import { NotificationState, NotificationType, ToastNotification } from "./_components/ToastNotification";
import { ProjectResultsTabs } from "./_components/ProjectResultsTabs";
import type {
  DepotInfo,
  MessageConversation,
  OngletId,
  PersistedAnalysis,
  PersistedJob,
  RepoStateResponse,
  Source,
  StatutTraitement,
  TreeResponse,
} from "./_lib/projectAnalysis";

// Police Inter chargée via next/font/google (fallback system-ui automatique)
const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

// URL de base de l'API FastAPI locale
const API_URL = "http://localhost:8000";

// Clés légères de navigation et préférences d'affichage dans localStorage
// (les projets, fichiers, analyses et conversations sont persistés côté serveur en SQLite)
const STORAGE_ACTIVE_REPO = "genius_ai_active_repo_v1";
const STORAGE_ACTIVE_TAB = "genius_ai_active_tab_v1";
const STORAGE_SHOW_RESULTS = "genius_ai_show_results_v1";
const STORAGE_SIDEBAR_REPLIEE = "genius_ai_sidebar_repliee_v1";
const STORAGE_THEME = "genius_ai_theme_v1";
const STORAGE_DEPOTS = "genius_ai_depots_v1";
const STORAGE_HISTORIQUES = "genius_ai_historiques_v1";
const LEGACY_STORAGE_DEPOTS_KEYS = ["depots", STORAGE_DEPOTS];
const LEGACY_STORAGE_HISTORIQUES_KEYS = ["historiques", STORAGE_HISTORIQUES];

// Entrée de secours garantissant que test1 reste toujours visible dans la sidebar
function creerDepotTest1Fallback(): DepotInfo {
  return {
    repo_id: "test1",
    nom: "demo-repo (test1)",
    nb_fichiers: 0,
    nb_chunks: 0,
    date: "",
    index_status: "missing_files",
    consistency: {
      ok: false,
      files_exist: false,
      tree_exist: false,
      index_dir_exist: false,
      warnings: ["Le dépôt test1 est absent ou inaccessible sur le serveur."],
    },
  };
}

// Vérifie si un dépôt présente une erreur de consistance (fichiers/index manquants ou échec)
function aErreurConsistanceDepot(depot: DepotInfo): boolean {
  return (
    (depot.consistency !== undefined && !depot.consistency.ok) ||
    depot.index_status === "missing_files" ||
    depot.index_status === "failed"
  );
}

// Message explicite affiché sur la carte d'un dépôt en erreur de consistance
function obtenirMessageConsistanceDepot(depot: DepotInfo): string {
  if (depot.consistency?.warnings && depot.consistency.warnings.length > 0) {
    return depot.consistency.warnings.join(" ");
  }
  if (depot.index_error) return depot.index_error;
  if (depot.index_status === "missing_files") {
    return "Fichiers du dépôt introuvables sur le serveur.";
  }
  return "Index manquant ou en erreur.";
}

// Lit les métadonnées des dépôts présentes dans localStorage
function lireDepotsLocalStorage(): DepotInfo[] {
  try {
    for (const key of [STORAGE_DEPOTS, "depots"]) {
      const brut = localStorage.getItem(key);
      if (!brut) continue;
      const parsed: unknown = JSON.parse(brut);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item): item is DepotInfo =>
            Boolean(item) &&
            typeof item === "object" &&
            typeof (item as DepotInfo).repo_id === "string"
        );
      }
    }
  } catch {
    // Ignore un JSON invalide
  }
  return [];
}

// Écrit les métadonnées des dépôts dans localStorage (jamais d'archive ZIP)
function ecrireDepotsLocalStorage(liste: DepotInfo[]): void {
  try {
    const serialized = JSON.stringify(liste);
    localStorage.setItem(STORAGE_DEPOTS, serialized);
    if (localStorage.getItem("depots") !== null) {
      localStorage.setItem("depots", serialized);
    }
  } catch {
    // Ignore si quota localStorage dépassé
  }
}

// Fusionne les dépôts du backend (source de vérité) avec localStorage :
// - supprime de localStorage tout dépôt absent du backend ;
// - ajoute dans localStorage tout dépôt backend manquant ;
// - garantit que test1 reste toujours visible.
function synchroniserLocalStorageAvecServeur(projetsServeur: DepotInfo[]): DepotInfo[] {
  const idsBackend = new Set(projetsServeur.map((p) => p.repo_id));
  const mapServeur = new Map(projetsServeur.map((p) => [p.repo_id, p]));
  const locaux = lireDepotsLocalStorage();

  const fusionnes: DepotInfo[] = [];
  const ajoutes = new Set<string>();

  // 1. Reprend les dépôts du backend dans leur ordre officiel
  for (const serveurDepot of projetsServeur) {
    fusionnes.push(serveurDepot);
    ajoutes.add(serveurDepot.repo_id);
  }

  // 2. Ignore les dépôts locaux qui n'existent plus côté backend (supprimés de localStorage)
  for (const localDepot of locaux) {
    const serveurDepot = mapServeur.get(localDepot.repo_id);
    if (serveurDepot && !ajoutes.has(serveurDepot.repo_id)) {
      fusionnes.push(serveurDepot);
      ajoutes.add(serveurDepot.repo_id);
    }
  }

  // 3. Garantit que test1 reste toujours visible dans la sidebar
  if (!ajoutes.has("test1")) {
    fusionnes.unshift(creerDepotTest1Fallback());
  }

  ecrireDepotsLocalStorage(fusionnes);

  // Nettoie les historiques obsolètes et l'éventuel dépôt actif inexistant dans localStorage
  try {
    for (const key of LEGACY_STORAGE_HISTORIQUES_KEYS) {
      const brut = localStorage.getItem(key);
      if (!brut) continue;
      try {
        const parsed: unknown = JSON.parse(brut);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          const nettoye: Record<string, unknown> = {};
          for (const [id, valeur] of Object.entries(parsed as Record<string, unknown>)) {
            if (idsBackend.has(id) || id === "test1") {
              nettoye[id] = valeur;
            }
          }
          localStorage.setItem(key, JSON.stringify(nettoye));
        }
      } catch {
        localStorage.removeItem(key);
      }
    }

    const actifLocal = localStorage.getItem(STORAGE_ACTIVE_REPO);
    if (actifLocal && !idsBackend.has(actifLocal) && actifLocal !== "test1") {
      localStorage.removeItem(STORAGE_ACTIVE_REPO);
    }
  } catch {
    // Ignore les erreurs localStorage
  }

  return fusionnes;
}

// Retire un dépôt supprimé de toutes les clés localStorage (depots + historiques + dépôt actif)
function supprimerDepotLocalStorage(idDepot: string): void {
  try {
    for (const key of LEGACY_STORAGE_DEPOTS_KEYS) {
      const brut = localStorage.getItem(key);
      if (!brut) continue;
      try {
        const parsed: unknown = JSON.parse(brut);
        if (Array.isArray(parsed)) {
          const filtre = parsed.filter(
            (item) =>
              !(
                item &&
                typeof item === "object" &&
                (item as { repo_id?: string }).repo_id === idDepot
              )
          );
          localStorage.setItem(key, JSON.stringify(filtre));
        }
      } catch {
        localStorage.removeItem(key);
      }
    }

    for (const key of LEGACY_STORAGE_HISTORIQUES_KEYS) {
      const brut = localStorage.getItem(key);
      if (!brut) continue;
      try {
        const parsed: unknown = JSON.parse(brut);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          const copie = { ...(parsed as Record<string, unknown>) };
          delete copie[idDepot];
          localStorage.setItem(key, JSON.stringify(copie));
        }
      } catch {
        localStorage.removeItem(key);
      }
    }

    if (localStorage.getItem(STORAGE_ACTIVE_REPO) === idDepot) {
      localStorage.removeItem(STORAGE_ACTIVE_REPO);
    }
  } catch {
    // Ignore les erreurs localStorage
  }
}

const VALID_TABS: OngletId[] = [
  "overview",
  "explorer",
  "analysis",
  "impact",
  "tests",
  "assistant",
];

type ThemeMode = "dark" | "light";

// Durée d'affichage du toast d'annulation après la suppression d'un traitement
const DUREE_ANNULATION_MS = 6000;

// Étapes affichées pendant l'upload et l'indexation d'un ZIP
const ETAPES_UPLOAD = ["Envoi", "Extraction", "Indexation", "Prêt"];

// Formate une date ISO pour l'affichage compact dans la sidebar
function formaterDateCourte(isoDate?: string): string {
  const date = isoDate ? new Date(isoDate) : new Date();
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

// Formate l'heure locale (HH:mm) d'une date ISO
function formaterHeure(isoDate?: string): string {
  const date = isoDate ? new Date(isoDate) : new Date();
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

// Formate une date et heure complètes pour les détails d'un résultat rouvert
function formaterDateComplete(isoDate?: string): string {
  const date = isoDate ? new Date(isoDate) : new Date();
  if (Number.isNaN(date.getTime())) return "—";
  return `${formaterDateCourte(isoDate)} à ${formaterHeure(isoDate)}`;
}

// Normalise un texte pour la recherche insensible à la casse et aux accents
function normaliserTexte(valeur: string): string {
  return valeur
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

// Génère un titre court et lisible à partir d'une question utilisateur
function genererTitreTraitement(question: string): string {
  const propre = question.replace(/\s+/g, " ").trim();
  if (!propre) return "Analyse sans titre";
  return propre.length > 64 ? `${propre.slice(0, 61).trimEnd()}…` : propre;
}

// Formate un nombre de traitements en français
function formaterNbTraitements(count: number): string {
  return `${count} traitement${count > 1 ? "s" : ""}`;
}

// Génère un nom de fichier d'export horodaté (appelé uniquement depuis un événement utilisateur)
function genererNomExport(prefixe: string): string {
  return `${prefixe}-${Date.now()}.txt`;
}

// Retourne la clé et le libellé de regroupement par date calendaire locale
function obtenirGroupeDate(isoDate?: string): { cle: string; label: string; ordre: number } {
  const date = isoDate ? new Date(isoDate) : new Date();
  if (Number.isNaN(date.getTime())) {
    return { cle: "inconnue", label: "Date inconnue", ordre: 0 };
  }

  const jourDebut = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const aujourdhui = new Date();
  const aujourdhuiDebut = new Date(
    aujourdhui.getFullYear(),
    aujourdhui.getMonth(),
    aujourdhui.getDate()
  );
  const diffJours = Math.round(
    (aujourdhuiDebut.getTime() - jourDebut.getTime()) / (1000 * 60 * 60 * 24)
  );

  const cle = `${jourDebut.getFullYear()}-${String(jourDebut.getMonth() + 1).padStart(2, "0")}-${String(
    jourDebut.getDate()
  ).padStart(2, "0")}`;

  if (diffJours === 0) {
    return { cle, label: "Aujourd'hui", ordre: jourDebut.getTime() };
  }
  if (diffJours === 1) {
    return { cle, label: "Hier", ordre: jourDebut.getTime() };
  }

  const label = jourDebut.toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    year: jourDebut.getFullYear() !== aujourdhui.getFullYear() ? "numeric" : undefined,
  });

  return {
    cle,
    label: label.charAt(0).toUpperCase() + label.slice(1),
    ordre: jourDebut.getTime(),
  };
}

// Styles visuels (texte explicite + couleurs + indicateur) pour chaque statut
const STYLES_STATUTS: Record<
  StatutTraitement,
  {
    label: string;
    badge: string;
    dot: string;
  }
> = {
  reussi: {
    label: "Réussi",
    badge: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
    dot: "bg-emerald-400",
  },
  en_cours: {
    label: "En cours",
    badge: "border-cyan-500/40 bg-cyan-500/15 text-cyan-200",
    dot: "bg-cyan-400 animate-pulse",
  },
  echoue: {
    label: "Échoué",
    badge: "border-red-500/45 bg-red-500/15 text-red-300",
    dot: "bg-red-400",
  },
};

// Représente une demande de confirmation de suppression affichée dans <dialog>
type ModalSuppressionState =
  | {
      type: "vider_historique";
      repoId: string;
      repoNom: string;
      nbTraitements: number;
    }
  | {
      type: "tout_effacer";
      nbDepots: number;
      nbTraitements: number;
    }
  | {
      type: "supprimer_depot";
      depot: DepotInfo;
      nbTraitements: number;
    };

// Retourne le statut d'un message (compatibilité avec les anciens enregistrements)
function obtenirStatutTraitement(msg: MessageConversation): StatutTraitement {
  if (msg.statut === "en_cours" || msg.statut === "echoue" || msg.statut === "reussi") {
    return msg.statut;
  }
  return msg.erreur ? "echoue" : "reussi";
}

// Regroupe une liste de traitements par date (les plus récents en premier)
function regrouperTraitementsParDate(
  liste: MessageConversation[]
): Array<{ cle: string; label: string; items: MessageConversation[] }> {
  const tries = [...liste].sort((a, b) => {
    const ta = new Date(a.date).getTime();
    const tb = new Date(b.date).getTime();
    return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta);
  });

  const groupes = new Map<
    string,
    { cle: string; label: string; ordre: number; items: MessageConversation[] }
  >();

  for (const item of tries) {
    const { cle, label, ordre } = obtenirGroupeDate(item.date);
    const existant = groupes.get(cle);
    if (existant) {
      existant.items.push(item);
    } else {
      groupes.set(cle, { cle, label, ordre, items: [item] });
    }
  }

  return Array.from(groupes.values()).sort((a, b) => b.ordre - a.ordre);
}

// Styles visuels complets (badge, carte, titre, icône) selon l'outil utilisé par l'agent
const STYLES_OUTILS: Record<
  string,
  {
    titre: string;
    titreCouleur: string;
    carte: string;
    badge: string;
    icone: string;
    iconeBox: string;
    etapeBadge: string;
  }
> = {
  enqueteur: {
    titre: "Enquête vérifiée",
    titreCouleur: "text-cyan-300",
    carte: "border-cyan-500/40 border-l-4 border-l-cyan-400 bg-slate-900/80",
    badge: "border-cyan-500/45 bg-cyan-500/15 text-cyan-200",
    icone: "text-cyan-300",
    iconeBox: "border-cyan-500/40 bg-cyan-500/15 text-cyan-300",
    etapeBadge: "border-cyan-500/40 bg-cyan-500/15 text-cyan-200",
  },
  chercher_code: {
    titre: "Réponse de l'agent",
    titreCouleur: "text-cyan-400",
    carte: "border-slate-700/60 border-l-4 border-l-cyan-400 bg-slate-900/80",
    badge: "border-cyan-500/40 bg-cyan-500/15 text-cyan-200",
    icone: "text-cyan-400",
    iconeBox: "border-cyan-500/35 bg-cyan-500/15 text-cyan-400",
    etapeBadge: "border-cyan-500/40 bg-cyan-500/15 text-cyan-300",
  },
  analyser_impact: {
    titre: "Analyse d'impact",
    titreCouleur: "text-blue-400",
    carte: "border-slate-700/60 border-l-4 border-l-blue-400 bg-slate-900/80",
    badge: "border-blue-500/40 bg-blue-500/15 text-blue-200",
    icone: "text-blue-400",
    iconeBox: "border-blue-500/35 bg-blue-500/15 text-blue-400",
    etapeBadge: "border-blue-500/40 bg-blue-500/15 text-blue-300",
  },
  analyser_erreur: {
    titre: "Diagnostic d'erreur",
    titreCouleur: "text-red-400",
    carte: "border-red-500/40 border-l-4 border-l-red-500 bg-red-950/30",
    badge: "border-red-500/40 bg-red-500/15 text-red-300",
    icone: "text-red-400",
    iconeBox: "border-red-500/40 bg-red-500/15 text-red-400",
    etapeBadge: "border-red-500/40 bg-red-500/15 text-red-300",
  },
  suggerer_tests: {
    titre: "Plan de tests",
    titreCouleur: "text-emerald-400",
    carte: "border-slate-700/60 border-l-4 border-l-emerald-400 bg-slate-900/80",
    badge: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
    icone: "text-emerald-400",
    iconeBox: "border-emerald-500/35 bg-emerald-500/15 text-emerald-400",
    etapeBadge: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
  },
  expliquer_fonction: {
    titre: "Explication de fonction",
    titreCouleur: "text-violet-400",
    carte: "border-slate-700/60 border-l-4 border-l-violet-400 bg-slate-900/80",
    badge: "border-violet-500/40 bg-violet-500/15 text-violet-300",
    icone: "text-violet-400",
    iconeBox: "border-violet-500/35 bg-violet-500/15 text-violet-400",
    etapeBadge: "border-violet-500/40 bg-violet-500/15 text-violet-300",
  },
  analyser_qualite: {
    titre: "Analyse de qualité",
    titreCouleur: "text-orange-400",
    carte: "border-slate-700/60 border-l-4 border-l-orange-400 bg-slate-900/80",
    badge: "border-orange-500/40 bg-orange-500/15 text-orange-300",
    icone: "text-orange-400",
    iconeBox: "border-orange-500/35 bg-orange-500/15 text-orange-400",
    etapeBadge: "border-orange-500/40 bg-orange-500/15 text-orange-300",
  },
};

// Représente la réponse JSON de POST /repo/upload
interface UploadResponse {
  repo_id: string;
  nb_fichiers: number;
  nb_chunks: number;
  project?: DepotInfo;
  job_id?: string;
}

// Rend le texte en ligne avec gestion du gras (**...**) et du code (`...`)
function rendreTexteEnLigne(texte: string, clePrefix: string): ReactNode[] {
  const tokens = texte.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((token, idx) => {
    if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      return (
        <strong key={`${clePrefix}-b-${idx}`} className="font-semibold text-slate-100">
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

// Normalise un bloc de code (gère aussi les \n littéraux parfois renvoyés par le LLM)
function nettoyerBlocCode(interieur: string): { langage: string; code: string } {
  let texte = interieur;
  if (!texte.includes("\n") && texte.includes("\\n")) {
    texte = texte.replace(/\\n/g, "\n").replace(/\\t/g, "  ").replace(/\\"/g, '"');
  }

  const premiereLigneFin = texte.indexOf("\n");
  const premiereLigne =
    premiereLigneFin !== -1 ? texte.slice(0, premiereLigneFin).trim() : "";
  const estLangage = /^[a-zA-Z0-9_+-]{1,20}$/.test(premiereLigne);

  if (premiereLigneFin !== -1 && estLangage) {
    return {
      langage: premiereLigne,
      code: texte.slice(premiereLigneFin + 1).replace(/\n$/, ""),
    };
  }

  return {
    langage: "",
    code: texte.replace(/^\n/, "").replace(/\n$/, ""),
  };
}

// Découpe une ligne Markdown de tableau "| a | b |" en ignorant les "|" dans les backticks
function splitLigneTableau(ligne: string): string[] | null {
  const trim = ligne.trim();
  if (!trim.startsWith("|")) return null;

  const cellules: string[] = [];
  let courant = "";
  let dansBackticks = false;

  for (let i = 1; i < trim.length; i++) {
    const ch = trim[i];
    if (ch === "`") {
      dansBackticks = !dansBackticks;
      courant += ch;
    } else if (ch === "|" && !dansBackticks) {
      cellules.push(courant.trim());
      courant = "";
    } else {
      courant += ch;
    }
  }

  if (courant.trim() !== "") {
    cellules.push(courant.trim());
  }

  return cellules.length >= 2 ? cellules : null;
}

// Détecte une ligne séparatrice de tableau Markdown (ex: |---|---|---|)
function estSeparateurTableau(ligne: string): boolean {
  const cellules = splitLigneTableau(ligne);
  if (!cellules) return false;
  return cellules.every((c) => /^:?-{2,}:?$/.test(c.replace(/\s+/g, "")));
}

// Formate une réponse Markdown (titres, tableaux en cartes lisibles, blocs de code, puces, étapes)
function ReponseFormatee({
  texte,
  etapeBadgeClass,
}: {
  texte: string;
  etapeBadgeClass: string;
}) {
  // Remplace les balises <br> littérales par de vrais sauts de ligne
  const texteNormalise = texte.replace(/<br\s*\/?>/gi, "\n");
  const segments = texteNormalise.split(/(```[\s\S]*?```)/g);

  return (
    <div className="space-y-5 text-[15px] leading-7 text-slate-100">
      {segments.map((segment, segIdx) => {
        // Bloc de code délimité par triple backticks
        if (segment.startsWith("```") && segment.endsWith("```")) {
          const { langage, code } = nettoyerBlocCode(segment.slice(3, -3));

          return (
            <div
              key={`code-${segIdx}`}
              className="overflow-hidden rounded-xl border border-slate-700/70 bg-slate-950/95 shadow-inner"
            >
              {langage && (
                <div className="border-b border-slate-800 bg-slate-900/70 px-3.5 py-1.5 font-mono text-xs font-medium uppercase tracking-wider text-cyan-300/80">
                  {langage}
                </div>
              )}
              <pre className="overflow-x-auto p-4 font-mono text-xs leading-6 text-cyan-100">
                <code>{code}</code>
              </pre>
            </div>
          );
        }

        // Découpe le texte hors code en lignes pour gérer tableaux, titres, listes et paragraphes
        const lignes = segment.split(/\r?\n/);
        const blocs: ReactNode[] = [];
        let listePuces: string[] = [];
        let listeNumerotee: string[] = [];

        const viderListes = (suffixe: number) => {
          if (listePuces.length > 0) {
            blocs.push(
              <ul
                key={`ul-${segIdx}-${suffixe}`}
                className="list-disc space-y-2.5 pl-6 text-slate-100 marker:text-cyan-400"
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
                className="space-y-3 text-slate-100"
              >
                {listeNumerotee.map((item, i) => (
                  <li key={i} className="flex items-start gap-3">
                    <span
                      className={`mt-1 inline-flex h-5 min-w-[1.25rem] shrink-0 items-center justify-center rounded-md border px-1.5 font-mono text-[11px] font-semibold ${etapeBadgeClass}`}
                    >
                      {i + 1}
                    </span>
                    <span className="flex-1">
                      {rendreTexteEnLigne(item, `ol-${segIdx}-${suffixe}-${i}`)}
                    </span>
                  </li>
                ))}
              </ol>
            );
            listeNumerotee = [];
          }
        };

        for (let idx = 0; idx < lignes.length; idx++) {
          const trim = lignes[idx].trim();
          if (!trim) {
            viderListes(idx);
            continue;
          }

          // Détection d'un tableau Markdown (en-tête + séparateur |---|)
          if (
            trim.startsWith("|") &&
            idx + 1 < lignes.length &&
            estSeparateurTableau(lignes[idx + 1])
          ) {
            viderListes(idx);
            const entetes = splitLigneTableau(trim) ?? [];
            const lignesTableau: string[][] = [];
            let j = idx + 2;

            while (j < lignes.length) {
              const ligneTab = lignes[j].trim();
              if (!ligneTab) break;
              const parsed = splitLigneTableau(ligneTab);
              if (parsed) {
                lignesTableau.push(parsed);
                j++;
              } else if (lignesTableau.length > 0 && !ligneTab.startsWith("#")) {
                // Rattache une ligne de continuation à la dernière cellule
                const derniere = lignesTableau[lignesTableau.length - 1];
                derniere[derniere.length - 1] += `\n${ligneTab}`;
                j++;
              } else {
                break;
              }
            }

            blocs.push(
              <div key={`tbl-${segIdx}-${idx}`} className="space-y-3.5">
                {lignesTableau.map((cellules, rowIdx) => {
                  const titreLigne = cellules[0] ?? "";
                  const aColonneLignes =
                    entetes[1]?.toLowerCase().includes("ligne") && cellules[1];
                  const indexDebutDetails = aColonneLignes ? 2 : 1;

                  return (
                    <div
                      key={`row-${rowIdx}`}
                      className="rounded-xl border border-slate-700/70 bg-slate-950/60 p-4 shadow-sm"
                    >
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                        <span className="font-mono text-sm font-semibold text-cyan-300">
                          {rendreTexteEnLigne(titreLigne, `tbl-t-${segIdx}-${idx}-${rowIdx}`)}
                        </span>
                        {aColonneLignes && (
                          <span className="rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-xs text-slate-300">
                            Lignes {cellules[1]}
                          </span>
                        )}
                      </div>

                      <div className="space-y-3">
                        {cellules.slice(indexDebutDetails).map((cellule, colOffset) => {
                          const colIdx = indexDebutDetails + colOffset;
                          const labelCol = entetes[colIdx] || `Détail ${colOffset + 1}`;
                          if (!cellule) return null;

                          const sousLignes = cellule
                            .split("\n")
                            .map((l) => l.trim())
                            .filter(Boolean);

                          return (
                            <div key={`col-${colIdx}`} className="space-y-1.5">
                              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                                {labelCol}
                              </p>
                              <div className="space-y-1.5 text-[14px] leading-6 text-slate-100">
                                {sousLignes.map((sl, slIdx) => {
                                  const matchSousPuce = sl.match(/^[-*]\s+(.*)$/);
                                  if (matchSousPuce) {
                                    return (
                                      <div key={slIdx} className="flex items-start gap-2 pl-2">
                                        <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-400" />
                                        <span>
                                          {rendreTexteEnLigne(
                                            matchSousPuce[1],
                                            `tbl-c-${segIdx}-${idx}-${rowIdx}-${colIdx}-${slIdx}`
                                          )}
                                        </span>
                                      </div>
                                    );
                                  }
                                  return (
                                    <p key={slIdx}>
                                      {rendreTexteEnLigne(
                                        sl,
                                        `tbl-p-${segIdx}-${idx}-${rowIdx}-${colIdx}-${slIdx}`
                                      )}
                                    </p>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            );

            idx = j - 1;
            continue;
          }

          // Ignore les lignes orphelines qui ne sont qu'un "|" isolé
          if (trim === "|") {
            viderListes(idx);
            continue;
          }

          const matchTitre = trim.match(/^#{1,3}\s+(.*)$/);
          if (matchTitre) {
            viderListes(idx);
            blocs.push(
              <h3
                key={`h-${segIdx}-${idx}`}
                className="pt-2 text-[18px] font-bold leading-snug text-slate-100"
              >
                {rendreTexteEnLigne(matchTitre[1], `h-${segIdx}-${idx}`)}
              </h3>
            );
            continue;
          }

          const matchTitreGras = trim.match(/^\*\*([^*]+)\*\*$/);
          if (matchTitreGras) {
            viderListes(idx);
            blocs.push(
              <h3
                key={`hb-${segIdx}-${idx}`}
                className="pt-2 text-[18px] font-bold leading-snug text-slate-100"
              >
                {matchTitreGras[1]}
              </h3>
            );
            continue;
          }

          const matchPuce = trim.match(/^[-*]\s+(.*)$/);
          if (matchPuce) {
            if (listeNumerotee.length > 0) viderListes(idx);
            listePuces.push(matchPuce[1]);
            continue;
          }

          const matchNum = trim.match(/^\d+\.\s+(.*)$/);
          if (matchNum) {
            if (listePuces.length > 0) viderListes(idx);
            listeNumerotee.push(matchNum[1]);
            continue;
          }

          viderListes(idx);
          blocs.push(
            <p key={`p-${segIdx}-${idx}`}>
              {rendreTexteEnLigne(trim, `p-${segIdx}-${idx}`)}
            </p>
          );
        }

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

// Icône SVG presse-papiers pour le bouton copier
function IconeCopier({ className = "h-4 w-4" }: { className?: string }) {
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
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

// Icône SVG téléchargement pour l'export .txt
function IconeTelecharger({ className = "h-4 w-4" }: { className?: string }) {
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
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  );
}

// Icône SVG menu pour ouvrir la sidebar sur mobile
function IconeMenu({ className = "h-4 w-4" }: { className?: string }) {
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
      <line x1="3" y1="6" x2="21" y2="6" />
      <line x1="3" y1="12" x2="21" y2="12" />
      <line x1="3" y1="18" x2="21" y2="18" />
    </svg>
  );
}

// Icône SVG plus
function IconePlus({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  );
}

// Icône SVG dossier pour la sidebar des dépôts
function IconeDossier({ className = "h-4 w-4" }: { className?: string }) {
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
      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
    </svg>
  );
}

// Icône SVG crayon pour renommer un dépôt
function IconeCrayon({ className = "h-3.5 w-3.5" }: { className?: string }) {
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
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

// Icône SVG corbeille pour supprimer un dépôt ou un échange
function IconeTrash({ className = "h-3.5 w-3.5" }: { className?: string }) {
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
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
      <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
    </svg>
  );
}

// Icône SVG horloge pour le volet d'historique
function IconeHistorique({ className = "h-4 w-4" }: { className?: string }) {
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
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

// Icône SVG panneau latéral (replier / déplier)
function IconePanneau({ className = "h-4 w-4" }: { className?: string }) {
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
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <line x1="9" y1="3" x2="9" y2="21" />
    </svg>
  );
}

// Icône SVG loupe pour les champs de recherche
function IconeRecherche({ className = "h-3.5 w-3.5" }: { className?: string }) {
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
      <circle cx="11" cy="11" r="8" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
  );
}

// Icône SVG croix cerclée pour le statut échoué
function IconeErreurRond({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="10" />
      <line x1="15" y1="9" x2="9" y2="15" />
      <line x1="9" y1="9" x2="15" y2="15" />
    </svg>
  );
}

// Icône SVG soleil pour passer en mode clair
function IconeSoleil({ className = "h-4 w-4" }: { className?: string }) {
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
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2" />
      <path d="M12 20v2" />
      <path d="m4.93 4.93 1.41 1.41" />
      <path d="m17.66 17.66 1.41 1.41" />
      <path d="M2 12h2" />
      <path d="M20 12h2" />
      <path d="m6.34 17.66-1.41 1.41" />
      <path d="m19.07 4.93-1.41 1.41" />
    </svg>
  );
}

// Icône SVG lune pour passer en mode sombre
function IconeLune({ className = "h-4 w-4" }: { className?: string }) {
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
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
    </svg>
  );
}

export default function Home() {
  const inputZipRef = useRef<HTMLInputElement>(null);
  const finConversationRef = useRef<HTMLDivElement>(null);
  const ligneSurligneeRef = useRef<HTMLDivElement>(null);
  const triggerSuppressionRef = useRef<HTMLElement | null>(null);
  const notificationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chatPollTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const dernierSupprimeRef = useRef<{
    repoId: string;
    message: MessageConversation;
    index: number;
    etaitSelectionne: boolean;
  } | null>(null);
  const notificationSeqRef = useRef(0);

  const [repoId, setRepoId] = useState("");
  const [depots, setDepots] = useState<DepotInfo[]>([]);
  const [historiques, setHistoriques] = useState<Record<string, MessageConversation[]>>({});
  const [analysesParDepot, setAnalysesParDepot] = useState<Record<string, PersistedAnalysis[]>>({});
  const [activeJobsParDepot, setActiveJobsParDepot] = useState<Record<string, PersistedJob[]>>({});
  const [ongletActif, setOngletActif] = useState<OngletId>("overview");
  const [restaurationEnCours, setRestaurationEnCours] = useState(true);
  const [erreurRestauration, setErreurRestauration] = useState<string | null>(null);
  const [stockageCharge, setStockageCharge] = useState(false);
  const [sidebarOuverteMobile, setSidebarOuverteMobile] = useState(false);
  const [sidebarRepliee, setSidebarRepliee] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>("dark");
  const [ongletSidebar, setOngletSidebar] = useState<"historique" | "depots">("historique");
  const [filtreDepots, setFiltreDepots] = useState("");
  const [filtreHistorique, setFiltreHistorique] = useState("");
  const [filtreArbre, setFiltreArbre] = useState("");
  const [depotEnRenommage, setDepotEnRenommage] = useState<string | null>(null);
  const [nouveauNomDepot, setNouveauNomDepot] = useState("");
  const [traitementSelectionneId, setTraitementSelectionneId] = useState<string | null>(null);
  const [modalSuppression, setModalSuppression] = useState<ModalSuppressionState | null>(null);
  const [notification, setNotification] = useState<NotificationState | null>(null);

  const afficherNotification = useCallback(
    (
      type: NotificationType,
      message: string,
      options?: { actionLabel?: string; onAction?: () => void; durationMs?: number }
    ) => {
      if (notificationTimerRef.current) {
        clearTimeout(notificationTimerRef.current);
        notificationTimerRef.current = null;
      }

      notificationSeqRef.current += 1;
      const durationMs = options?.durationMs ?? 4500;
      setNotification({
        id: notificationSeqRef.current,
        type,
        message,
        actionLabel: options?.actionLabel,
        onAction: options?.onAction,
        durationMs,
      });

      notificationTimerRef.current = setTimeout(() => {
        setNotification(null);
        notificationTimerRef.current = null;
      }, durationMs);
    },
    []
  );

  const fermerNotification = useCallback(() => {
    if (notificationTimerRef.current) {
      clearTimeout(notificationTimerRef.current);
      notificationTimerRef.current = null;
    }
    setNotification(null);
  }, []);

  useEffect(() => {
    const timers = chatPollTimersRef.current;
    return () => {
      if (notificationTimerRef.current) {
        clearTimeout(notificationTimerRef.current);
      }
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  // Ferme le tiroir mobile avec la touche Échap
  useEffect(() => {
    if (!sidebarOuverteMobile) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSidebarOuverteMobile(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sidebarOuverteMobile]);

  const [uploadEnCours, setUploadEnCours] = useState(false);
  const [etapeUpload, setEtapeUpload] = useState(0);
  const [nomArchive, setNomArchive] = useState<string | null>(null);
  const [erreurUpload, setErreurUpload] = useState<string | null>(null);
  const [projetCharge, setProjetCharge] = useState<UploadResponse | null>(null);
  const [glisserActif, setGlisserActif] = useState(false);

  // État du panneau d'arborescence et de l'espace « Résultats du projet » (6 onglets)
  const [treeOuvert, setTreeOuvert] = useState(false);
  const [treeData, setTreeData] = useState<TreeResponse | null>(null);
  const [chargementTree, setChargementTree] = useState(false);
  const [erreurTree, setErreurTree] = useState<string | null>(null);
  const [afficherResultatsProjet, setAfficherResultatsProjet] = useState(false);
  const resultatsAnchorRef = useRef<HTMLDivElement>(null);

  const [question, setQuestion] = useState("");
  const [reponse, setReponse] = useState<string | null>(null);
  const [sources, setSources] = useState<Source[]>([]);
  const [outilUtilise, setOutilUtilise] = useState<string | null>(null);
  const [copieEffectuee, setCopieEffectuee] = useState(false);
  const [idCopieActif, setIdCopieActif] = useState<string | null>(null);
  const [chargement, setChargement] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  // État du panneau latéral d'aperçu de fichier
  const [sourceActive, setSourceActive] = useState<Source | null>(null);
  const [contenuFichier, setContenuFichier] = useState("");
  const [chargementFichier, setChargementFichier] = useState(false);
  const [erreurFichier, setErreurFichier] = useState<string | null>(null);

  // Fait défiler automatiquement le panneau de code jusqu'à la première ligne surlignée
  useEffect(() => {
    if (!sourceActive || chargementFichier || erreurFichier) return;
    const raf = requestAnimationFrame(() => {
      ligneSurligneeRef.current?.scrollIntoView({
        block: "center",
        behavior: "smooth",
      });
    });
    return () => cancelAnimationFrame(raf);
  }, [sourceActive, chargementFichier, erreurFichier, contenuFichier]);

  // Recharge l'arborescence pour synchroniser nb_fichiers, nb_chunks et les 6 onglets
  const chargerArborescenceSilencieuse = async (idDepot: string) => {
    if (!idDepot) return;
    setChargementTree(true);
    setErreurTree(null);
    try {
      const res = await fetch(`${API_URL}/repo/${idDepot}/tree`);
      if (!res.ok) {
        let message = `Arborescence indisponible (${res.status}).`;
        try {
          const data = (await res.json()) as { detail?: string };
          if (data.detail) message = data.detail;
        } catch {
          // Conserve le message par défaut
        }
        setErreurTree(message);
        return;
      }
      const data = (await res.json()) as TreeResponse;
      setTreeData(data);
      setDepots((prev) =>
        prev.map((d) =>
          d.repo_id === idDepot
            ? {
                ...d,
                nb_fichiers: Array.isArray(data.files) ? data.files.length : d.nb_fichiers,
                nb_chunks: data.nb_chunks ?? d.nb_chunks,
              }
            : d
        )
      );
    } catch {
      setErreurTree("Impossible de joindre l'API pour charger l'arborescence.");
    } finally {
      setChargementTree(false);
    }
  };

  const appliquerThemeDom = useCallback((nouveauTheme: ThemeMode) => {
    const root = document.documentElement;
    root.dataset.theme = nouveauTheme;
    root.classList.toggle("dark", nouveauTheme === "dark");
    root.classList.toggle("light", nouveauTheme === "light");
  }, []);

  const handleBasculerTheme = () => {
    const actuel =
      document.documentElement.dataset.theme === "light" ? "light" : "dark";
    const suivant: ThemeMode = actuel === "dark" ? "light" : "dark";
    setTheme(suivant);
    appliquerThemeDom(suivant);
    try {
      localStorage.setItem(STORAGE_THEME, suivant);
    } catch {
      // Ignore si quota localStorage dépassé
    }
  };

  // Sauvegarde la préférence d'onglet actif (navigation légère uniquement)
  const handleChangeOnglet = useCallback((nouvelOnglet: OngletId) => {
    setOngletActif(nouvelOnglet);
    try {
      localStorage.setItem(STORAGE_ACTIVE_TAB, nouvelOnglet);
    } catch {
      // Ignore
    }
  }, []);

  // Poll un job de chat asynchrone jusqu'à sa fin réelle côté serveur (évite tout doublon après refresh)
  const suivreJobChat = useCallback(
    (jobId: string, repoCible: string, conversationId?: string) => {
      if (chatPollTimersRef.current.has(jobId)) return;

      const tick = async () => {
        try {
          const res = await fetch(`${API_URL}/jobs/${jobId}`);
          if (!res.ok) {
            throw new Error(`Impossible de suivre le traitement (${res.status}).`);
          }
          const data = (await res.json()) as { job: PersistedJob };
          const job = data.job;

          if (job.status === "pending" || job.status === "running") {
            const timer = setTimeout(() => {
              void tick();
            }, 650);
            chatPollTimersRef.current.set(jobId, timer);
            return;
          }

          chatPollTimersRef.current.delete(jobId);
          setActiveJobsParDepot((prev) => ({
            ...prev,
            [repoCible]: (prev[repoCible] ?? []).filter((j) => j.id !== jobId),
          }));

          // Recharge l'état persisté exact du projet pour synchroniser la conversation
          const stateRes = await fetch(`${API_URL}/repo/${repoCible}`);
          if (stateRes.ok) {
            const state = (await stateRes.json()) as RepoStateResponse;
            setHistoriques((prev) => ({ ...prev, [repoCible]: state.conversations }));
            const cibleConv =
              state.conversations.find((c) => c.id === conversationId) ??
              [...state.conversations].reverse().find((c) => c.statut === "reussi");
            if (cibleConv && cibleConv.statut === "reussi") {
              setReponse(cibleConv.reponse);
              setSources(cibleConv.sources ?? []);
              setOutilUtilise(cibleConv.outil ?? null);
            }
          }

          setChargement(false);
          if (job.status === "failed" || job.status === "interrupted") {
            const msg = job.error_message ?? "Le traitement a échoué ou a été interrompu.";
            setErreur(msg);
            afficherNotification("erreur", msg);
          } else {
            afficherNotification("succes", "Analyse terminée et sauvegardée sur le serveur.");
          }
        } catch (err) {
          chatPollTimersRef.current.delete(jobId);
          setChargement(false);
          const msg = err instanceof Error ? err.message : "Erreur de suivi du traitement.";
          setErreur(msg);
        }
      };

      void tick();
    },
    [afficherNotification]
  );

  // Restaure l'état complet persisté d'un projet depuis le serveur (SQLite + fichiers)
  const restaurerProjetServeur = useCallback(
    async (idDepot: string, afficherLoader = true): Promise<boolean> => {
      if (!idDepot) {
        if (afficherLoader) {
          setRestaurationEnCours(false);
        }
        return false;
      }
      if (afficherLoader) {
        setRestaurationEnCours(true);
      }
      setErreurRestauration(null);
      setChargementTree(true);
      setErreurTree(null);

      try {
        const res = await fetch(`${API_URL}/repo/${idDepot}`);
        if (res.status === 404) {
          setErreurRestauration(
            `Le projet « ${idDepot} » est introuvable sur le serveur.`
          );
          setTreeData(null);
          return false;
        }
        if (!res.ok) {
          let message = `Échec de la restauration du projet (${res.status}).`;
          try {
            const data = (await res.json()) as { detail?: string };
            if (data.detail) message = data.detail;
          } catch {
            // Garde le message par défaut
          }
          setErreurRestauration(message);
          return false;
        }

        const state = (await res.json()) as RepoStateResponse;
        const proj = state.project;

        setRepoId(proj.repo_id);
        setDepots((prev) => [
          proj,
          ...prev.filter((d) => d.repo_id !== proj.repo_id),
        ]);
        setTreeData(state.tree);
        if (!state.tree) {
          setErreurTree("Fichier d'arborescence absent sur le serveur.");
        }
        setHistoriques((prev) => ({
          ...prev,
          [proj.repo_id]: state.conversations,
        }));
        setAnalysesParDepot((prev) => ({
          ...prev,
          [proj.repo_id]: state.analyses,
        }));
        setActiveJobsParDepot((prev) => ({
          ...prev,
          [proj.repo_id]: state.active_jobs,
        }));

        const dernierReussi = [...state.conversations]
          .reverse()
          .find((m) => m.statut === "reussi");
        if (dernierReussi) {
          setReponse(dernierReussi.reponse);
          setSources(dernierReussi.sources ?? []);
          setOutilUtilise(dernierReussi.outil ?? null);
        } else {
          setReponse(null);
          setSources([]);
          setOutilUtilise(null);
        }

        if (proj.nb_fichiers > 0 || proj.repo_id.startsWith("repo_")) {
          setProjetCharge({
            repo_id: proj.repo_id,
            nb_fichiers: proj.nb_fichiers,
            nb_chunks: proj.nb_chunks ?? 0,
            project: proj,
          });
          setNomArchive(proj.nom);
          setAfficherResultatsProjet(true);
        } else {
          setProjetCharge(null);
          setNomArchive(null);
        }

        if (proj.consistency && !proj.consistency.ok) {
          setErreurRestauration(
            `Projet restauré avec avertissement : ${proj.consistency.warnings.join(" ")}`
          );
        }

        // Reprise automatique des jobs de chat encore en cours (sans relancer l'agent)
        const chatJobsActifs = state.active_jobs.filter(
          (j) =>
            j.job_type === "chat" &&
            (j.status === "pending" || j.status === "running")
        );
        if (chatJobsActifs.length > 0) {
          setChargement(true);
          for (const j of chatJobsActifs) {
            const convId =
              typeof j.payload?.conversation_id === "string"
                ? j.payload.conversation_id
                : undefined;
            suivreJobChat(j.id, proj.repo_id, convId);
          }
        } else {
          setChargement(false);
        }

        try {
          localStorage.setItem(STORAGE_ACTIVE_REPO, proj.repo_id);
        } catch {
          // Ignore
        }
        return true;
      } catch {
        setErreurRestauration(
          "Impossible de contacter le serveur pour restaurer vos données. Vérifie que l'API FastAPI est démarrée."
        );
        return false;
      } finally {
        setChargementTree(false);
        if (afficherLoader) {
          setRestaurationEnCours(false);
        }
      }
    },
    [suivreJobChat]
  );

  // Recharge la liste officielle des dépôts depuis GET /repos et synchronise localStorage
  const rechargerDepotsServeur = useCallback(async (): Promise<DepotInfo[]> => {
    const listRes = await fetch(`${API_URL}/repos`);
    if (!listRes.ok) {
      throw new Error(`Erreur serveur (${listRes.status}) lors du chargement des projets.`);
    }
    const listData = (await listRes.json()) as { projects: DepotInfo[] };
    const projects = Array.isArray(listData.projects) ? listData.projects : [];
    const fusionnes = synchroniserLocalStorageAvecServeur(projects);
    const idsValides = new Set(fusionnes.map((p) => p.repo_id));

    setDepots(fusionnes);
    setHistoriques((prev) => {
      const next: Record<string, MessageConversation[]> = {};
      for (const [id, conv] of Object.entries(prev)) {
        if (idsValides.has(id)) next[id] = conv;
      }
      return next;
    });
    setAnalysesParDepot((prev) => {
      const next: Record<string, PersistedAnalysis[]> = {};
      for (const [id, list] of Object.entries(prev)) {
        if (idsValides.has(id)) next[id] = list;
      }
      return next;
    });
    setActiveJobsParDepot((prev) => {
      const next: Record<string, PersistedJob[]> = {};
      for (const [id, list] of Object.entries(prev)) {
        if (idsValides.has(id)) next[id] = list;
      }
      return next;
    });

    return fusionnes;
  }, []);

  // Chargement initial : préférences légères (localStorage) + restauration complète depuis le serveur
  useEffect(() => {
    let actif = true;

    const initialiser = async () => {
      let preferredRepo = "";
      try {
        const themeBrut = localStorage.getItem(STORAGE_THEME);
        const themeInitial: ThemeMode = themeBrut === "light" ? "light" : "dark";
        setTheme(themeInitial);
        appliquerThemeDom(themeInitial);

        if (localStorage.getItem(STORAGE_SIDEBAR_REPLIEE) === "true") {
          setSidebarRepliee(true);
        }
        const savedTab = localStorage.getItem(STORAGE_ACTIVE_TAB) as OngletId | null;
        if (savedTab && VALID_TABS.includes(savedTab)) {
          setOngletActif(savedTab);
        }
        if (localStorage.getItem(STORAGE_SHOW_RESULTS) === "true") {
          setAfficherResultatsProjet(true);
        }
        preferredRepo = localStorage.getItem(STORAGE_ACTIVE_REPO) ?? "";
      } catch {
        // Ignore les erreurs localStorage
      } finally {
        if (actif) setStockageCharge(true);
      }

      try {
        const listRes = await fetch(`${API_URL}/repos`);
        if (!listRes.ok) {
          throw new Error(`Erreur serveur (${listRes.status}) lors du chargement des projets.`);
        }
        const listData = (await listRes.json()) as { projects: DepotInfo[] };
        if (!actif) return;

        const projects = Array.isArray(listData.projects) ? listData.projects : [];
        const fusionnes = synchroniserLocalStorageAvecServeur(projects);
        setDepots(fusionnes);

        const existsPreferred =
          preferredRepo && fusionnes.some((p) => p.repo_id === preferredRepo);
        const cible = existsPreferred
          ? preferredRepo
          : fusionnes[0]?.repo_id ?? "";

        if (!cible) {
          setRepoId("");
          setTreeData(null);
          setProjetCharge(null);
          setNomArchive(null);
          setAfficherResultatsProjet(false);
          if (preferredRepo && preferredRepo !== "test1") {
            setErreurRestauration(
              `Le dernier projet sélectionné (« ${preferredRepo} ») est introuvable sur le serveur. Veuillez importer un projet ZIP.`
            );
          }
          return;
        }

        if (preferredRepo && !existsPreferred) {
          setErreurRestauration(
            `Le dernier projet sélectionné (« ${preferredRepo} ») est introuvable sur le serveur. Ouverture de « ${cible} ».`
          );
        }

        await restaurerProjetServeur(cible, false);
      } catch {
        if (!actif) return;
        const locaux = lireDepotsLocalStorage();
        const avecTest1 = locaux.some((d) => d.repo_id === "test1")
          ? locaux
          : [creerDepotTest1Fallback(), ...locaux];
        setDepots(avecTest1);
        setErreurRestauration(
          "Impossible de joindre l'API GENIUS AI pour restaurer les projets persistés."
        );
      } finally {
        if (actif) setRestaurationEnCours(false);
      }
    };

    void initialiser();

    return () => {
      actif = false;
    };
  }, [appliquerThemeDom, restaurerProjetServeur]);

  // Persiste l'état replié / déplié du volet latéral sur desktop (préférence UI légère)
  useEffect(() => {
    if (!stockageCharge) return;
    try {
      localStorage.setItem(STORAGE_SIDEBAR_REPLIEE, String(sidebarRepliee));
    } catch {
      // Ignore si quota localStorage dépassé
    }
  }, [sidebarRepliee, stockageCharge]);

  // Persiste uniquement l'indicateur d'ouverture de la section Résultats (navigation légère)
  useEffect(() => {
    if (!stockageCharge) return;
    try {
      localStorage.setItem(STORAGE_SHOW_RESULTS, String(afficherResultatsProjet));
    } catch {
      // Ignore
    }
  }, [afficherResultatsProjet, stockageCharge]);

  // Fait progresser visuellement les étapes Envoi → Extraction → Indexation pendant l'upload
  useEffect(() => {
    if (!uploadEnCours) return;

    const timerExtraction = setTimeout(() => setEtapeUpload(1), 450);
    const timerIndexation = setTimeout(() => setEtapeUpload(2), 1100);

    return () => {
      clearTimeout(timerExtraction);
      clearTimeout(timerIndexation);
    };
  }, [uploadEnCours]);

  // Copie le texte brut d'une réponse dans le presse-papiers
  const handleCopierReponse = async (texteACopier?: string, messageId?: string) => {
    const cible = texteACopier ?? reponse;
    if (!cible) return;
    try {
      await navigator.clipboard.writeText(cible);
      if (messageId) {
        setIdCopieActif(messageId);
        setTimeout(() => setIdCopieActif(null), 2000);
      } else {
        setCopieEffectuee(true);
        setTimeout(() => setCopieEffectuee(false), 2000);
      }
    } catch {
      // Ignore si l'accès au presse-papiers est refusé par le navigateur
    }
  };

  // Télécharge un fichier texte
  const telechargerTxt = (nomFichier: string, contenu: string) => {
    const blob = new Blob([contenu], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const lien = document.createElement("a");
    lien.href = url;
    lien.download = nomFichier;
    document.body.appendChild(lien);
    lien.click();
    lien.remove();
    URL.revokeObjectURL(url);
  };

  // Exporte une réponse individuelle au format .txt
  const handleExporterReponse = (message?: MessageConversation) => {
    const texteReponse = message?.reponse ?? reponse;
    if (!texteReponse) return;

    const listeSources = message?.sources ?? sources;
    const texteQuestion = message?.question ?? "";
    const depot = depots.find((d) => d.repo_id === repoId);

    const lignesSources =
      listeSources.length > 0
        ? listeSources.map((s) => `- ${s.file}:${s.start_line}-${s.end_line}`).join("\n")
        : "- Aucune source citée";

    const contenu = [
      "GENIUS AI — Export de réponse",
      `Dépôt : ${depot?.nom ?? repoId} (${repoId})`,
      `Date : ${new Date().toLocaleString("fr-FR")}`,
      texteQuestion ? `\nQuestion :\n${texteQuestion}` : "",
      `\nRéponse :\n${texteReponse}`,
      `\nSources :\n${lignesSources}`,
    ]
      .filter(Boolean)
      .join("\n");

    telechargerTxt(genererNomExport(`genius-ai-${repoId}`), contenu);
  };

  // Exporte la conversation complète du dépôt actif au format .txt
  const handleExporterConversation = () => {
    const conv = historiques[repoId] ?? [];
    if (conv.length === 0) return;
    const depot = depots.find((d) => d.repo_id === repoId);

    const blocs = conv.map((msg, idx) => {
      const lignesSources =
        msg.sources.length > 0
          ? msg.sources.map((s) => `  - ${s.file}:${s.start_line}-${s.end_line}`).join("\n")
          : "  - Aucune source citée";
      return [
        `=== Échange ${idx + 1} (${formaterDateCourte(msg.date)}) ===`,
        `Question : ${msg.question}`,
        `\nRéponse :\n${msg.reponse}`,
        `\nSources :\n${lignesSources}`,
      ].join("\n");
    });

    const contenu = [
      "GENIUS AI — Export de conversation complète",
      `Dépôt : ${depot?.nom ?? repoId} (${repoId})`,
      `Nombre d'échanges : ${conv.length}`,
      `Exporté le : ${new Date().toLocaleString("fr-FR")}`,
      "",
      blocs.join("\n\n----------------------------------------\n\n"),
    ].join("\n");

    telechargerTxt(`genius-ai-conversation-${repoId}-${Date.now()}.txt`, contenu);
  };

  // Réessaie de charger un dépôt en erreur de consistance sans bloquer l'interface
  const handleReessayerDepot = async (depot: DepotInfo) => {
    setErreurRestauration(null);
    try {
      await restaurerProjetServeur(depot.repo_id, false);
      await rechargerDepotsServeur();
    } catch {
      afficherNotification(
        "erreur",
        `Impossible de recharger « ${depot.nom} ». Vérifiez l'API FastAPI.`
      );
    }
  };

  // Change le dépôt actif, restaure ses données persistées depuis le serveur
  const handleSelectionnerDepot = (depot: DepotInfo) => {
    setSidebarOuverteMobile(false);
    setTraitementSelectionneId(null);
    setFiltreHistorique("");
    setErreur(null);
    setErreurUpload(null);
    setSourceActive(null);
    void restaurerProjetServeur(depot.repo_id, true);
  };

  // Démarre l'édition inline du nom d'un dépôt
  const handleDemarrerRenommage = (depot: DepotInfo) => {
    setDepotEnRenommage(depot.repo_id);
    setNouveauNomDepot(depot.nom);
  };

  // Valide le nouveau nom du dépôt et le persiste côté serveur (PATCH /repo/{repoId})
  const handleValiderRenommage = async (idDepot: string) => {
    const nomNettoye = nouveauNomDepot.trim();
    setDepotEnRenommage(null);
    setNouveauNomDepot("");
    if (!nomNettoye) return;

    try {
      const res = await fetch(`${API_URL}/repo/${idDepot}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: nomNettoye }),
      });
      if (!res.ok) {
        throw new Error(`Impossible de renommer le projet (${res.status}).`);
      }
      const depotsMaj = depots.map((d) =>
        d.repo_id === idDepot ? { ...d, nom: nomNettoye } : d
      );
      ecrireDepotsLocalStorage(depotsMaj);
      setDepots(depotsMaj);
      if (idDepot === repoId) {
        setNomArchive(nomNettoye);
      }
      afficherNotification("succes", `Projet renommé en « ${nomNettoye} ».`);
    } catch (err) {
      afficherNotification(
        "erreur",
        err instanceof Error ? err.message : "Erreur lors du renommage serveur."
      );
    }
  };

  // Rouvre un traitement enregistré sans relancer l'analyse
  const handleRouvrirTraitement = (msg: MessageConversation) => {
    setTraitementSelectionneId(msg.id);
    setSourceActive(null);
    setCopieEffectuee(false);
    setErreur(null);
    const statut = obtenirStatutTraitement(msg);
    if (statut === "reussi") {
      setReponse(msg.reponse);
      setSources(msg.sources ?? []);
      setOutilUtilise(msg.outil ?? null);
    }
    setSidebarOuverteMobile(false);
  };

  // Revient à la vue conversation complète du dépôt actif
  const handleRevenirConversation = () => {
    setTraitementSelectionneId(null);
    const conv = historiques[repoId] ?? [];
    const dernierReussi = [...conv]
      .reverse()
      .find((m) => obtenirStatutTraitement(m) === "reussi");
    if (dernierReussi) {
      setReponse(dernierReussi.reponse);
      setSources(dernierReussi.sources ?? []);
      setOutilUtilise(dernierReussi.outil ?? null);
    } else {
      setReponse(null);
      setSources([]);
      setOutilUtilise(null);
    }
  };

  // Ouvre la modale <dialog> pour vider l'historique d'un dépôt
  const demanderViderHistorique = (
    idDepot: string,
    event: ReactMouseEvent<HTMLButtonElement>
  ) => {
    triggerSuppressionRef.current = event.currentTarget;
    const depot = depots.find((d) => d.repo_id === idDepot);
    const nbTraitements = (historiques[idDepot] ?? []).length;
    setModalSuppression({
      type: "vider_historique",
      repoId: idDepot,
      repoNom: depot?.nom ?? idDepot,
      nbTraitements,
    });
  };

  // Efface l'historique de conversation d'un dépôt côté serveur (DELETE /repo/{id}/conversations)
  const executerViderHistoriqueDepot = async (idDepot: string, nbTraitements: number) => {
    try {
      const res = await fetch(`${API_URL}/repo/${idDepot}/conversations`, {
        method: "DELETE",
      });
      if (!res.ok) {
        throw new Error(`Échec de la suppression serveur (${res.status}).`);
      }
    } catch (err) {
      afficherNotification(
        "erreur",
        err instanceof Error
          ? err.message
          : "Impossible de supprimer l'historique sur le serveur."
      );
      return;
    }

    setHistoriques((prev) => {
      const suivant = { ...prev };
      delete suivant[idDepot];
      return suivant;
    });
    dernierSupprimeRef.current = null;
    if (idDepot === repoId) {
      setTraitementSelectionneId(null);
      setReponse(null);
      setSources([]);
      setOutilUtilise(null);
      setErreur(null);
      setQuestion("");
      setSourceActive(null);
      setCopieEffectuee(false);
    }
    afficherNotification(
      "succes",
      `Historique supprimé (${formaterNbTraitements(nbTraitements)}).`
    );
  };

  // Restaure le dernier traitement supprimé individuellement côté serveur
  const restaurerDernierTraitement = () => {
    const archive = dernierSupprimeRef.current;
    if (!archive) return;
    dernierSupprimeRef.current = null;

    const statusServer =
      archive.message.statut === "echoue"
        ? "failed"
        : archive.message.statut === "en_cours"
          ? "running"
          : "completed";

    void fetch(`${API_URL}/repo/${archive.repoId}/conversations/restore`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: archive.message.id,
        question: archive.message.question,
        reponse: archive.message.reponse,
        sources: archive.message.sources ?? [],
        outil: archive.message.outil,
        status: statusServer,
        error_message: archive.message.erreur ?? null,
        created_at: archive.message.date,
      }),
    }).catch(() => {
      afficherNotification("erreur", "Échec de la restauration côté serveur.");
    });

    setHistoriques((prev) => {
      const actuelle = prev[archive.repoId] ?? [];
      if (actuelle.some((m) => m.id === archive.message.id)) return prev;
      const copie = [...actuelle];
      const pos = Math.min(Math.max(archive.index, 0), copie.length);
      copie.splice(pos, 0, archive.message);
      return { ...prev, [archive.repoId]: copie };
    });

    if (archive.repoId === repoId) {
      if (archive.etaitSelectionne) {
        setTraitementSelectionneId(archive.message.id);
      }
      if (obtenirStatutTraitement(archive.message) === "reussi") {
        setReponse(archive.message.reponse);
        setSources(archive.message.sources ?? []);
        setOutilUtilise(archive.message.outil ?? null);
      }
    }

    const titre = archive.message.titre ?? genererTitreTraitement(archive.message.question);
    afficherNotification("succes", `Analyse « ${titre} » restaurée.`);
  };

  // Supprime un traitement individuel côté serveur avec possibilité d'annuler
  const handleSupprimerMessage = async (messageId: string) => {
    const actuelle = historiques[repoId] ?? [];
    const index = actuelle.findIndex((m) => m.id === messageId);
    if (index === -1) return;

    const cible = actuelle[index];
    try {
      const res = await fetch(
        `${API_URL}/repo/${repoId}/conversations/${encodeURIComponent(messageId)}`,
        { method: "DELETE" }
      );
      if (!res.ok && res.status !== 404) {
        throw new Error(`Erreur serveur (${res.status}).`);
      }
    } catch (err) {
      afficherNotification(
        "erreur",
        err instanceof Error ? err.message : "Impossible de supprimer ce traitement."
      );
      return;
    }

    const filtree = actuelle.filter((m) => m.id !== messageId);
    dernierSupprimeRef.current = {
      repoId,
      message: cible,
      index,
      etaitSelectionne: traitementSelectionneId === messageId,
    };

    setHistoriques((prev) => ({ ...prev, [repoId]: filtree }));

    if (traitementSelectionneId === messageId) {
      setTraitementSelectionneId(null);
    }

    const dernierReussi = [...filtree]
      .reverse()
      .find((m) => obtenirStatutTraitement(m) === "reussi");
    if (dernierReussi) {
      setReponse(dernierReussi.reponse);
      setSources(dernierReussi.sources ?? []);
      setOutilUtilise(dernierReussi.outil ?? null);
    } else {
      setReponse(null);
      setSources([]);
      setOutilUtilise(null);
    }

    const titre = cible.titre ?? genererTitreTraitement(cible.question);
    afficherNotification("info", `Analyse « ${titre} » supprimée.`, {
      actionLabel: "Annuler",
      onAction: restaurerDernierTraitement,
      durationMs: DUREE_ANNULATION_MS,
    });
  };

  // Ouvre la modale <dialog> pour supprimer un dépôt et son historique
  const demanderSupprimerDepot = (
    depot: DepotInfo,
    event: ReactMouseEvent<HTMLButtonElement>
  ) => {
    if (depot.repo_id === "test1") {
      afficherNotification(
        "erreur",
        "Le dépôt de démonstration test1 ne peut pas être supprimé."
      );
      return;
    }
    triggerSuppressionRef.current = event.currentTarget;
    setModalSuppression({
      type: "supprimer_depot",
      depot,
      nbTraitements: (historiques[depot.repo_id] ?? []).length,
    });
  };

  // Supprime un dépôt et ses données persistées côté serveur (DELETE /repo/{repoId})
  const executerSupprimerDepot = async (depot: DepotInfo, nbTraitements: number) => {
    if (depot.repo_id === "test1") {
      afficherNotification(
        "erreur",
        "Le dépôt de démonstration test1 ne peut pas être supprimé."
      );
      return;
    }

    try {
      const res = await fetch(`${API_URL}/repo/${depot.repo_id}`, {
        method: "DELETE",
      });
      if (!res.ok && res.status !== 404) {
        let message = `Erreur serveur (${res.status}).`;
        try {
          const data = (await res.json()) as { detail?: string };
          if (data.detail) message = data.detail;
        } catch {
          // Conserve le message par défaut
        }
        throw new Error(message);
      }
    } catch (err) {
      afficherNotification(
        "erreur",
        err instanceof Error ? err.message : "Échec de la suppression du dépôt."
      );
      return;
    }

    supprimerDepotLocalStorage(depot.repo_id);
    setHistoriques((prev) => {
      const next = { ...prev };
      delete next[depot.repo_id];
      return next;
    });
    setAnalysesParDepot((prev) => {
      const next = { ...prev };
      delete next[depot.repo_id];
      return next;
    });
    setActiveJobsParDepot((prev) => {
      const next = { ...prev };
      delete next[depot.repo_id];
      return next;
    });
    dernierSupprimeRef.current = null;

    let restants: DepotInfo[];
    try {
      restants = await rechargerDepotsServeur();
    } catch {
      const filtres = depots.filter((d) => d.repo_id !== depot.repo_id);
      restants = filtres.some((d) => d.repo_id === "test1")
        ? filtres
        : [creerDepotTest1Fallback(), ...filtres];
      ecrireDepotsLocalStorage(restants);
      setDepots(restants);
    }

    if (depot.repo_id === repoId) {
      const prochain =
        restants.find((d) => d.repo_id !== "test1" && !aErreurConsistanceDepot(d)) ??
        restants[0];
      if (prochain) {
        handleSelectionnerDepot(prochain);
      } else {
        setRepoId("");
        setTreeData(null);
        setProjetCharge(null);
        setNomArchive(null);
        setAfficherResultatsProjet(false);
        setReponse(null);
        setSources([]);
        setOutilUtilise(null);
      }
    }

    afficherNotification(
      "succes",
      `Dépôt « ${depot.nom} » supprimé (${formaterNbTraitements(nbTraitements)}).`
    );
  };

  // Ouvre la modale <dialog> pour réinitialiser tous les projets et historiques serveur
  const demanderToutEffacer = (event: ReactMouseEvent<HTMLButtonElement>) => {
    triggerSuppressionRef.current = event.currentTarget;
    const totalTraitements = Object.values(historiques).reduce(
      (acc, liste) => acc + (Array.isArray(liste) ? liste.length : 0),
      0
    );
    setModalSuppression({
      type: "tout_effacer",
      nbDepots: depots.length,
      nbTraitements: totalTraitements,
    });
  };

  // Supprime tous les projets/conversations côté serveur (conserve demo-repo/test1)
  const executerToutEffacer = async (nbTraitements: number) => {
    try {
      await Promise.all(
        depots.map((d) =>
          d.repo_id === "test1"
            ? fetch(`${API_URL}/repo/test1/conversations`, { method: "DELETE" })
            : fetch(`${API_URL}/repo/${d.repo_id}`, { method: "DELETE" })
        )
      );
      localStorage.removeItem(STORAGE_ACTIVE_REPO);
      localStorage.removeItem(STORAGE_ACTIVE_TAB);
      localStorage.removeItem(STORAGE_SHOW_RESULTS);
      for (const d of depots) {
        if (d.repo_id !== "test1") {
          supprimerDepotLocalStorage(d.repo_id);
        }
      }
      for (const key of LEGACY_STORAGE_HISTORIQUES_KEYS) {
        localStorage.removeItem(key);
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : "erreur inconnue.";
      afficherNotification("erreur", `Échec de la suppression : ${detail}`);
      return;
    }

    dernierSupprimeRef.current = null;
    setHistoriques({});
    setAnalysesParDepot({});
    setActiveJobsParDepot({});
    setTraitementSelectionneId(null);
    setReponse(null);
    setSources([]);
    setOutilUtilise(null);
    setFiltreDepots("");
    setFiltreHistorique("");
    setErreur(null);
    setErreurUpload(null);
    setQuestion("");

    let restants: DepotInfo[];
    try {
      restants = await rechargerDepotsServeur();
    } catch {
      const test1Local =
        depots.find((d) => d.repo_id === "test1") ?? creerDepotTest1Fallback();
      restants = [test1Local];
      ecrireDepotsLocalStorage(restants);
      setDepots(restants);
    }

    const cible = restants[0];
    if (cible) {
      setRepoId(cible.repo_id);
      setTreeData(null);
      setProjetCharge(null);
      setNomArchive(cible.nom);
      setAfficherResultatsProjet(false);
    } else {
      setRepoId("");
      setTreeData(null);
      setProjetCharge(null);
      setNomArchive(null);
      setAfficherResultatsProjet(false);
    }

    afficherNotification(
      "succes",
      `Historique complet supprimé (${formaterNbTraitements(nbTraitements)}).`
    );
  };

  // Exécute l'action confirmée depuis la modale <dialog>
  const handleConfirmerModalSuppression = () => {
    if (!modalSuppression) return;
    const action = modalSuppression;
    setModalSuppression(null);

    if (action.type === "vider_historique") {
      void executerViderHistoriqueDepot(action.repoId, action.nbTraitements);
    } else if (action.type === "tout_effacer") {
      void executerToutEffacer(action.nbTraitements);
    } else if (action.type === "supprimer_depot") {
      void executerSupprimerDepot(action.depot, action.nbTraitements);
    }
  };

  // Lance une question via POST /chat/async (persistée en SQLite, reprise auto après refresh)
  const executerQuestionAgent = async (questionBrute: string) => {
    if (!repoId) {
      setErreur("Veuillez d'abord envoyer un projet ZIP avant de lancer une analyse.");
      return;
    }
    const questionNettoyee = questionBrute.trim();
    if (!questionNettoyee) {
      setErreur("Veuillez saisir une question sur le projet avant d'analyser.");
      return;
    }

    const repoCible = repoId;
    setTraitementSelectionneId(null);
    setChargement(true);
    setErreur(null);
    setCopieEffectuee(false);
    setQuestion("");

    try {
      const res = await fetch(`${API_URL}/chat/async`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          repo_id: repoCible,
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

      const data = (await res.json()) as {
        job_id: string;
        conversation_id?: string;
        conversation?: MessageConversation;
        deduplicated?: boolean;
      };

      if (data.conversation) {
        setHistoriques((prev) => ({
          ...prev,
          [repoCible]: [...(prev[repoCible] ?? []), data.conversation as MessageConversation],
        }));
      }

      if (data.deduplicated) {
        afficherNotification(
          "info",
          "Cette demande est déjà en cours de traitement. Suivi repris sans doublon."
        );
      }

      suivreJobChat(data.job_id, repoCible, data.conversation_id);
      setTimeout(() => {
        finConversationRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
      }, 120);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Impossible de contacter l'API GENIUS AI.";
      setErreur(message);
      setChargement(false);
    }
  };

  // Envoie la question à l'agent via POST /chat et suit son statut (en_cours -> reussi / echoue)
  const handleAnalyser = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await executerQuestionAgent(question);
  };

  // Envoie une archive ZIP vers POST /repo/upload et met à jour le repoId actif
  const handleUploadZip = async (fichier: File) => {
    if (!fichier.name.toLowerCase().endsWith(".zip")) {
      setErreurUpload("Veuillez sélectionner un fichier au format .zip.");
      return;
    }

    setUploadEnCours(true);
    setEtapeUpload(0);
    setNomArchive(fichier.name);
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
      const nouveauDepot: DepotInfo = data.project ?? {
        repo_id: data.repo_id,
        nom: fichier.name,
        nb_fichiers: data.nb_fichiers,
        nb_chunks: data.nb_chunks,
        taille_zip: fichier.size,
        date: new Date().toISOString(),
      };

      setEtapeUpload(3);
      setRepoId(data.repo_id);
      const depotsMaj = [
        nouveauDepot,
        ...depots.filter((d) => d.repo_id !== data.repo_id),
      ];
      ecrireDepotsLocalStorage(depotsMaj);
      setDepots(depotsMaj);
      setProjetCharge(data);
      setAfficherResultatsProjet(true);
      setSourceActive(null);
      setErreur(null);
      setSidebarOuverteMobile(false);
      await restaurerProjetServeur(data.repo_id, false);
      afficherNotification(
        "succes",
        `Projet « ${fichier.name} » sauvegardé et indexé (${data.nb_fichiers} fichiers, ${data.nb_chunks} chunks).`
      );
      setTimeout(() => {
        resultatsAnchorRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      }, 150);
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

  // Charge l'arborescence du projet actif via GET /repo/{repoId}/tree
  const handleVoirArborescence = async () => {
    if (!repoId) {
      setErreurTree("Veuillez d'abord envoyer un projet ZIP.");
      return;
    }
    setTreeOuvert(true);
    setChargementTree(true);
    setErreurTree(null);

    try {
      const res = await fetch(`${API_URL}/repo/${repoId}/tree`);
      if (!res.ok) {
        let message = `Impossible de charger l'arborescence (${res.status}).`;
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

      const data = (await res.json()) as TreeResponse;
      setTreeData(data);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Erreur lors du chargement de l'arborescence.";
      setErreurTree(message);
    } finally {
      setChargementTree(false);
    }
  };

  // Ouvre le panneau latéral et charge le fichier via GET /repo/{repoId}/file?path=...
  const handleOuvrirSource = async (source: Source) => {
    if (!repoId) return;
    const outilSource = source.outil ?? outilUtilise ?? undefined;
    setSourceActive({
      ...source,
      outil: outilSource,
      erreur: source.erreur ?? outilSource === "analyser_erreur",
    });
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
  const depotActif = depots.find((d) => d.repo_id === repoId) ?? {
    repo_id: repoId,
    nom: repoId,
    nb_fichiers: 0,
    date: "",
  };
  const depotsFiltres = depots.filter((d) => {
    const q = filtreDepots.trim().toLowerCase();
    if (!q) return true;
    return d.nom.toLowerCase().includes(q) || d.repo_id.toLowerCase().includes(q);
  });
  const conversationActive = historiques[repoId] ?? [];
  const nbQuestionsDepot = conversationActive.length;
  const traitementSelectionne = traitementSelectionneId
    ? conversationActive.find((m) => m.id === traitementSelectionneId) ?? null
    : null;
  const statutSel: StatutTraitement = traitementSelectionne
    ? obtenirStatutTraitement(traitementSelectionne)
    : "reussi";
  const styleStatutSel = STYLES_STATUTS[statutSel];
  const styleOutilSel =
    (traitementSelectionne?.outil && STYLES_OUTILS[traitementSelectionne.outil]) ||
    STYLES_OUTILS.chercher_code;
  const titreSel = traitementSelectionne
    ? traitementSelectionne.titre ?? genererTitreTraitement(traitementSelectionne.question)
    : "";
  const sourcesSel = traitementSelectionne?.sources ?? [];
  const estCopieSel = Boolean(
    traitementSelectionne && idCopieActif === traitementSelectionne.id
  );
  const conversationReussie = conversationActive.filter(
    (m) => obtenirStatutTraitement(m) === "reussi"
  );
  const messagesPrecedents =
    conversationReussie.length > 1 ? conversationReussie.slice(0, -1) : [];
  const dernierMessage =
    conversationReussie.length > 0
      ? conversationReussie[conversationReussie.length - 1]
      : null;

  // Filtrage insensible aux accents et regroupement par date du volet d'historique
  const traitementsFiltres = conversationActive.filter((item) => {
    const q = normaliserTexte(filtreHistorique.trim());
    if (!q) return true;
    const titre = item.titre ?? genererTitreTraitement(item.question);
    const haystack = normaliserTexte(
      `${titre} ${item.question} ${item.outil ?? ""} ${item.reponse ?? ""} ${item.erreur ?? ""}`
    );
    return haystack.includes(q);
  });
  const groupesHistorique = regrouperTraitementsParDate(traitementsFiltres);

  const fichiersArbreFiltres = (treeData?.files ?? []).filter((chemin) => {
    const q = filtreArbre.trim().toLowerCase();
    if (!q) return true;
    return chemin.toLowerCase().includes(q);
  });

  // Configuration de la modale de confirmation <dialog> selon l'action demandée
  const configModalSuppression = (() => {
    if (!modalSuppression) {
      return {
        titre: "Supprimer l’historique ?",
        description: "",
        detailIrreversible: "Cette action est irréversible.",
      };
    }

    if (modalSuppression.type === "vider_historique") {
      return {
        titre: "Supprimer l’historique ?",
        description: `Vous êtes sur le point de supprimer ${formaterNbTraitements(
          modalSuppression.nbTraitements
        )} pour le dépôt « ${modalSuppression.repoNom} ».`,
        detailIrreversible: "Cette action est irréversible.",
      };
    }

    if (modalSuppression.type === "tout_effacer") {
      return {
        titre: "Supprimer l’historique ?",
        description: `Vous êtes sur le point de supprimer ${formaterNbTraitements(
          modalSuppression.nbTraitements
        )} répartis sur ${modalSuppression.nbDepots} dépôt${
          modalSuppression.nbDepots > 1 ? "s" : ""
        }.`,
        detailIrreversible: "Cette action est irréversible.",
      };
    }

    return {
      titre: "Supprimer ce dépôt ?",
      description: `Le dépôt « ${modalSuppression.depot.nom} » et ${formaterNbTraitements(
        modalSuppression.nbTraitements
      )} associés seront supprimés.`,
      detailIrreversible: "Cette action est irréversible.",
    };
  })();

  // Contenu réutilisable du volet latéral (onglets « Historique » et « Dépôts »)
  const renderContenuSidebar = (estMobile = false) => (
    <div className="flex h-full flex-col">
      <div className="gold-rule-bottom flex items-center justify-between gap-2 border-b border-slate-800/80 px-4 py-3.5">
        <div className="flex items-center gap-2 min-w-0">
          {ongletSidebar === "historique" ? (
            <IconeHistorique className="gold-text h-4 w-4 shrink-0" />
          ) : (
            <IconeDossier className="gold-text h-4 w-4 shrink-0" />
          )}
          <h2 className="truncate text-xs font-semibold uppercase tracking-wider text-slate-200">
            {ongletSidebar === "historique" ? "Historique" : "Dépôts"}
          </h2>
        </div>

        {estMobile ? (
          <button
            type="button"
            onClick={() => setSidebarOuverteMobile(false)}
            aria-label="Fermer le volet d'historique"
            className="rounded-lg border border-slate-700/70 px-2.5 py-1 text-xs text-slate-300 transition hover:bg-slate-800 hover:text-slate-100 focus:outline-none focus:ring-2 focus:ring-cyan-400/60"
          >
            Fermer
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setSidebarRepliee(true)}
            aria-label="Replier le volet d'historique"
            title="Replier le volet"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700/70 p-1.5 text-slate-400 transition hover:border-slate-600 hover:bg-slate-800 hover:text-slate-100 focus:outline-none focus:ring-2 focus:ring-cyan-400/60"
          >
            <IconePanneau className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Onglets Historique / Dépôts */}
      <div className="grid grid-cols-2 gap-1 border-b border-slate-800/80 bg-slate-950/50 p-2">
        <button
          type="button"
          onClick={() => setOngletSidebar("historique")}
          className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
            ongletSidebar === "historique"
              ? "gold-badge border"
              : "text-slate-400 hover:bg-slate-800/60 hover:text-slate-200"
          }`}
        >
          <IconeHistorique className="h-3.5 w-3.5" />
          <span>Historique</span>
          <span className="rounded-md bg-slate-900/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
            {nbQuestionsDepot}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setOngletSidebar("depots")}
          className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
            ongletSidebar === "depots"
              ? "gold-badge border"
              : "text-slate-400 hover:bg-slate-800/60 hover:text-slate-200"
          }`}
        >
          <IconeDossier className="h-3.5 w-3.5" />
          <span>Dépôts</span>
          <span className="rounded-md bg-slate-900/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
            {depots.length}
          </span>
        </button>
      </div>

      {ongletSidebar === "historique" ? (
        <>
          <div className="space-y-2.5 p-3">
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
              <span className="truncate">
                Dépôt : <strong className="font-mono text-cyan-300">{depotActif.nom}</strong>
              </span>
              {traitementSelectionne && (
                <button
                  type="button"
                  onClick={handleRevenirConversation}
                  className="shrink-0 text-cyan-300 underline-offset-2 hover:underline"
                >
                  Tout voir
                </button>
              )}
            </div>

            <div className="relative">
              <IconeRecherche className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={filtreHistorique}
                onChange={(e) => setFiltreHistorique(e.target.value)}
                placeholder="Rechercher une analyse..."
                aria-label="Rechercher dans l'historique des analyses"
                className="w-full rounded-xl border border-slate-700/70 bg-slate-900/70 py-2 pl-8 pr-3 text-xs text-slate-100 placeholder-slate-400 outline-none transition focus:border-cyan-400/70 focus:ring-1 focus:ring-cyan-500/30"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-3 pb-3">
            {conversationActive.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-700/70 bg-slate-900/40 px-4 py-6 text-center">
                <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-slate-700/70 bg-slate-900 text-slate-400">
                  <IconeHistorique className="h-5 w-5" />
                </div>
                <p className="text-xs font-semibold text-slate-200">
                  Aucune analyse pour le moment
                </p>
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
                  Posez une question sur ce dépôt dans la barre ci-contre. Chaque
                  analyse (titre, date, statut et résultat) sera enregistrée ici pour
                  pouvoir être rouverte sans la relancer.
                </p>
              </div>
            ) : groupesHistorique.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-slate-900/40 px-3 py-5 text-center">
                <p className="text-xs text-slate-400">
                  Aucun traitement ne correspond à « {filtreHistorique} ».
                </p>
                <button
                  type="button"
                  onClick={() => setFiltreHistorique("")}
                  className="mt-2 rounded-lg border border-slate-700 px-2.5 py-1 text-[11px] text-cyan-300 transition hover:border-cyan-400/50 hover:bg-slate-800"
                >
                  Effacer la recherche
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {groupesHistorique.map((groupe) => (
                  <div key={groupe.cle} className="space-y-2">
                    <div className="flex items-center justify-between px-1">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        {groupe.label}
                      </p>
                      <span className="font-mono text-[10px] text-slate-500">
                        {groupe.items.length}
                      </span>
                    </div>

                    <div className="space-y-2">
                      {groupe.items.map((item) => {
                        const statut = obtenirStatutTraitement(item);
                        const styleStatut = STYLES_STATUTS[statut];
                        const titre = item.titre ?? genererTitreTraitement(item.question);
                        const estSelectionne = traitementSelectionneId === item.id;

                        return (
                          <div
                            key={item.id}
                            className={`group rounded-xl border p-2.5 transition ${
                              estSelectionne
                                ? "border-cyan-400/70 bg-cyan-500/15 shadow-md shadow-cyan-500/10"
                                : "border-slate-800 bg-slate-900/55 hover:border-slate-700 hover:bg-slate-800/75"
                            }`}
                          >
                            <div className="flex items-start gap-2">
                              <button
                                type="button"
                                onClick={() => handleRouvrirTraitement(item)}
                                className="min-w-0 flex-1 text-left focus:outline-none focus:ring-2 focus:ring-cyan-400/60 focus:ring-offset-1 focus:ring-offset-slate-900 rounded-md"
                              >
                                <p
                                  className={`line-clamp-2 text-xs font-medium leading-snug ${
                                    estSelectionne ? "text-cyan-100" : "text-slate-100"
                                  }`}
                                >
                                  {titre}
                                </p>

                                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${styleStatut.badge}`}
                                  >
                                    <span
                                      aria-hidden="true"
                                      className={`h-1.5 w-1.5 rounded-full ${styleStatut.dot}`}
                                    />
                                    <span>{styleStatut.label}</span>
                                  </span>

                                  <span className="font-mono text-[10px] text-slate-400">
                                    {formaterHeure(item.date)}
                                  </span>
                                </div>
                              </button>

                              <button
                                type="button"
                                onClick={() => handleSupprimerMessage(item.id)}
                                aria-label={`Supprimer l'analyse ${titre}`}
                                title="Supprimer ce traitement"
                                className="shrink-0 rounded-md p-1 text-slate-500 transition hover:bg-red-950/70 hover:text-red-300 focus:outline-none focus:ring-2 focus:ring-red-400/60"
                              >
                                <IconeTrash className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="gold-rule-top border-t border-slate-800/80 p-3">
            <button
              type="button"
              disabled={conversationActive.length === 0}
              onClick={(e) => demanderViderHistorique(repoId, e)}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-700/70 bg-slate-900/60 px-3 py-2 text-xs font-medium text-slate-300 transition hover:border-red-500/45 hover:bg-red-950/45 hover:text-red-200 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <IconeTrash className="h-3.5 w-3.5" />
              <span>Supprimer l&apos;historique</span>
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="space-y-2.5 p-3">
            <button
              type="button"
              onClick={() => {
                setSidebarOuverteMobile(false);
                inputZipRef.current?.click();
              }}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-500 to-cyan-500 px-3.5 py-2.5 text-xs font-semibold text-white shadow-lg shadow-blue-500/20 transition hover:from-blue-400 hover:to-cyan-400"
            >
              <IconePlus className="h-4 w-4" />
              <span>Nouveau projet</span>
            </button>

            <div className="relative">
              <IconeRecherche className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={filtreDepots}
                onChange={(e) => setFiltreDepots(e.target.value)}
                placeholder="Rechercher un dépôt..."
                aria-label="Rechercher un dépôt"
                className="w-full rounded-xl border border-slate-700/70 bg-slate-900/70 py-2 pl-8 pr-3 text-xs text-slate-100 placeholder-slate-400 outline-none transition focus:border-cyan-400/70 focus:ring-1 focus:ring-cyan-500/30"
              />
            </div>
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto px-3 pb-3">
            {depotsFiltres.length === 0 ? (
              <p className="px-2 py-4 text-center text-xs text-slate-500">
                Aucun dépôt ne correspond à la recherche.
              </p>
            ) : (
              depotsFiltres.map((depot) => {
                const estActif = depot.repo_id === repoId;
                const nbQ = (historiques[depot.repo_id] ?? []).length;
                const enEdition = depotEnRenommage === depot.repo_id;
                const aErreurConsistance = aErreurConsistanceDepot(depot);
                const messageConsistance = aErreurConsistance
                  ? obtenirMessageConsistanceDepot(depot)
                  : "";

                return (
                  <div
                    key={depot.repo_id}
                    className={`rounded-xl border p-3 transition duration-200 ${
                      estActif
                        ? "border-cyan-400/60 bg-cyan-500/15 shadow-md shadow-cyan-500/10"
                        : "border-slate-800 bg-slate-900/50 hover:border-slate-700 hover:bg-slate-800/70"
                    }`}
                  >
                    {enEdition ? (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={nouveauNomDepot}
                          onChange={(e) => setNouveauNomDepot(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") handleValiderRenommage(depot.repo_id);
                            if (e.key === "Escape") setDepotEnRenommage(null);
                          }}
                          autoFocus
                          aria-label="Nouveau nom du dépôt"
                          className="w-full rounded-lg border border-cyan-400/60 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 outline-none"
                        />
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDepotEnRenommage(null)}
                            className="rounded-md border border-slate-700 px-2 py-1 text-[10px] text-slate-300 hover:bg-slate-800"
                          >
                            Annuler
                          </button>
                          <button
                            type="button"
                            onClick={() => handleValiderRenommage(depot.repo_id)}
                            className="rounded-md bg-cyan-600 px-2 py-1 text-[10px] font-medium text-white hover:bg-cyan-500"
                          >
                            Enregistrer
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => handleSelectionnerDepot(depot)}
                          className="w-full text-left"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p
                              className={`truncate text-xs font-semibold ${
                                estActif ? "text-cyan-200" : "text-slate-200"
                              }`}
                            >
                              {depot.nom}
                            </p>
                            {estActif && (
                              <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.8)]" />
                            )}
                          </div>
                          <p className="mt-0.5 truncate font-mono text-[11px] text-slate-400">
                            {depot.repo_id}
                          </p>
                          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-400">
                            <span>
                              {depot.nb_fichiers} fichier{depot.nb_fichiers > 1 ? "s" : ""}
                            </span>
                            {depot.date && (
                              <>
                                <span className="text-slate-600">·</span>
                                <span>{formaterDateCourte(depot.date)}</span>
                              </>
                            )}
                            <span className="text-slate-600">·</span>
                            <span className={nbQ > 0 ? "text-cyan-300/90" : "text-slate-500"}>
                              {nbQ} q.
                            </span>
                          </div>
                        </button>

                        {aErreurConsistance && (
                          <div className="mt-2 rounded-lg border border-amber-500/40 bg-amber-950/30 p-2 text-[11px] text-amber-200">
                            <p className="break-words leading-snug">
                              {messageConsistance}
                            </p>
                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleReessayerDepot(depot)}
                                className="rounded-md border border-amber-400/50 bg-amber-500/20 px-2 py-1 text-[10px] font-medium text-amber-100 transition hover:bg-amber-500/30"
                              >
                                Réessayer
                              </button>
                              {depot.repo_id !== "test1" && (
                                <button
                                  type="button"
                                  onClick={(e) => demanderSupprimerDepot(depot, e)}
                                  className="rounded-md border border-red-500/40 bg-red-950/50 px-2 py-1 text-[10px] font-medium text-red-200 transition hover:bg-red-900/60"
                                >
                                  Supprimer
                                </button>
                              )}
                            </div>
                          </div>
                        )}

                        <div className="mt-2.5 flex items-center justify-end gap-1 border-t border-slate-800/80 pt-2">
                          <button
                            type="button"
                            onClick={() => handleDemarrerRenommage(depot)}
                            aria-label={`Renommer le dépôt ${depot.nom}`}
                            title="Renommer le dépôt"
                            className="rounded-md p-1 text-slate-400 transition hover:bg-slate-800 hover:text-cyan-300"
                          >
                            <IconeCrayon className="h-3.5 w-3.5" />
                          </button>
                          {nbQ > 0 && (
                            <button
                              type="button"
                              onClick={(e) => demanderViderHistorique(depot.repo_id, e)}
                              aria-label={`Vider l'historique de ${depot.nom}`}
                              title="Vider l'historique"
                              className="rounded-md px-1.5 py-0.5 text-[10px] text-slate-400 transition hover:bg-slate-800 hover:text-amber-300"
                            >
                              Vider
                            </button>
                          )}
                          {depot.repo_id !== "test1" && (
                            <button
                              type="button"
                              onClick={(e) => demanderSupprimerDepot(depot, e)}
                              aria-label={`Supprimer le dépôt ${depot.nom}`}
                              title="Supprimer le dépôt"
                              className="rounded-md p-1 text-slate-400 transition hover:bg-red-950/60 hover:text-red-300"
                            >
                              <IconeTrash className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="border-t border-slate-800/80 p-3">
            <button
              type="button"
              onClick={demanderToutEffacer}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-700/70 bg-slate-900/60 px-3 py-2 text-xs font-medium text-slate-400 transition hover:border-red-500/40 hover:bg-red-950/40 hover:text-red-300"
            >
              <IconeTrash className="h-3.5 w-3.5" />
              <span>Tout effacer</span>
            </button>
          </div>
        </>
      )}
    </div>
  );

  return (
    <div
      className={`${inter.className} relative flex min-h-screen overflow-x-clip bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 text-slate-100`}
    >
      {/* Animations CSS personnalisées (fade-in, stagger, slide-in gauche/droite, points pulsants) */}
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
        @keyframes geniusSlideInLeft {
          from {
            opacity: 0.6;
            transform: translateX(-100%);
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
        @keyframes geniusShrinkBar {
          from {
            transform: scaleX(1);
          }
          to {
            transform: scaleX(0);
          }
        }
        .animate-fade-in-up {
          animation: geniusFadeInUp 500ms ease-out both;
        }
        .animate-slide-in-right {
          animation: geniusSlideInRight 300ms cubic-bezier(0.16, 1, 0.3, 1) both;
        }
        .animate-slide-in-left {
          animation: geniusSlideInLeft 280ms cubic-bezier(0.16, 1, 0.3, 1) both;
        }
        .genius-dot {
          animation: geniusPulseDot 1.2s infinite ease-in-out;
        }
      `}</style>

      {/* Halos lumineux décoratifs discrets (cyan + or) en arrière-plan */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 -z-0 mx-auto h-80 max-w-4xl rounded-full bg-cyan-500/10 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="gold-halo pointer-events-none fixed left-1/2 top-[-3rem] -z-0 h-72 w-[42rem] -translate-x-1/2 rounded-full blur-3xl"
      />

      {/* Sidebar gauche desktop (repliable) */}
      {!sidebarRepliee && (
        <aside
          aria-label="Volet d'historique et de dépôts"
          className="relative z-20 hidden w-80 shrink-0 border-r border-slate-800/80 bg-slate-950/60 backdrop-blur-xl lg:block"
        >
          <div className="sticky top-0 h-screen">{renderContenuSidebar(false)}</div>
        </aside>
      )}

      {/* Sidebar gauche mobile (tiroir slide-in) */}
      {sidebarOuverteMobile && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            onClick={() => setSidebarOuverteMobile(false)}
            aria-hidden="true"
            className="theme-overlay absolute inset-0 bg-slate-950/70 backdrop-blur-sm"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Volet d'historique et de dépôts"
            className="animate-slide-in-left relative z-10 h-full w-80 max-w-[88vw] border-r border-slate-700/60 bg-slate-950/95 shadow-2xl backdrop-blur-xl"
          >
            {renderContenuSidebar(true)}
          </aside>
        </div>
      )}

      {/* Contenu principal (header et logo GENIUS AI centrés intacts) */}
      <div className="relative z-10 mx-auto flex min-w-0 w-full max-w-5xl flex-1 flex-col px-4 py-10 sm:px-6 lg:py-14">
        {/* Barre supérieure : ouverture du volet (mobile / replié) + bascule mode sombre/clair */}
        <div className="mb-4 flex items-center justify-between gap-2">
          <div className={sidebarRepliee ? "" : "lg:invisible"}>
            <button
              type="button"
              onClick={() => {
                if (window.matchMedia("(min-width: 1024px)").matches) {
                  setSidebarRepliee(false);
                } else {
                  setSidebarOuverteMobile(true);
                }
              }}
              aria-label="Ouvrir le volet d'historique"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700/70 bg-slate-900/70 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-cyan-400/60 hover:text-cyan-200 focus:outline-none focus:ring-2 focus:ring-cyan-400/60"
            >
              <IconeMenu className="h-4 w-4 text-cyan-400 lg:hidden" />
              <IconePanneau className="hidden h-4 w-4 text-cyan-400 lg:block" />
              <span>Historique ({nbQuestionsDepot})</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleBasculerTheme}
            aria-pressed={theme === "light"}
            aria-label={
              theme === "light" ? "Passer en mode sombre" : "Passer en mode clair"
            }
            title={theme === "light" ? "Passer en mode sombre" : "Passer en mode clair"}
            className="gold-hover-border inline-flex items-center gap-2 rounded-xl border border-slate-700/70 bg-slate-900/75 px-3 py-1.5 text-xs font-medium text-slate-200 shadow-sm backdrop-blur-md transition hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-cyan-400/60"
          >
            <IconeSoleil className="gold-text hidden h-4 w-4 dark:block" />
            <IconeLune className="gold-text block h-4 w-4 dark:hidden" />
            <span className="hidden dark:inline">Mode clair</span>
            <span className="inline dark:hidden">Mode sombre</span>
          </button>
        </div>

        {/* Indicateur de restauration / alerte de cohérence serveur */}
        {restaurationEnCours && (
          <div className="mb-4 flex items-center gap-2.5 rounded-xl border border-cyan-500/35 bg-slate-900/75 px-4 py-2.5 text-xs text-cyan-200 backdrop-blur-md">
            <span className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-cyan-400 border-t-transparent" />
            <span>Restauration de votre espace de travail depuis le serveur…</span>
          </div>
        )}

        {erreurRestauration && (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-orange-500/40 bg-orange-500/10 px-4 py-2.5 text-xs text-orange-300"
          >
            <span>{erreurRestauration}</span>
            {repoId && (
              <button
                type="button"
                onClick={() => void restaurerProjetServeur(repoId, true)}
                className="shrink-0 rounded-lg border border-orange-500/40 bg-slate-900/70 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-cyan-400/60"
              >
                Réessayer
              </button>
            )}
          </div>
        )}

        {/* 1. Header : badge, logo, titre dégradé et sous-titre */}
        <header className="animate-fade-in-up mb-10 flex flex-col items-center text-center">
          <span className="gold-badge mb-5 inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-medium tracking-wide backdrop-blur-md">
            <span className="gold-dot h-2 w-2 rounded-full" />
            Agent IA · Hackathon ISI 2026
          </span>

          <div className="flex items-center gap-3.5">
            <div className="gold-icon-box flex h-12 w-12 items-center justify-center rounded-2xl border backdrop-blur-md">
              <IconeGenius className="h-7 w-7" />
            </div>
            <h1 className="gold-title-gradient bg-clip-text text-4xl font-bold tracking-tight text-transparent sm:text-5xl">
              GENIUS AI
            </h1>
          </div>

          <p className="mt-4 max-w-2xl text-base text-slate-300 sm:text-lg">
            L&apos;agent intelligent pour comprendre, analyser et faire évoluer ton code
          </p>
          <span aria-hidden="true" className="gold-hairline mt-5 h-px w-40 rounded-full" />
        </header>

        {/* Zone d'upload professionnelle + Carte Projet actif */}
        <section
          className="animate-fade-in-up mb-5 space-y-3"
          style={{ animationDelay: "60ms" }}
        >
          <input
            ref={inputZipRef}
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

          {/* 1. Pendant l'upload : barre de progression + étapes */}
          {uploadEnCours ? (
            <div className="rounded-2xl border border-cyan-500/40 bg-slate-900/70 p-5 shadow-2xl backdrop-blur-xl">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-cyan-400 border-t-transparent" />
                  <div>
                    <p className="text-sm font-semibold text-cyan-200">
                      Analyse du projet en cours...
                    </p>
                    {nomArchive && (
                      <p className="font-mono text-xs text-slate-400">{nomArchive}</p>
                    )}
                  </div>
                </div>
                <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 font-mono text-xs text-cyan-300">
                  {Math.round(((etapeUpload + 1) / ETAPES_UPLOAD.length) * 100)}%
                </span>
              </div>

              {/* Barre de progression */}
              <div className="mb-4 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-blue-500 to-cyan-400 transition-all duration-500"
                  style={{
                    width: `${((etapeUpload + 1) / ETAPES_UPLOAD.length) * 100}%`,
                  }}
                />
              </div>

              {/* Étapes : Envoi → Extraction → Indexation → Prêt */}
              <div className="grid grid-cols-4 gap-2 text-center text-xs">
                {ETAPES_UPLOAD.map((etape, idx) => {
                  const terminee = idx < etapeUpload;
                  const active = idx === etapeUpload;
                  return (
                    <div
                      key={etape}
                      className={`rounded-lg border px-2 py-1.5 transition ${
                        terminee
                          ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                          : active
                            ? "border-cyan-400/50 bg-cyan-500/15 font-medium text-cyan-200"
                            : "border-slate-800 bg-slate-950/50 text-slate-500"
                      }`}
                    >
                      {etape}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : projetCharge ? (
            /* 2. Après upload : carte succès verte */
            <div className="flex flex-col justify-between gap-4 rounded-2xl border border-emerald-500/40 bg-emerald-950/25 p-5 shadow-2xl backdrop-blur-xl sm:flex-row sm:items-center">
              <div className="flex items-center gap-3.5">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-emerald-400/40 bg-emerald-500/20 text-emerald-300">
                  <IconeCheck className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-emerald-200">
                    {nomArchive ?? projetCharge.repo_id}
                  </p>
                  <p className="mt-0.5 font-mono text-xs text-emerald-300/80">
                    {projetCharge.nb_fichiers} fichier{projetCharge.nb_fichiers > 1 ? "s" : ""} ·{" "}
                    {projetCharge.nb_chunks} chunk{projetCharge.nb_chunks > 1 ? "s" : ""} indexé
                    {projetCharge.nb_chunks > 1 ? "s" : ""}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => inputZipRef.current?.click()}
                className="shrink-0 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-2 text-xs font-medium text-emerald-200 transition hover:border-emerald-400 hover:bg-emerald-500/25"
              >
                Remplacer le projet
              </button>
            </div>
          ) : (
            /* 3. État initial : carte dédiée drag & drop */
            <div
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
              onClick={() => inputZipRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  inputZipRef.current?.click();
                }
              }}
              className={`flex cursor-pointer flex-col justify-between gap-4 rounded-2xl border-2 border-dashed p-5 shadow-2xl backdrop-blur-xl transition sm:flex-row sm:items-center ${
                glisserActif
                  ? "animate-pulse border-cyan-400 bg-cyan-500/15"
                  : "border-slate-700/60 bg-slate-900/60 hover:border-cyan-500/50 hover:bg-slate-900/75"
              }`}
            >
              <div className="flex items-center gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 to-cyan-500 text-white shadow-lg shadow-cyan-500/25">
                  <IconeUpload className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">
                    Déposer un projet
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Archive .zip · max 50 Mo · indexation automatique
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  inputZipRef.current?.click();
                }}
                className="shrink-0 rounded-xl border border-slate-600/70 bg-slate-800/80 px-4 py-2 text-xs font-medium text-slate-200 transition hover:border-cyan-400/60 hover:bg-slate-800 hover:text-cyan-200"
              >
                Choisir un fichier .zip
              </button>
            </div>
          )}

          {erreurUpload && (
            <div
              role="alert"
              className="rounded-xl border border-red-500/40 bg-red-950/60 px-4 py-2.5 text-xs text-red-200"
            >
              <strong className="font-semibold text-red-300">Erreur upload :</strong>{" "}
              {erreurUpload}
            </div>
          )}

          {/* 4. Carte « Projet actif » avec repo_id + bouton « Voir l'arborescence » */}
          <div className="gold-active-card flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-700/50 bg-slate-900/60 px-5 py-3 backdrop-blur-xl">
            <div className="flex items-center gap-2.5 text-xs">
              <span className="gold-dot h-2 w-2 rounded-full" />
              <span className="text-slate-400">Projet actif :</span>
              <span className="rounded-lg border border-slate-700/70 bg-slate-950/70 px-2.5 py-1 font-mono font-medium text-cyan-300">
                {repoId || "Aucun projet — envoyez un ZIP"}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {repoId && !afficherResultatsProjet && !projetCharge && (
                <button
                  type="button"
                  onClick={() => {
                    setAfficherResultatsProjet(true);
                    setTimeout(() => {
                      resultatsAnchorRef.current?.scrollIntoView({
                        behavior: "smooth",
                        block: "start",
                      });
                    }, 80);
                  }}
                  className="gold-badge inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-xs font-medium transition hover:opacity-90"
                >
                  <span>Ouvrir les résultats (6 onglets)</span>
                </button>
              )}
              <button
                type="button"
                disabled={!repoId}
                onClick={() => void handleVoirArborescence()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700/70 bg-slate-950/60 px-3.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-cyan-400/60 hover:bg-slate-800 hover:text-cyan-200 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <IconeFichier className="h-3.5 w-3.5 text-cyan-400" />
                <span>Voir l&apos;arborescence</span>
              </button>
            </div>
          </div>
        </section>

        {/* 2. Barre de question */}
        <section
          className="gold-hover-border animate-fade-in-up rounded-2xl border border-slate-700/60 bg-slate-900/70 p-3 shadow-2xl backdrop-blur-xl transition-colors sm:p-4"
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
              placeholder={
                !repoId || repoId === "test1"
                  ? "Pose ta question sur le projet Laravel..."
                  : `Pose ta question sur le projet ${depotActif.nom.replace(/\.zip$/i, "")}...`
              }
              disabled={chargement || !repoId}
              className="flex-1 rounded-xl border border-slate-700/60 bg-slate-950/70 px-4 py-3.5 text-sm text-slate-100 placeholder-slate-400 outline-none transition focus:border-cyan-400/70 focus:ring-2 focus:ring-cyan-500/30 disabled:opacity-60 sm:text-base"
            />
            <button
              type="submit"
              disabled={chargement || !repoId}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-500 to-cyan-500 px-7 py-3.5 text-sm font-semibold text-white shadow-lg shadow-blue-500/20 transition duration-200 hover:from-blue-400 hover:to-cyan-400 hover:shadow-[0_0_24px_rgba(34,211,238,0.45)] focus:outline-none focus:ring-2 focus:ring-cyan-400/60 disabled:cursor-not-allowed disabled:opacity-60 sm:text-base"
            >
              {chargement ? "Analyse..." : "Analyser"}
            </button>
          </form>
        </section>

        {/* Indicateur de chargement discret pendant l'attente */}
        {chargement && (
          <div className="animate-fade-in-up mt-6 flex items-center gap-3 rounded-2xl border border-cyan-500/30 bg-slate-900/65 px-5 py-4 shadow-xl backdrop-blur-xl">
            <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-cyan-400 border-t-transparent" aria-hidden="true" />
            <span className="text-sm text-slate-200">Analyse en cours…</span>
          </div>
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

        {/* Vue dédiée lorsqu'un résultat est rouvert depuis le volet d'historique */}
        {traitementSelectionne && (
          <section className="animate-fade-in-up mt-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cyan-500/35 bg-cyan-950/30 px-4 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2 text-cyan-100">
                  <IconeHistorique className="h-3.5 w-3.5 text-cyan-400" />
                  <span>
                    Résultat rouvert ·{" "}
                    <span className="font-mono text-cyan-300">
                      {formaterDateComplete(traitementSelectionne.date)}
                    </span>
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${styleStatutSel.badge}`}
                  >
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 rounded-full ${styleStatutSel.dot}`}
                    />
                    <span>{styleStatutSel.label}</span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleRevenirConversation}
                  className="rounded-lg border border-slate-700/80 bg-slate-900/70 px-3 py-1 font-medium text-slate-200 transition hover:border-cyan-400/60 hover:text-cyan-200"
                >
                  Voir toute la conversation
                </button>
              </div>

              <div className="flex items-start justify-between gap-2 rounded-xl border border-slate-700/60 bg-slate-900/75 px-4 py-3 text-sm text-slate-100">
                <div className="min-w-0">
                  <span className="mr-2 font-mono text-[11px] font-semibold uppercase text-cyan-400">
                    Question
                  </span>
                  <span>{traitementSelectionne.question}</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleSupprimerMessage(traitementSelectionne.id)}
                  aria-label={`Supprimer l'analyse ${titreSel}`}
                  title="Supprimer ce traitement"
                  className="shrink-0 rounded-md p-1 text-slate-500 transition hover:bg-red-950/60 hover:text-red-300"
                >
                  <IconeTrash className="h-3.5 w-3.5" />
                </button>
              </div>

              {statutSel === "echoue" ? (
                <div
                  role="alert"
                  className="space-y-3 rounded-2xl border border-red-500/45 bg-red-950/40 p-5 text-sm text-red-100 shadow-xl"
                >
                  <div className="flex items-center gap-2 text-red-300">
                    <IconeErreurRond className="h-5 w-5 shrink-0" />
                    <h2 className="font-bold">Analyse échouée</h2>
                  </div>
                  <p className="text-red-200">
                    {traitementSelectionne.erreur ??
                      "Une erreur est survenue lors de ce traitement."}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setQuestion(traitementSelectionne.question);
                      setTraitementSelectionneId(null);
                    }}
                    className="rounded-xl border border-red-400/50 bg-red-500/15 px-3.5 py-2 text-xs font-medium text-red-100 transition hover:bg-red-500/25"
                  >
                    Réutiliser la question
                  </button>
                </div>
              ) : statutSel === "en_cours" ? (
                <div className="rounded-2xl border border-cyan-500/40 bg-slate-900/70 p-5 text-sm text-cyan-200 shadow-xl">
                  <div className="flex items-center gap-3">
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-cyan-400 border-t-transparent" />
                    <span>Ce traitement est toujours en cours d&apos;exécution...</span>
                  </div>
                </div>
              ) : (
                <article
                  className={`rounded-2xl border p-6 shadow-2xl backdrop-blur-xl sm:p-7 ${styleOutilSel.carte}`}
                >
                  <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-700/50 pb-4">
                    <div className="flex items-center gap-3">
                      <div
                        className={`flex h-9 w-9 items-center justify-center rounded-xl border ${styleOutilSel.iconeBox}`}
                      >
                        {traitementSelectionne.outil === "analyser_erreur" ? (
                          <IconeAlerte className="h-5 w-5" />
                        ) : (
                          <IconeGenius className="h-5 w-5" />
                        )}
                      </div>
                      <div>
                        <h2 className={`text-[18px] font-bold ${styleOutilSel.titreCouleur}`}>
                          Réponse de l&apos;agent
                        </h2>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopierReponse(
                            traitementSelectionne.reponse,
                            traitementSelectionne.id
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700/70 bg-slate-950/60 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-500 hover:bg-slate-800 hover:text-slate-100"
                      >
                        {estCopieSel ? (
                          <>
                            <IconeCheck className="h-3.5 w-3.5 text-emerald-400" />
                            <span className="text-emerald-300">Copié !</span>
                          </>
                        ) : (
                          <>
                            <IconeCopier className="h-3.5 w-3.5 text-slate-400" />
                            <span>Copier la réponse</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleExporterReponse(traitementSelectionne)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700/70 bg-slate-950/60 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-cyan-400/60 hover:bg-slate-800 hover:text-cyan-200"
                      >
                        <IconeTelecharger className="h-3.5 w-3.5 text-cyan-400" />
                        <span>Exporter la réponse</span>
                      </button>
                    </div>
                  </div>

                  <ReponseFormatee
                    texte={traitementSelectionne.reponse}
                    etapeBadgeClass={styleOutilSel.etapeBadge}
                  />

                  {sourcesSel.length > 0 && (
                    <div className="mt-7 border-t border-slate-700/50 pt-5">
                      <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
                        Sources
                      </h3>
                      <div className="flex flex-wrap gap-2.5">
                        {sourcesSel.map((source, index) => {
                          const label = `${source.file}:${source.start_line}-${source.end_line}`;
                          const estActive =
                            sourceActive?.file === source.file &&
                            sourceActive?.start_line === source.start_line &&
                            sourceActive?.end_line === source.end_line;

                          return (
                            <button
                              key={`${traitementSelectionne.id}-${label}-${index}`}
                              type="button"
                              onClick={() =>
                                handleOuvrirSource({
                                  ...source,
                                  outil: traitementSelectionne.outil ?? undefined,
                                  erreur: traitementSelectionne.outil === "analyser_erreur",
                                })
                              }
                              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 font-mono text-xs transition duration-200 hover:scale-105 hover:border-cyan-400 ${
                                estActive
                                  ? "border-cyan-400 bg-blue-500/25 text-cyan-200 shadow-lg shadow-blue-500/20"
                                  : "border-slate-700/70 bg-slate-950/60 text-slate-200 hover:bg-slate-800/80"
                              }`}
                            >
                              <IconeFichier className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                              <span>{source.file}</span>
                              <span className="rounded-md border border-slate-700/70 bg-slate-900/80 px-1.5 py-0.5 text-[11px] text-cyan-300">
                                L.{source.start_line}
                                {source.end_line !== source.start_line
                                  ? `-${source.end_line}`
                                  : ""}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </article>
              )}
            </section>
        )}

        {/* Historique des échanges précédents du dépôt actif */}
        {!traitementSelectionne && messagesPrecedents.length > 0 && (
          <section className="mt-6 space-y-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Échanges précédents ({messagesPrecedents.length})
            </p>
            {messagesPrecedents.map((msg) => {
              const styleMsg =
                (msg.outil && STYLES_OUTILS[msg.outil]) ||
                STYLES_OUTILS.chercher_code;
              const estCopieMsg = idCopieActif === msg.id;

              return (
                <div key={msg.id} className="animate-fade-in-up space-y-2.5">
                  <div className="flex items-start justify-between gap-2 rounded-xl border border-slate-700/60 bg-slate-900/70 px-4 py-3 text-sm text-slate-100">
                    <div className="min-w-0">
                      <span className="mr-2 font-mono text-[11px] font-semibold uppercase text-cyan-400">
                        Question
                      </span>
                      <span>{msg.question}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSupprimerMessage(msg.id)}
                      title="Supprimer cet échange"
                      className="shrink-0 rounded-md p-1 text-slate-500 transition hover:bg-red-950/60 hover:text-red-300"
                    >
                      <IconeTrash className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <article
                    className={`rounded-2xl border p-5 shadow-xl backdrop-blur-xl ${styleMsg.carte}`}
                  >
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-700/50 pb-3">
                      <div className="flex items-center gap-2.5">
                        <span className={`text-sm font-bold ${styleMsg.titreCouleur}`}>
                          Réponse de l&apos;agent
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleCopierReponse(msg.reponse, msg.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700/70 bg-slate-950/60 px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:border-slate-500 hover:bg-slate-800 hover:text-slate-100"
                        >
                          {estCopieMsg ? (
                            <>
                              <IconeCheck className="h-3 w-3 text-emerald-400" />
                              <span className="text-emerald-300">Copié</span>
                            </>
                          ) : (
                            <>
                              <IconeCopier className="h-3 w-3 text-slate-400" />
                              <span>Copier</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExporterReponse(msg)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700/70 bg-slate-950/60 px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:border-cyan-400/60 hover:bg-slate-800 hover:text-cyan-200"
                        >
                          <IconeTelecharger className="h-3 w-3 text-cyan-400" />
                          <span>.txt</span>
                        </button>
                      </div>
                    </div>

                    <ReponseFormatee
                      texte={msg.reponse}
                      etapeBadgeClass={styleMsg.etapeBadge}
                    />

                    {msg.sources.length > 0 && (
                      <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-700/50 pt-3">
                        {msg.sources.map((source, idx) => (
                          <button
                            key={`${msg.id}-${source.file}-${idx}`}
                            type="button"
                            onClick={() =>
                              handleOuvrirSource({
                                ...source,
                                outil: msg.outil ?? undefined,
                                erreur: msg.outil === "analyser_erreur",
                              })
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/70 bg-slate-950/60 px-2.5 py-1 font-mono text-[11px] text-slate-200 transition hover:scale-105 hover:border-cyan-400"
                          >
                            <IconeFichier className="h-3 w-3 shrink-0 text-cyan-400" />
                            <span>{source.file}</span>
                            <span className="text-cyan-300">
                              L.{source.start_line}
                              {source.end_line !== source.start_line
                                ? `-${source.end_line}`
                                : ""}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </article>
                </div>
              );
            })}
          </section>
        )}

        {/* 3. Zone de réponse */}
        {!traitementSelectionne && reponse !== null && (
          <section className="animate-fade-in-up mt-6 space-y-3">
            {dernierMessage?.question && (
              <div className="flex items-start justify-between gap-2 rounded-xl border border-slate-700/60 bg-slate-900/75 px-4 py-3 text-sm text-slate-100">
                <div className="min-w-0">
                  <span className="mr-2 font-mono text-[11px] font-semibold uppercase text-cyan-400">
                    Question
                  </span>
                  <span>{dernierMessage.question}</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleSupprimerMessage(dernierMessage.id)}
                  title="Supprimer cet échange"
                  className="shrink-0 rounded-md p-1 text-slate-500 transition hover:bg-red-950/60 hover:text-red-300"
                >
                  <IconeTrash className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Card réponse (sans détail d'exécution : uniquement la réponse et ses sources cliquables) */}
            {(() => {
              const styleOutil =
                (outilUtilise && STYLES_OUTILS[outilUtilise]) ||
                STYLES_OUTILS.chercher_code;

              return (
                <article
                  className={`rounded-2xl border p-6 shadow-2xl backdrop-blur-xl sm:p-7 ${styleOutil.carte}`}
                >
                  <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-700/50 pb-4">
                    <div className="flex items-center gap-3">
                      <div
                        className={`flex h-9 w-9 items-center justify-center rounded-xl border ${styleOutil.iconeBox}`}
                      >
                        {outilUtilise === "analyser_erreur" ? (
                          <IconeAlerte className="h-5 w-5" />
                        ) : (
                          <IconeGenius className="h-5 w-5" />
                        )}
                      </div>
                      <h2 className={`text-[18px] font-bold ${styleOutil.titreCouleur}`}>
                        Réponse de l&apos;agent
                      </h2>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopierReponse()}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700/70 bg-slate-950/60 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-500 hover:bg-slate-800 hover:text-slate-100"
                      >
                        {copieEffectuee ? (
                          <>
                            <IconeCheck className="h-3.5 w-3.5 text-emerald-400" />
                            <span className="text-emerald-300">Copié !</span>
                          </>
                        ) : (
                          <>
                            <IconeCopier className="h-3.5 w-3.5 text-slate-400" />
                            <span>Copier la réponse</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleExporterReponse(dernierMessage ?? undefined)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700/70 bg-slate-950/60 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-cyan-400/60 hover:bg-slate-800 hover:text-cyan-200"
                      >
                        <IconeTelecharger className="h-3.5 w-3.5 text-cyan-400" />
                        <span>Exporter la réponse</span>
                      </button>
                    </div>
                  </div>

                  <ReponseFormatee
                    texte={reponse}
                    etapeBadgeClass={styleOutil.etapeBadge}
                  />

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
                              className={`animate-fade-in-up inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 font-mono text-xs transition duration-200 hover:scale-105 hover:border-cyan-400 ${
                                estActive
                                  ? "border-cyan-400 bg-blue-500/25 text-cyan-200 shadow-lg shadow-blue-500/20"
                                  : "border-slate-700/70 bg-slate-950/60 text-slate-200 hover:bg-slate-800/80"
                              }`}
                            >
                              <IconeFichier className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                              <span>{source.file}</span>
                              <span className="rounded-md border border-slate-700/70 bg-slate-900/80 px-1.5 py-0.5 text-[11px] text-cyan-300">
                                L.{source.start_line}
                                {source.end_line !== source.start_line
                                  ? `-${source.end_line}`
                                  : ""}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </article>
              );
            })()}
          </section>
        )}

        <div ref={finConversationRef} />

        {/* Section « Résultats du projet » (6 onglets) affichée automatiquement après import ZIP */}
        <div ref={resultatsAnchorRef} />
        {Boolean(repoId) && (afficherResultatsProjet || projetCharge !== null) && (
          <ProjectResultsTabs
            key={repoId}
            apiUrl={API_URL}
            depot={depotActif}
            treeData={treeData}
            chargementTree={chargementTree}
            erreurTree={erreurTree}
            conversation={conversationActive}
            analysesPersistees={analysesParDepot[repoId] ?? []}
            activeJobs={activeJobsParDepot[repoId] ?? []}
            ongletActif={ongletActif}
            onChangeOnglet={handleChangeOnglet}
            chargementChatPrincipal={chargement}
            erreurChatPrincipal={erreur}
            onRechargerTree={() => void chargerArborescenceSilencieuse(repoId)}
            onAnalysesUpdated={(nextAnalyses) =>
              setAnalysesParDepot((prev) => ({ ...prev, [repoId]: nextAnalyses }))
            }
            onEnvoyerQuestionAssistant={executerQuestionAgent}
            onOuvrirSource={(src) => void handleOuvrirSource(src)}
            renderMarkdown={(texte) => (
              <ReponseFormatee
                texte={texte}
                etapeBadgeClass={STYLES_OUTILS.chercher_code.etapeBadge}
              />
            )}
          />
        )}

        {/* Barre d'actions de conversation */}
        {conversationActive.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 px-1 text-xs">
            <span className="text-slate-400">
              {nbQuestionsDepot} question{nbQuestionsDepot > 1 ? "s" : ""} posée
              {nbQuestionsDepot > 1 ? "s" : ""} sur{" "}
              <span className="font-mono text-cyan-300">{depotActif.nom}</span>
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExporterConversation}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700/70 bg-slate-900/70 px-3 py-1.5 font-medium text-slate-200 transition hover:border-cyan-400/60 hover:bg-slate-800 hover:text-cyan-200"
              >
                <IconeTelecharger className="h-3.5 w-3.5 text-cyan-400" />
                <span>Exporter la conversation</span>
              </button>
              <button
                type="button"
                onClick={(e) => demanderViderHistorique(repoId, e)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700/70 bg-slate-900/70 px-3 py-1.5 font-medium text-slate-300 transition hover:border-red-400/50 hover:bg-red-950/40 hover:text-red-200"
              >
                <IconeTrash className="h-3.5 w-3.5" />
                <span>Supprimer l&apos;historique</span>
              </button>
            </div>
          </div>
        )}

        {/* 5. Footer discret */}
        <footer className="mt-auto space-y-2 pt-12 text-center text-xs text-slate-500">
          <div aria-hidden="true" className="gold-hairline mx-auto mb-3 h-px w-32 rounded-full" />
          <p className="font-medium text-slate-400">
            <span className="gold-text">GENIUS AI</span> — Hackathon Agents IA ISI 2026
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
            className="theme-overlay absolute inset-0 bg-slate-950/60 backdrop-blur-sm transition-opacity duration-300"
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
                className="shrink-0 rounded-xl border border-slate-700/70 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:bg-slate-800 hover:text-slate-100"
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
                      const estErreur =
                        sourceActive.outil === "analyser_erreur" ||
                        sourceActive.erreur === true;

                      return (
                        <div
                          key={numeroLigne}
                          ref={
                            numeroLigne === sourceActive.start_line
                              ? ligneSurligneeRef
                              : undefined
                          }
                          className={`flex rounded-sm px-2 transition-colors duration-300 ${
                            estSurlignee
                              ? estErreur
                                ? "border-l-2 border-l-red-500 bg-red-500/20 hover:bg-red-500/30"
                                : "border-l-2 border-cyan-400 bg-blue-500/15 hover:bg-blue-500/25"
                              : "border-l-2 border-transparent hover:bg-slate-900/70"
                          }`}
                        >
                          <span className="mr-4 w-10 shrink-0 select-none text-right text-slate-500">
                            {numeroLigne}
                          </span>
                          <span
                            className={`whitespace-pre ${
                              estSurlignee && estErreur ? "text-red-200" : "text-slate-200"
                            }`}
                          >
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

      {/* Panneau latéral d'arborescence du projet actif (GET /repo/{repoId}/tree) */}
      {treeOuvert && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            onClick={() => setTreeOuvert(false)}
            aria-hidden="true"
            className="theme-overlay absolute inset-0 bg-slate-950/60 backdrop-blur-sm transition-opacity duration-300"
          />

          <aside
            role="dialog"
            aria-label={`Arborescence de ${repoId}`}
            className="animate-slide-in-right relative z-10 flex h-full w-full max-w-xl flex-col border-l border-slate-700/60 bg-slate-950/95 shadow-2xl backdrop-blur-xl"
          >
            <div className="flex items-center justify-between gap-4 border-b border-slate-800 px-5 py-4">
              <div className="min-w-0">
                <p className="font-mono text-sm font-semibold text-cyan-300">
                  Arborescence · {repoId}
                </p>
                {treeData && (
                  <p className="text-xs text-slate-400">
                    {treeData.files.length} fichier{treeData.files.length > 1 ? "s" : ""} ·{" "}
                    {treeData.nb_chunks} chunk{treeData.nb_chunks > 1 ? "s" : ""}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setTreeOuvert(false)}
                className="shrink-0 rounded-xl border border-slate-700/70 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:bg-slate-800 hover:text-slate-100"
              >
                Fermer
              </button>
            </div>

            <div className="flex-1 overflow-auto p-4">
              {chargementTree && (
                <div className="flex items-center gap-3 p-2 text-sm text-cyan-300">
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-cyan-400 border-t-transparent" />
                  <span>Chargement de l&apos;arborescence...</span>
                </div>
              )}

              {erreurTree && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-500/40 bg-red-950/60 px-4 py-3 text-xs text-red-200"
                >
                  {erreurTree}
                </div>
              )}

              {!chargementTree && !erreurTree && treeData && (
                <div className="space-y-3">
                  <input
                    type="text"
                    value={filtreArbre}
                    onChange={(e) => setFiltreArbre(e.target.value)}
                    placeholder="Rechercher un fichier..."
                    className="w-full rounded-xl border border-slate-700/70 bg-slate-900/70 px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-400 outline-none transition focus:border-cyan-400/70 focus:ring-1 focus:ring-cyan-500/30"
                  />

                  {fichiersArbreFiltres.length === 0 ? (
                    <p className="px-2 py-4 text-center text-xs text-slate-500">
                      Aucun fichier trouvé pour « {filtreArbre} ».
                    </p>
                  ) : (
                    <ul className="space-y-1 font-mono text-xs">
                      {fichiersArbreFiltres.map((chemin) => (
                        <li key={chemin}>
                          <button
                            type="button"
                            onClick={() => {
                              setTreeOuvert(false);
                              void handleOuvrirSource({
                                file: chemin,
                                start_line: 1,
                                end_line: 1,
                              });
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-slate-300 transition hover:bg-slate-800/80 hover:text-cyan-300"
                          >
                            <IconeFichier className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                            <span className="truncate">{chemin}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
      {/* Modale native <dialog> de confirmation de suppression */}
      <ConfirmDeleteDialog
        open={modalSuppression !== null}
        titre={configModalSuppression.titre}
        description={configModalSuppression.description}
        detailIrreversible={configModalSuppression.detailIrreversible}
        libelleAnnuler="Annuler"
        libelleConfirmer="Supprimer"
        onConfirm={handleConfirmerModalSuppression}
        onCancel={() => setModalSuppression(null)}
        returnFocusRef={triggerSuppressionRef}
      />

      {/* Notification accessible (confirmation, erreur ou « Annuler » après suppression) */}
      <ToastNotification
        notification={notification}
        onDismiss={fermerNotification}
      />
    </div>
  );
}
