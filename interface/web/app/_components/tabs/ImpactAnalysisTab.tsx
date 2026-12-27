"use client";

import { useState } from "react";
import {
  GraviteProbleme,
  ResultatImpactParse,
  Source,
} from "../../_lib/projectAnalysis";

interface ImpactAnalysisTabProps {
  fichiers: string[];
  resultat: ResultatImpactParse | null;
  chargement: boolean;
  erreur: string | null;
  onLancerImpact: (fichierCible: string) => void;
  onOuvrirSource: (source: Source) => void;
}

const STYLES_RISQUE: Record<GraviteProbleme, string> = {
  critique: "border-red-500/50 bg-red-500/20 text-red-300",
  elevee: "border-orange-500/45 bg-orange-500/15 text-orange-300",
  moyenne: "border-amber-500/45 bg-amber-500/15 text-amber-300",
  faible: "border-cyan-500/40 bg-cyan-500/15 text-cyan-300",
  indeterminee: "border-slate-600/70 bg-slate-800/70 text-slate-300",
};

// Représentation graphique SVG réelle : cible au centre/gauche reliée aux fichiers dépendants
function GrapheImpactSvg({
  resultat,
  onOuvrirSource,
}: {
  resultat: ResultatImpactParse;
  onOuvrirSource: (source: Source) => void;
}) {
  const deps = resultat.dependances.slice(0, 10);
  if (deps.length === 0) return null;

  const width = 760;
  const rowH = 44;
  const height = Math.max(200, deps.length * rowH + 40);
  const cibleX = 140;
  const cibleY = height / 2;
  const depX = 520;
  const nomCibleCourt =
    resultat.fichierCible.split("/").pop() ?? resultat.fichierCible;

  return (
    <div className="overflow-x-auto rounded-2xl border border-slate-700/60 bg-slate-950/70 p-4">
      <div className="mb-2 flex items-center justify-between text-[11px] text-slate-400">
        <span>Graphe des dépendances détectées ({deps.length}{resultat.dependances.length > 10 ? ` / ${resultat.dependances.length}` : ""})</span>
        <span>Clique sur un fichier pour l&apos;ouvrir</span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full min-w-[540px]"
        role="img"
        aria-label={`Graphe d'impact pour ${resultat.fichierCible}`}
      >
        {deps.map((dep, idx) => {
          const y = 24 + idx * ((height - 48) / Math.max(deps.length - 1, 1));
          const midY = deps.length === 1 ? height / 2 : y;
          const couleurLien =
            dep.risque === "elevee"
              ? "#fb923c"
              : dep.risque === "moyenne"
                ? "#f59e0b"
                : "#38bdf8";

          const nomDep = dep.file.split("/").pop() ?? dep.file;
          const labelCourt = nomDep.length > 28 ? `${nomDep.slice(0, 25)}…` : nomDep;

          return (
            <g key={`${dep.file}-${idx}`}>
              <path
                d={`M ${cibleX + 95} ${cibleY} C ${cibleX + 190} ${cibleY}, ${depX - 180} ${midY}, ${depX - 110} ${midY}`}
                fill="none"
                stroke={couleurLien}
                strokeOpacity={0.65}
                strokeWidth={2}
              />
              <g
                className="cursor-pointer"
                onClick={() =>
                  onOuvrirSource({
                    file: dep.file,
                    start_line: dep.start_line,
                    end_line: dep.end_line,
                    outil: "analyser_impact",
                  })
                }
              >
                <rect
                  x={depX - 110}
                  y={midY - 15}
                  width={310}
                  height={30}
                  rx={8}
                  fill="var(--color-slate-900)"
                  stroke={couleurLien}
                  strokeOpacity={0.7}
                  strokeWidth={1.3}
                />
                <text
                  x={depX - 98}
                  y={midY + 4}
                  fontSize="11.5"
                  fontFamily="ui-monospace, monospace"
                  fill="var(--color-slate-100)"
                >
                  {labelCourt} (L.{dep.start_line})
                </text>
              </g>
            </g>
          );
        })}

        {/* Nœud cible */}
        <g
          className="cursor-pointer"
          onClick={() =>
            onOuvrirSource({
              file: resultat.fichierCible,
              start_line: 1,
              end_line: 1,
              outil: "analyser_impact",
            })
          }
        >
          <rect
            x={20}
            y={cibleY - 22}
            width={215}
            height={44}
            rx={12}
            fill="var(--color-cyan-500)"
            fillOpacity={0.22}
            stroke="var(--color-cyan-400)"
            strokeWidth={2}
          />
          <text
            x={127}
            y={cibleY - 3}
            textAnchor="middle"
            fontSize="9.5"
            fontWeight="600"
            fill="var(--color-cyan-300)"
          >
            FICHIER CIBLE
          </text>
          <text
            x={127}
            y={cibleY + 12}
            textAnchor="middle"
            fontSize="11.5"
            fontFamily="ui-monospace, monospace"
            fill="var(--color-slate-100)"
          >
            {nomCibleCourt.length > 24 ? `${nomCibleCourt.slice(0, 21)}…` : nomCibleCourt}
          </text>
        </g>
      </svg>
    </div>
  );
}

export function ImpactAnalysisTab({
  fichiers,
  resultat,
  chargement,
  erreur,
  onLancerImpact,
  onOuvrirSource,
}: ImpactAnalysisTabProps) {
  const [fichierCible, setFichierCible] = useState(fichiers[0] ?? "");
  const cibleActive = fichierCible || fichiers[0] || "";

  const fonctionsAffectees = Array.from(
    new Set(resultat?.dependances.flatMap((d) => d.fonctions ?? []) ?? [])
  );
  const nbRisqueEleve =
    resultat?.dependances.filter((d) => d.risque === "elevee" || d.risque === "critique")
      .length ?? 0;

  return (
    <div className="space-y-5">
      {/* Sélection cible + lancement réel */}
      <div className="rounded-2xl border border-slate-700/60 bg-slate-950/60 p-4">
        <div className="mb-3">
          <h4 className="text-sm font-bold text-slate-100">
            Analyser l&apos;impact d&apos;une modification (
            <code className="font-mono text-xs text-blue-300">analyser_impact</code>)
          </h4>
          <p className="text-xs text-slate-400">
            Identifie les fichiers qui importent, utilisent ou référencent la cible via
            l&apos;analyse statique réelle du dépôt.
          </p>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row">
          <select
            value={cibleActive}
            onChange={(e) => setFichierCible(e.target.value)}
            aria-label="Fichier cible pour l'analyse d'impact"
            className="min-w-0 flex-1 rounded-xl border border-slate-700/70 bg-slate-900 px-3 py-2.5 font-mono text-xs text-slate-100 outline-none focus:border-cyan-400/70"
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
            onClick={() => onLancerImpact(cibleActive)}
            className="shrink-0 rounded-xl bg-gradient-to-r from-blue-500 to-cyan-500 px-5 py-2.5 text-xs font-semibold text-white transition hover:from-blue-400 hover:to-cyan-400 disabled:opacity-50"
          >
            {chargement ? "Analyse…" : "Analyser l'impact"}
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

      {chargement ? (
        <div className="flex items-center gap-2.5 py-8 text-sm text-cyan-300">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-cyan-400 border-t-transparent" />
          <span>Recherche des dépendances et références de {cibleActive}…</span>
        </div>
      ) : !resultat ? (
        <div className="rounded-2xl border border-dashed border-slate-700/70 bg-slate-950/40 p-8 text-center text-xs text-slate-400">
          Choisis un fichier ci-dessus et lance l&apos;analyse d&apos;impact pour visualiser
          les dépendances et les risques potentiels.
        </div>
      ) : (
        <div className="space-y-5">
          {/* Résumé chiffré */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-700/60 bg-slate-950/55 p-3.5">
              <p className="text-[11px] text-slate-400">Élément analysé</p>
              <p className="mt-1 truncate font-mono text-xs font-semibold text-cyan-300" title={resultat.fichierCible}>
                {resultat.fichierCible}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-700/60 bg-slate-950/55 p-3.5">
              <p className="text-[11px] text-slate-400">Fichiers dépendants</p>
              <p className="mt-1 text-xl font-bold text-slate-100">{resultat.nbImpactes}</p>
            </div>
            <div className="col-span-2 rounded-2xl border border-slate-700/60 bg-slate-950/55 p-3.5 sm:col-span-1">
              <p className="text-[11px] text-slate-400">Risque élevé (import/use)</p>
              <p className={`mt-1 text-xl font-bold ${nbRisqueEleve > 0 ? "text-orange-300" : "text-emerald-300"}`}>
                {nbRisqueEleve}
              </p>
            </div>
          </div>

          {/* Graphe SVG des relations */}
          {resultat.dependances.length > 0 && (
            <GrapheImpactSvg resultat={resultat} onOuvrirSource={onOuvrirSource} />
          )}

          {/* Fonctions potentiellement affectées */}
          {fonctionsAffectees.length > 0 && (
            <div className="rounded-2xl border border-slate-700/60 bg-slate-950/55 p-4">
              <h5 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                Fonctions référencées détectées
              </h5>
              <div className="flex flex-wrap gap-2">
                {fonctionsAffectees.map((fn) => (
                  <span
                    key={fn}
                    className="rounded-lg border border-blue-500/35 bg-blue-500/15 px-2.5 py-1 font-mono text-xs text-blue-200"
                  >
                    {fn}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Liste détaillée des dépendances */}
          {resultat.dependances.length === 0 ? (
            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-5 text-xs text-emerald-300">
              Aucun autre fichier du dépôt ne semble importer, utiliser ou référencer{" "}
              <code className="font-mono font-semibold">{resultat.fichierCible}</code>.
            </div>
          ) : (
            <div className="space-y-2.5">
              <h5 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Fichiers potentiellement affectés ({resultat.dependances.length})
              </h5>
              {resultat.dependances.map((dep, idx) => (
                <div
                  key={`${dep.file}-${idx}`}
                  className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-700/60 bg-slate-950/60 p-3.5"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <button
                      type="button"
                      onClick={() =>
                        onOuvrirSource({
                          file: dep.file,
                          start_line: dep.start_line,
                          end_line: dep.end_line,
                          outil: "analyser_impact",
                        })
                      }
                      className="font-mono text-xs font-semibold text-cyan-300 hover:underline"
                    >
                      {dep.file}:{dep.start_line}
                      {dep.end_line !== dep.start_line ? `-${dep.end_line}` : ""}
                    </button>
                    <p className="text-xs text-slate-300">{dep.raison}</p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-medium capitalize ${STYLES_RISQUE[dep.risque]}`}
                  >
                    Risque {dep.risque}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Recommandations pratiques basées sur le résultat réel */}
          <div className="rounded-2xl border border-cyan-500/30 bg-cyan-950/25 p-4 text-xs leading-relaxed text-slate-200">
            <p className="mb-1 font-semibold text-cyan-300">Recommandations avant modification</p>
            <p>
              {resultat.nbImpactes === 0
                ? "Aucune dépendance directe détectée par regex : vérifie néanmoins les appels dynamiques (routes, événements, réflexion ou configuration)."
                : `Vérifie en priorité les ${nbRisqueEleve} fichier(s) liés par import/use/require avant de changer la signature ou le comportement de ${resultat.fichierCible}, puis lance des tests sur ces modules.`}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
