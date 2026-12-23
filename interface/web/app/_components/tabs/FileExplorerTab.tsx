"use client";

import { useMemo, useState } from "react";
import {
  ArbreNoeud,
  Source,
  TreeResponse,
  construireArbre,
  estExcluDeLaRecherche,
} from "../../_lib/projectAnalysis";

interface FileExplorerTabProps {
  apiUrl: string;
  repoId: string;
  treeData: TreeResponse | null;
  chargementTree: boolean;
  erreurTree: string | null;
  fichiersUtilises: Map<string, Source[]>;
  fichierInitial?: string | null;
}

export function FileExplorerTab({
  apiUrl,
  repoId,
  treeData,
  chargementTree,
  erreurTree,
  fichiersUtilises,
  fichierInitial,
}: FileExplorerTabProps) {
  const [recherche, setRecherche] = useState("");
  const [dossiersOuverts, setDossiersOuverts] = useState<Set<string>>(() => new Set());
  const [fichierSelectionne, setFichierSelectionne] = useState<string | null>(
    fichierInitial ?? null
  );
  const [contenu, setContenu] = useState("");
  const [chargementFichier, setChargementFichier] = useState(false);
  const [erreurFichier, setErreurFichier] = useState<string | null>(null);

  const fichiers = useMemo(() => treeData?.files ?? [], [treeData]);
  const fichiersFiltres = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    if (!q) return fichiers;
    return fichiers.filter((f) => f.toLowerCase().includes(q));
  }, [fichiers, recherche]);

  const arbre = useMemo(() => construireArbre(fichiersFiltres), [fichiersFiltres]);

  // Charge un fichier réel via GET /repo/{repoId}/file?path=...
  const ouvrirFichier = async (chemin: string) => {
    setFichierSelectionne(chemin);
    setChargementFichier(true);
    setErreurFichier(null);
    setContenu("");

    try {
      const res = await fetch(
        `${apiUrl}/repo/${repoId}/file?path=${encodeURIComponent(chemin)}`
      );
      if (!res.ok) {
        let message = `Impossible de charger le fichier (${res.status}).`;
        try {
          const data = (await res.json()) as { detail?: string };
          if (data.detail) message = data.detail;
        } catch {
          // Conserve le message par défaut
        }
        throw new Error(message);
      }
      const texte = await res.text();
      setContenu(texte);
    } catch (err) {
      setErreurFichier(
        err instanceof Error ? err.message : "Erreur lors de la lecture du fichier."
      );
    } finally {
      setChargementFichier(false);
    }
  };

  const toggleDossier = (chemin: string) => {
    setDossiersOuverts((prev) => {
      const next = new Set(prev);
      if (next.has(chemin)) {
        next.delete(chemin);
      } else {
        next.add(chemin);
      }
      return next;
    });
  };

  const toutDeplier = () => {
    const tous = new Set<string>();
    const collecter = (noeuds: ArbreNoeud[]) => {
      for (const n of noeuds) {
        if (n.type === "dossier") {
          tous.add(n.chemin);
          if (n.enfants) collecter(n.enfants);
        }
      }
    };
    collecter(arbre);
    setDossiersOuverts(tous);
  };

  const toutReplier = () => setDossiersOuverts(new Set());

  const renderNoeuds = (noeuds: ArbreNoeud[], niveau = 0) =>
    noeuds.map((noeud) => {
      if (noeud.type === "dossier") {
        const estOuvert =
          recherche.trim().length > 0 || dossiersOuverts.has(noeud.chemin) || niveau === 0;

        return (
          <div key={noeud.chemin}>
            <button
              type="button"
              onClick={() => toggleDossier(noeud.chemin)}
              style={{ paddingLeft: `${8 + niveau * 14}px` }}
              className="flex w-full items-center gap-1.5 rounded-lg py-1.5 pr-2 text-left text-xs font-medium text-slate-200 transition hover:bg-slate-800/70"
            >
              <span className="w-3 shrink-0 font-mono text-[10px] text-slate-400">
                {estOuvert ? "▾" : "▸"}
              </span>
              <span className="text-amber-300" aria-hidden="true">
                {estOuvert ? "📂" : "📁"}
              </span>
              <span className="truncate">{noeud.nom}</span>
            </button>
            {estOuvert && noeud.enfants && (
              <div>{renderNoeuds(noeud.enfants, niveau + 1)}</div>
            )}
          </div>
        );
      }

      const estActif = fichierSelectionne === noeud.chemin;
      const utiliseDansAnalyse = fichiersUtilises.has(noeud.chemin);
      const excluRecherche = estExcluDeLaRecherche(noeud.chemin);

      return (
        <button
          key={noeud.chemin}
          type="button"
          onClick={() => void ouvrirFichier(noeud.chemin)}
          style={{ paddingLeft: `${22 + niveau * 14}px` }}
          className={`flex w-full items-center justify-between gap-2 rounded-lg py-1.5 pr-2 text-left font-mono text-xs transition ${
            estActif
              ? "bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/50"
              : utiliseDansAnalyse
                ? "bg-blue-500/10 text-blue-200 hover:bg-blue-500/20"
                : "text-slate-300 hover:bg-slate-800/70 hover:text-cyan-200"
          }`}
        >
          <span className="truncate">{noeud.nom}</span>
          <span className="flex shrink-0 items-center gap-1">
            {utiliseDansAnalyse && (
              <span
                title="Utilisé dans une analyse récente"
                className="h-2 w-2 rounded-full bg-cyan-400"
              />
            )}
            <span
              title={
                excluRecherche
                  ? "Présent dans l'arbre mais exclu par search.py"
                  : "Indexé et cherchable par l'agent"
              }
              className={`rounded px-1 py-0.5 text-[9px] font-sans font-medium ${
                excluRecherche
                  ? "bg-orange-500/15 text-orange-300"
                  : "bg-emerald-500/15 text-emerald-300"
              }`}
            >
              {excluRecherche ? "Filtré" : "Indexé"}
            </span>
          </span>
        </button>
      );
    });

  const lignes = contenu.split(/\r?\n/);
  const sourcesActives = fichierSelectionne
    ? fichiersUtilises.get(fichierSelectionne) ?? []
    : [];

  if (chargementTree) {
    return (
      <div className="flex items-center gap-2.5 py-10 text-sm text-cyan-300">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-cyan-400 border-t-transparent" />
        <span>Chargement de l&apos;arborescence du projet…</span>
      </div>
    );
  }

  if (erreurTree) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-red-500/40 bg-red-950/50 px-4 py-3 text-sm text-red-200"
      >
        {erreurTree}
      </div>
    );
  }

  if (fichiers.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-700/70 p-8 text-center text-sm text-slate-400">
        Aucun fichier indexé trouvé pour ce dépôt.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Légende compacte */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
              Indexé
            </span>
            <span>Cherchable par l&apos;agent</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="rounded bg-orange-500/15 px-1.5 py-0.5 text-[10px] text-orange-300">
              Filtré
            </span>
            <span>Exclu de la recherche (config/storage)</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-cyan-400" />
            <span>Utilisé dans une analyse</span>
          </span>
        </div>
        <span>{fichiersFiltres.length} / {fichiers.length} fichiers</span>
      </div>

      {/* Disposition VS Code : arborescence gauche + éditeur droite */}
      <div className="grid overflow-hidden rounded-2xl border border-slate-700/70 bg-slate-950/70 lg:grid-cols-[290px_minmax(0,1fr)]">
        {/* Panneau arborescence */}
        <div className="flex max-h-[540px] flex-col border-b border-slate-800 lg:border-b-0 lg:border-r">
          <div className="space-y-2 border-b border-slate-800 p-3">
            <input
              type="search"
              value={recherche}
              onChange={(e) => setRecherche(e.target.value)}
              placeholder="Rechercher un fichier…"
              aria-label="Rechercher un fichier dans le projet"
              className="w-full rounded-lg border border-slate-700/70 bg-slate-900 px-3 py-1.5 font-mono text-xs text-slate-100 placeholder-slate-400 outline-none focus:border-cyan-400/70"
            />
            <div className="flex items-center gap-2 text-[11px]">
              <button
                type="button"
                onClick={toutDeplier}
                className="text-cyan-300 hover:underline"
              >
                Tout déplier
              </button>
              <span className="text-slate-600">·</span>
              <button
                type="button"
                onClick={toutReplier}
                className="text-slate-400 hover:text-slate-200 hover:underline"
              >
                Tout replier
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-auto p-2">
            {arbre.length === 0 ? (
              <p className="p-3 text-center text-xs text-slate-500">
                Aucun fichier ne correspond à « {recherche} ».
              </p>
            ) : (
              renderNoeuds(arbre)
            )}
          </div>
        </div>

        {/* Panneau contenu fichier */}
        <div className="flex max-h-[540px] min-h-[320px] flex-col">
          {!fichierSelectionne ? (
            <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-xs text-slate-400">
              <p className="font-medium text-slate-200">
                Sélectionne un fichier dans l&apos;arborescence
              </p>
              <p className="mt-1 text-slate-500">
                Son contenu sera chargé directement depuis{" "}
                <code className="font-mono text-cyan-300">GET /repo/{repoId}/file</code>.
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/70 px-4 py-2.5">
                <p className="truncate font-mono text-xs font-semibold text-cyan-300">
                  {fichierSelectionne}
                </p>
                {sourcesActives.length > 0 && (
                  <span className="rounded-full border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-0.5 text-[10px] font-medium text-cyan-200">
                    {sourcesActives.length} passage{sourcesActives.length > 1 ? "s" : ""} cité
                    {sourcesActives.length > 1 ? "s" : ""}
                  </span>
                )}
              </div>

              <div className="flex-1 overflow-auto p-3 font-mono text-xs leading-6">
                {chargementFichier ? (
                  <div className="flex items-center gap-2 p-2 text-cyan-300">
                    <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-cyan-400 border-t-transparent" />
                    <span>Lecture du fichier…</span>
                  </div>
                ) : erreurFichier ? (
                  <div
                    role="alert"
                    className="rounded-xl border border-red-500/40 bg-red-950/50 p-3 text-red-200"
                  >
                    {erreurFichier}
                  </div>
                ) : (
                  <pre className="m-0">
                    <code>
                      {lignes.map((ligne, idx) => {
                        const num = idx + 1;
                        const estSurlignee = sourcesActives.some(
                          (s) => num >= s.start_line && num <= s.end_line
                        );
                        return (
                          <div
                            key={num}
                            className={`flex rounded-sm px-2 ${
                              estSurlignee
                                ? "border-l-2 border-cyan-400 bg-cyan-500/15"
                                : "border-l-2 border-transparent hover:bg-slate-800/50"
                            }`}
                          >
                            <span className="mr-4 w-10 shrink-0 select-none text-right text-slate-500">
                              {num}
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
            </>
          )}
        </div>
      </div>
    </div>
  );
}
