"use client";

import { ReactNode, useState } from "react";
import {
  GraviteProbleme,
  ProblemeCodeItem,
  Source,
  TypeProblemeCode,
} from "../../_lib/projectAnalysis";

interface CodeAnalysisTabProps {
  fichiers: string[];
  scoreQualite: number | null;
  cibleQualite: string | null;
  problemes: ProblemeCodeItem[];
  chargementQualite: boolean;
  erreurQualite: string | null;
  diagnosticErreur: { texte: string; sources: Source[]; message: string } | null;
  chargementErreur: boolean;
  erreurDiagnostic: string | null;
  onLancerQualite: (fichierCible?: string) => void;
  onAnalyserErreur: (messageErreur: string) => void;
  onOuvrirSource: (source: Source) => void;
  renderMarkdown: (texte: string) => ReactNode;
}

const LABELS_TYPE: Record<TypeProblemeCode, string> = {
  erreur: "Erreurs",
  qualite: "Qualité",
  avertissement: "Avertissements",
  suggestion: "Suggestions",
};

const STYLES_GRAVITE: Record<GraviteProbleme, string> = {
  critique: "border-red-500/50 bg-red-500/20 text-red-300",
  elevee: "border-orange-500/45 bg-orange-500/15 text-orange-300",
  moyenne: "border-amber-500/45 bg-amber-500/15 text-amber-300",
  faible: "border-cyan-500/40 bg-cyan-500/15 text-cyan-300",
};

export function CodeAnalysisTab({
  fichiers,
  scoreQualite,
  cibleQualite,
  problemes,
  chargementQualite,
  erreurQualite,
  diagnosticErreur,
  chargementErreur,
  erreurDiagnostic,
  onLancerQualite,
  onAnalyserErreur,
  onOuvrirSource,
  renderMarkdown,
}: CodeAnalysisTabProps) {
  const [fichierCible, setFichierCible] = useState("");
  const [messageErreur, setMessageErreur] = useState("");
  const [filtreType, setFiltreType] = useState<"tous" | TypeProblemeCode>("tous");
  const [filtreGravite, setFiltreGravite] = useState<"toutes" | GraviteProbleme>("toutes");

  const problemesFiltres = problemes.filter((item) => {
    if (filtreType !== "tous" && item.type !== filtreType) return false;
    if (filtreGravite !== "toutes" && item.gravite !== filtreGravite) return false;
    return true;
  });

  const comptes = {
    erreur: problemes.filter((p) => p.type === "erreur").length,
    qualite: problemes.filter((p) => p.type === "qualite").length,
    avertissement: problemes.filter((p) => p.type === "avertissement").length,
    suggestion: problemes.filter((p) => p.type === "suggestion").length,
  };

  return (
    <div className="space-y-6">
      {/* Avertissement transparence */}
      <div className="rounded-xl border border-orange-500/35 bg-orange-500/10 px-4 py-2.5 text-xs leading-relaxed text-orange-300">
        <strong>Transparence :</strong> le backend exécute des heuristiques statiques (
        <code className="font-mono">analyser_qualite</code> : fonctions &gt; 40 lignes,
        lignes &gt; 120 car., doublons, <code className="font-mono">TODO/FIXME/HACK</code>)
        et non un compilateur/linter. Ces signaux et suggestions IA ne sont pas des
        erreurs confirmées sans vérification.
      </div>

      {/* Contrôles : Analyse de qualité + Diagnostic d'erreur */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3 rounded-2xl border border-slate-700/60 bg-slate-950/60 p-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-slate-100">
                Analyse de qualité (<code className="font-mono text-xs text-orange-300">analyser_qualite</code>)
              </h4>
              <p className="text-[11px] text-slate-400">
                Cible les 20 plus gros fichiers ou un fichier précis.
              </p>
            </div>
            {scoreQualite !== null && (
              <div className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1 text-center">
                <span className="block text-[10px] uppercase text-slate-400">Score</span>
                <span
                  className={`font-mono text-base font-bold ${
                    scoreQualite >= 80
                      ? "text-emerald-300"
                      : scoreQualite >= 60
                        ? "text-amber-300"
                        : "text-red-300"
                  }`}
                >
                  {scoreQualite}/100
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <select
              value={fichierCible}
              onChange={(e) => setFichierCible(e.target.value)}
              aria-label="Fichier cible pour l'analyse de qualité"
              className="min-w-0 flex-1 rounded-xl border border-slate-700/70 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-cyan-400/70"
            >
              <option value="">Tout le dépôt (top 20 fichiers)</option>
              {fichiers.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={chargementQualite}
              onClick={() => onLancerQualite(fichierCible || undefined)}
              className="shrink-0 rounded-xl bg-gradient-to-r from-blue-500 to-cyan-500 px-4 py-2 text-xs font-semibold text-white transition hover:from-blue-400 hover:to-cyan-400 disabled:opacity-50"
            >
              {chargementQualite ? "Analyse…" : "Analyser la qualité"}
            </button>
          </div>

          {erreurQualite && (
            <div role="alert" className="rounded-xl border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs text-red-200">
              {erreurQualite}
            </div>
          )}
        </div>

        <div className="space-y-3 rounded-2xl border border-slate-700/60 bg-slate-950/60 p-4">
          <div>
            <h4 className="text-sm font-bold text-slate-100">
              Diagnostic d&apos;erreur (<code className="font-mono text-xs text-red-300">analyser_erreur</code>)
            </h4>
            <p className="text-[11px] text-slate-400">
              Colle un message d&apos;erreur réel ou une exception pour localiser la cause probable.
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={messageErreur}
              onChange={(e) => setMessageErreur(e.target.value)}
              placeholder="Ex : Call to undefined method …"
              aria-label="Message d'erreur à diagnostiquer"
              className="min-w-0 flex-1 rounded-xl border border-slate-700/70 bg-slate-900 px-3 py-2 text-xs text-slate-100 placeholder-slate-400 outline-none focus:border-red-400/70"
            />
            <button
              type="button"
              disabled={chargementErreur || !messageErreur.trim()}
              onClick={() => onAnalyserErreur(messageErreur.trim())}
              className="shrink-0 rounded-xl border border-red-500/60 bg-red-600/85 px-4 py-2 text-xs font-semibold text-white transition hover:bg-red-500 disabled:opacity-50"
            >
              {chargementErreur ? "Diagnostic…" : "Diagnostiquer"}
            </button>
          </div>

          {erreurDiagnostic && (
            <div role="alert" className="rounded-xl border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs text-red-200">
              {erreurDiagnostic}
            </div>
          )}
        </div>
      </div>

      {/* Résultat du diagnostic d'erreur réel */}
      {diagnosticErreur && (
        <div className="space-y-3 rounded-2xl border border-red-500/40 border-l-4 border-l-red-500 bg-red-950/25 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-red-300">
              Diagnostic proposé par l&apos;agent (non vérifié par exécution)
            </h4>
            <span className="rounded-full border border-red-500/40 bg-red-500/15 px-2.5 py-0.5 text-[10px] font-medium text-red-300">
              analyse_erreur
            </span>
          </div>
          <p className="font-mono text-xs text-slate-300">
            Requête : {diagnosticErreur.message}
          </p>
          <div>{renderMarkdown(diagnosticErreur.texte)}</div>
          {diagnosticErreur.sources.length > 0 && (
            <div className="flex flex-wrap gap-2 border-t border-red-500/20 pt-3">
              {diagnosticErreur.sources.map((s, idx) => (
                <button
                  key={`${s.file}-${s.start_line}-${idx}`}
                  type="button"
                  onClick={() => onOuvrirSource({ ...s, outil: "analyser_erreur", erreur: true })}
                  className="rounded-lg border border-red-500/40 bg-slate-950/70 px-2.5 py-1 font-mono text-[11px] text-red-200 transition hover:border-red-400"
                >
                  {s.file}:{s.start_line}
                  {s.end_line !== s.start_line ? `-${s.end_line}` : ""}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Catégories + filtres */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setFiltreType("tous")}
            className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
              filtreType === "tous"
                ? "border-cyan-400/60 bg-cyan-500/20 text-cyan-200"
                : "border-slate-700/70 bg-slate-950/60 text-slate-300 hover:border-slate-500"
            }`}
          >
            Tous ({problemes.length})
          </button>
          {(Object.keys(LABELS_TYPE) as TypeProblemeCode[]).map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => setFiltreType(type)}
              className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                filtreType === type
                  ? "border-cyan-400/60 bg-cyan-500/20 text-cyan-200"
                  : "border-slate-700/70 bg-slate-950/60 text-slate-300 hover:border-slate-500"
              }`}
            >
              {LABELS_TYPE[type]} ({comptes[type]})
            </button>
          ))}
        </div>

        <select
          value={filtreGravite}
          onChange={(e) => setFiltreGravite(e.target.value as "toutes" | GraviteProbleme)}
          aria-label="Filtrer par gravité"
          className="rounded-xl border border-slate-700/70 bg-slate-950/70 px-3 py-1.5 text-xs text-slate-200 outline-none focus:border-cyan-400/70"
        >
          <option value="toutes">Toutes gravités</option>
          <option value="critique">Critique</option>
          <option value="elevee">Élevée</option>
          <option value="moyenne">Moyenne</option>
          <option value="faible">Faible</option>
        </select>
      </div>

      {/* Liste des signaux */}
      {chargementQualite ? (
        <div className="flex items-center gap-2.5 py-6 text-sm text-cyan-300">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-cyan-400 border-t-transparent" />
          <span>Analyse statique de la qualité en cours…</span>
        </div>
      ) : problemes.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-700/70 bg-slate-950/40 p-8 text-center text-xs text-slate-400">
          {scoreQualite !== null
            ? `Aucun signal de dette technique détecté sur ${cibleQualite ?? "ce dépôt"} (score : ${scoreQualite}/100).`
            : "Lance l'analyse de qualité ci-dessus pour inspecter les signaux techniques du dépôt."}
        </div>
      ) : problemesFiltres.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-6 text-center text-xs text-slate-400">
          Aucun élément ne correspond aux filtres sélectionnés.
        </div>
      ) : (
        <div className="space-y-3">
          {problemesFiltres.map((item) => (
            <div
              key={item.id}
              className="space-y-2.5 rounded-2xl border border-slate-700/60 bg-slate-950/60 p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h5 className="text-sm font-semibold text-slate-100">{item.titre}</h5>
                  <button
                    type="button"
                    onClick={() =>
                      onOuvrirSource({
                        file: item.fichier,
                        start_line: item.ligneDebut ?? 1,
                        end_line: item.ligneFin ?? item.ligneDebut ?? 1,
                        outil: item.sourceOutil,
                      })
                    }
                    className="mt-0.5 font-mono text-xs text-cyan-300 hover:underline"
                  >
                    {item.fichier}
                    {item.ligneDebut ? `:${item.ligneDebut}` : ""}
                    {item.ligneFin && item.ligneFin !== item.ligneDebut
                      ? `-${item.ligneFin}`
                      : ""}
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-medium capitalize ${STYLES_GRAVITE[item.gravite]}`}>
                    {item.gravite}
                  </span>
                  <span className="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 text-[10px] text-slate-300">
                    {LABELS_TYPE[item.type]}
                  </span>
                  {!item.verifie && (
                    <span className="rounded-full border border-orange-500/35 bg-orange-500/10 px-2 py-0.5 text-[10px] text-orange-300">
                      Heuristique
                    </span>
                  )}
                </div>
              </div>

              <p className="text-xs leading-relaxed text-slate-200">{item.description}</p>

              {item.explication && (
                <p className="text-[11px] text-slate-400">
                  <strong className="text-slate-300">Note :</strong> {item.explication}
                </p>
              )}

              {item.correction && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
                  <strong>Piste proposée :</strong> {item.correction}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
