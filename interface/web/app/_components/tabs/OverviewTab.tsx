"use client";

import { ReactNode } from "react";
import {
  DepotInfo,
  FrameworkDetecte,
  LangageStat,
  TreeResponse,
  compterDossiers,
  estExcluDeLaRecherche,
  formaterTailleOctets,
} from "../../_lib/projectAnalysis";

interface OverviewTabProps {
  depot: DepotInfo;
  treeData: TreeResponse | null;
  chargementTree: boolean;
  erreurTree: string | null;
  langages: LangageStat[];
  frameworks: FrameworkDetecte[];
  chargementManifestes: boolean;
  resumeIa: string | null;
  chargementResume: boolean;
  erreurResume: string | null;
  onGenererResume: () => void;
  onRechargerTree: () => void;
  renderMarkdown: (texte: string) => ReactNode;
}

export function OverviewTab({
  depot,
  treeData,
  chargementTree,
  erreurTree,
  langages,
  frameworks,
  chargementManifestes,
  resumeIa,
  chargementResume,
  erreurResume,
  onGenererResume,
  onRechargerTree,
  renderMarkdown,
}: OverviewTabProps) {
  const fichiers = treeData?.files ?? [];
  const nbFichiers = fichiers.length > 0 ? fichiers.length : depot.nb_fichiers;
  const nbDossiers = compterDossiers(fichiers);
  const nbChunks = treeData?.nb_chunks ?? depot.nb_chunks ?? 0;
  const nbExclusRecherche = fichiers.filter(estExcluDeLaRecherche).length;
  const nbIndexablesRecherche = Math.max(0, fichiers.length - nbExclusRecherche);

  const etatIndexation = chargementTree
    ? { label: "Chargement…", classe: "border-cyan-500/40 bg-cyan-500/15 text-cyan-300" }
    : erreurTree
      ? { label: "Indisponible", classe: "border-red-500/40 bg-red-500/15 text-red-300" }
      : nbChunks > 0
        ? { label: "Indexé", classe: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300" }
        : { label: "Aucun chunk", classe: "border-orange-500/40 bg-orange-500/15 text-orange-300" };

  return (
    <div className="space-y-6">
      {/* En-tête projet + état d'indexation */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-700/60 bg-slate-950/60 p-4">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
            Projet actif
          </p>
          <h3 className="mt-0.5 truncate text-lg font-bold text-slate-100">
            {depot.nom}
          </h3>
          <p className="font-mono text-xs text-cyan-300">{depot.repo_id}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${etatIndexation.classe}`}
          >
            <span className="h-2 w-2 rounded-full bg-current" aria-hidden="true" />
            {etatIndexation.label}
          </span>
          {erreurTree && (
            <button
              type="button"
              onClick={onRechargerTree}
              className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1 text-xs text-slate-200 transition hover:border-cyan-400/60"
            >
              Réessayer
            </button>
          )}
        </div>
      </div>

      {/* Cartes statistiques réelles */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-700/60 bg-slate-950/55 p-4">
          <p className="text-xs text-slate-400">Fichiers retenus</p>
          <p className="mt-1.5 text-2xl font-bold text-slate-100">{nbFichiers}</p>
          <p className="mt-1 text-[11px] text-slate-500">
            {fichiers.length > 0
              ? `${nbIndexablesRecherche} cherchables · ${nbExclusRecherche} filtrés`
              : "En attente d'arborescence"}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-700/60 bg-slate-950/55 p-4">
          <p className="text-xs text-slate-400">Chunks indexés</p>
          <p className="mt-1.5 text-2xl font-bold text-cyan-300">{nbChunks}</p>
          <p className="mt-1 text-[11px] text-slate-500">
            Blocs de 60 lignes (ChromaDB)
          </p>
        </div>

        <div className="rounded-2xl border border-slate-700/60 bg-slate-950/55 p-4">
          <p className="text-xs text-slate-400">Dossiers</p>
          <p className="mt-1.5 text-2xl font-bold text-slate-100">{nbDossiers}</p>
          <p className="mt-1 text-[11px] text-slate-500">
            Hors dossiers exclus à l&apos;indexation
          </p>
        </div>

        <div className="rounded-2xl border border-slate-700/60 bg-slate-950/55 p-4">
          <p className="text-xs text-slate-400">Taille du ZIP</p>
          <p className="mt-1.5 text-xl font-bold text-slate-100">
            {depot.taille_zip !== undefined
              ? formaterTailleOctets(depot.taille_zip)
              : "—"}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {depot.taille_zip !== undefined
              ? "Mesurée lors de l'import"
              : "Non exposée par l'API"}
          </p>
        </div>
      </div>

      {/* Langages + Frameworks détectés */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-700/60 bg-slate-950/55 p-5">
          <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Langages détectés ({langages.length})
          </h4>
          {langages.length === 0 ? (
            <p className="text-xs text-slate-500">
              Aucun fichier disponible pour détecter les langages.
            </p>
          ) : (
            <div className="space-y-3">
              {langages.slice(0, 7).map((lang) => (
                <div key={lang.nom} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-200">{lang.nom}</span>
                    <span className="font-mono text-slate-400">
                      {lang.count} fichier{lang.count > 1 ? "s" : ""} · {lang.pourcentage}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full rounded-full ${lang.couleur}`}
                      style={{ width: `${Math.max(lang.pourcentage, 3)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-700/60 bg-slate-950/55 p-5">
          <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Frameworks &amp; bibliothèques détectés
          </h4>
          {chargementManifestes ? (
            <div className="flex items-center gap-2 text-xs text-cyan-300">
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-cyan-400 border-t-transparent" />
              <span>Lecture des manifestes (package.json, composer.json, requirements.txt)…</span>
            </div>
          ) : frameworks.length === 0 ? (
            <p className="text-xs leading-relaxed text-slate-500">
              Aucun framework ou bibliothèque identifié dans les manifestes trouvés
              (<code className="font-mono text-slate-400">composer.json</code>,{" "}
              <code className="font-mono text-slate-400">package.json</code>,{" "}
              <code className="font-mono text-slate-400">requirements.txt</code>).
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {frameworks.map((fw) => (
                <div
                  key={`${fw.source}-${fw.nom}`}
                  title={`Détecté dans ${fw.source}`}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-700/70 bg-slate-900/70 px-3 py-1.5 text-xs"
                >
                  <span className="font-semibold text-slate-100">{fw.nom}</span>
                  {fw.version && (
                    <span className="font-mono text-[10px] text-cyan-300">
                      {fw.version}
                    </span>
                  )}
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                    {fw.categorie}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Compréhension du projet par l'IA */}
      <div className="rounded-2xl border border-slate-700/60 border-l-4 border-l-cyan-400 bg-slate-950/60 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold text-slate-100">
              Compréhension du projet
            </h4>
            <p className="text-xs text-slate-400">
              Synthèse générée uniquement à partir des extraits indexés via{" "}
              <code className="font-mono text-cyan-300">POST /chat</code>
            </p>
          </div>
          <button
            type="button"
            disabled={chargementResume || nbChunks === 0}
            onClick={onGenererResume}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-500 to-cyan-500 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-blue-500/20 transition hover:from-blue-400 hover:to-cyan-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {chargementResume
              ? "Analyse en cours…"
              : resumeIa
                ? "Régénérer le résumé"
                : "Générer la synthèse IA"}
          </button>
        </div>

        {erreurResume && (
          <div
            role="alert"
            className="mb-3 rounded-xl border border-red-500/40 bg-red-950/50 px-3.5 py-2.5 text-xs text-red-200"
          >
            {erreurResume}
          </div>
        )}

        {chargementResume ? (
          <div className="flex items-center gap-2.5 py-4 text-xs text-cyan-300">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-cyan-400 border-t-transparent" />
            <span>GENIUS AI synthétise la structure du dépôt à partir des extraits indexés…</span>
          </div>
        ) : resumeIa ? (
          <div className="pt-2">{renderMarkdown(resumeIa)}</div>
        ) : (
          <p className="py-2 text-xs leading-relaxed text-slate-400">
            Clique sur « Générer la synthèse IA » pour demander à l&apos;agent de résumer
            l&apos;architecture et le fonctionnement général à partir des extraits réellement
            indexés dans ce dépôt.
          </p>
        )}
      </div>
    </div>
  );
}
