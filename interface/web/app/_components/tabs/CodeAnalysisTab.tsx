"use client";

import { ReactNode, useMemo, useState } from "react";
import {
  CouvertureAnalyseQualite,
  GraviteProbleme,
  ProblemeCodeItem,
  Source,
  SourceTypeProbleme,
  TypeProblemeCode,
} from "../../_lib/projectAnalysis";

interface CodeAnalysisTabProps {
  fichiers: string[];
  scoreQualite: number | null;
  cibleQualite: string | null;
  problemes: ProblemeCodeItem[];
  couverture?: CouvertureAnalyseQualite | null;
  analyseEffectuee?: boolean;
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

const CATEGORIES: Array<{
  id: TypeProblemeCode;
  label: string;
  labelCourt: string;
  description: string;
  badgeClass: string;
  accentCard: string;
  statText: string;
}> = [
  {
    id: "erreur",
    label: "Erreurs détectées",
    labelCourt: "Erreurs",
    description: "Anomalies confirmées qui empêchent le bon fonctionnement.",
    badgeClass: "border-red-500/45 bg-red-500/15 text-red-300",
    accentCard: "border-red-500/35",
    statText: "text-red-300",
  },
  {
    id: "qualite",
    label: "Problèmes de qualité du code",
    labelCourt: "Qualité",
    description: "Points qui nuisent à la lisibilité ou à la maintenance.",
    badgeClass: "border-orange-500/45 bg-orange-500/15 text-orange-300",
    accentCard: "border-orange-500/35",
    statText: "text-orange-300",
  },
  {
    id: "avertissement",
    label: "Risques potentiels à vérifier",
    labelCourt: "Risques",
    description: "Passages sensibles ou incomplets à relire manuellement.",
    badgeClass: "border-amber-500/45 bg-amber-500/15 text-amber-300",
    accentCard: "border-amber-500/35",
    statText: "text-amber-300",
  },
  {
    id: "suggestion",
    label: "Suggestions d'amélioration de l'IA",
    labelCourt: "Suggestions IA",
    description: "Pistes et hypothèses proposées par l'assistant, à valider.",
    badgeClass: "border-cyan-500/45 bg-cyan-500/15 text-cyan-300",
    accentCard: "border-cyan-500/35",
    statText: "text-cyan-300",
  },
];

const STYLES_GRAVITE: Record<GraviteProbleme, { label: string; classe: string }> = {
  critique: {
    label: "Critique",
    classe: "border-red-500/50 bg-red-500/20 text-red-300",
  },
  elevee: {
    label: "Élevée",
    classe: "border-orange-500/45 bg-orange-500/15 text-orange-300",
  },
  moyenne: {
    label: "Moyenne",
    classe: "border-amber-500/45 bg-amber-500/15 text-amber-300",
  },
  faible: {
    label: "Faible",
    classe: "border-cyan-500/40 bg-cyan-500/15 text-cyan-300",
  },
  indeterminee: {
    label: "À déterminer",
    classe: "border-slate-600/70 bg-slate-800/70 text-slate-300",
  },
};

const LABELS_SOURCE: Record<SourceTypeProbleme, string> = {
  regle: "Règle d'analyse",
  outil: "Outil",
  ia: "IA",
};

export function CodeAnalysisTab({
  fichiers,
  scoreQualite,
  cibleQualite,
  problemes,
  couverture = null,
  analyseEffectuee = false,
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

  // Compteurs alignés sur le filtre de gravité actif pour refléter exactement ce qui est affichable.
  const problemesParGravite = useMemo(
    () =>
      problemes.filter(
        (item) => filtreGravite === "toutes" || item.gravite === filtreGravite
      ),
    [problemes, filtreGravite]
  );

  // Un diagnostic IA issu d'un message d'erreur collé par l'utilisateur reste une piste à vérifier
  // dont la gravité n'est pas confirmée (« À déterminer »).
  const diagnosticIaVisiblePourGravite =
    diagnosticErreur !== null &&
    (filtreGravite === "toutes" || filtreGravite === "indeterminee");

  const comptes: Record<TypeProblemeCode, number> = {
    erreur: problemesParGravite.filter((p) => p.type === "erreur").length,
    qualite: problemesParGravite.filter((p) => p.type === "qualite").length,
    avertissement: problemesParGravite.filter((p) => p.type === "avertissement").length,
    suggestion:
      problemesParGravite.filter((p) => p.type === "suggestion").length +
      (diagnosticIaVisiblePourGravite ? 1 : 0),
  };

  const totalElements =
    comptes.erreur + comptes.qualite + comptes.avertissement + comptes.suggestion;
  const totalBrut = problemes.length + (diagnosticErreur ? 1 : 0);

  const problemesFiltres = useMemo(
    () =>
      problemesParGravite.filter(
        (item) => filtreType === "tous" || item.type === filtreType
      ),
    [problemesParGravite, filtreType]
  );

  const afficherDiagnosticIa =
    diagnosticIaVisiblePourGravite &&
    (filtreType === "tous" || filtreType === "suggestion");

  const metaCategorie = (type: TypeProblemeCode) =>
    CATEGORIES.find((c) => c.id === type) ?? CATEGORIES[1];

  const couverturePartielle =
    couverture !== null &&
    (couverture.fichiersLaissesDeCote.length > 0 ||
      couverture.fichiersNonEnvoyesIa.length > 0);

  return (
    <div className="space-y-6">
      {/* En-tête du rapport de diagnostic */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-700/60 bg-slate-950/60 p-4">
        <div className="space-y-0.5">
          <h3 className="text-base font-bold text-slate-100">
            Rapport de diagnostic du projet
          </h3>
          <p className="text-xs text-slate-400">
            Vue claire et pédagogique distinguant les erreurs confirmées, la qualité,
            les risques à vérifier et les pistes de l&apos;IA.
          </p>
        </div>

        {scoreQualite !== null && (
          <div className="flex items-center gap-3 rounded-xl border border-slate-700/70 bg-slate-900/80 px-4 py-2">
            <div>
              <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                Indice de santé
              </p>
              <p className="text-[11px] text-slate-400">
                {scoreQualite >= 80
                  ? "Bon état général"
                  : scoreQualite >= 60
                    ? "Points à améliorer"
                    : "Attention recommandée"}
              </p>
            </div>
            <span
              className={`font-mono text-2xl font-bold ${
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

      {/* Lancer un diagnostic ou expliquer une erreur */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3 rounded-2xl border border-slate-700/60 bg-slate-950/55 p-4">
          <div>
            <h4 className="text-sm font-semibold text-slate-100">
              Examiner la qualité du code
            </h4>
            <p className="text-xs text-slate-400">
              Analyse l&apos;ensemble du projet ou un fichier spécifique pour repérer les
              points à améliorer.
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <select
              value={fichierCible}
              onChange={(e) => setFichierCible(e.target.value)}
              aria-label="Portée du diagnostic"
              className="min-w-0 flex-1 rounded-xl border border-slate-700/70 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-cyan-400/70"
            >
              <option value="">Tout le projet</option>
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
              {chargementQualite ? "Analyse en cours…" : "Lancer le diagnostic"}
            </button>
          </div>

          {erreurQualite && (
            <div
              role="alert"
              className="rounded-xl border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs text-red-200"
            >
              {erreurQualite}
            </div>
          )}
        </div>

        <div className="space-y-3 rounded-2xl border border-slate-700/60 bg-slate-950/55 p-4">
          <div>
            <h4 className="text-sm font-semibold text-slate-100">
              Comprendre une erreur rencontrée
            </h4>
            <p className="text-xs text-slate-400">
              Colle un message d&apos;erreur réel pour obtenir une hypothèse d&apos;explication
              et une piste de correction.
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={messageErreur}
              onChange={(e) => setMessageErreur(e.target.value)}
              placeholder="Colle ici ton message d'erreur…"
              aria-label="Message d'erreur à analyser"
              className="min-w-0 flex-1 rounded-xl border border-slate-700/70 bg-slate-900 px-3 py-2 text-xs text-slate-100 placeholder-slate-400 outline-none focus:border-cyan-400/70"
            />
            <button
              type="button"
              disabled={chargementErreur || !messageErreur.trim()}
              onClick={() => onAnalyserErreur(messageErreur.trim())}
              className="shrink-0 rounded-xl border border-cyan-500/50 bg-cyan-500/20 px-4 py-2 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/30 disabled:opacity-50"
            >
              {chargementErreur ? "Recherche…" : "Analyser"}
            </button>
          </div>

          {erreurDiagnostic && (
            <div
              role="alert"
              className="rounded-xl border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs text-red-200"
            >
              {erreurDiagnostic}
            </div>
          )}
        </div>
      </div>

      {/* Cartes cliquables des 4 catégories (servent aussi de filtre rapide) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {CATEGORIES.map((cat) => {
          const actif = filtreType === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setFiltreType(actif ? "tous" : cat.id)}
              className={`rounded-2xl border p-3.5 text-left transition focus:outline-none focus:ring-2 focus:ring-cyan-400/60 ${
                actif
                  ? `${cat.accentCard} bg-slate-900/90 ring-1 ring-current/30`
                  : "border-slate-700/60 bg-slate-950/50 hover:border-slate-600"
              }`}
            >
              <p className="text-[11px] font-medium text-slate-300">{cat.label}</p>
              <p className={`mt-1 text-2xl font-bold ${cat.statText}`}>
                {comptes[cat.id]}
              </p>
              <p className="mt-1 text-[11px] leading-snug text-slate-500">
                {cat.description}
              </p>
            </button>
          );
        })}
      </div>

      {/* Barre de filtres catégorie + gravité */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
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
            Toutes ({totalElements})
          </button>
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setFiltreType(cat.id)}
              className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                filtreType === cat.id
                  ? cat.badgeClass
                  : "border-slate-700/70 bg-slate-950/60 text-slate-300 hover:border-slate-500"
              }`}
            >
              {cat.labelCourt} ({comptes[cat.id]})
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
          <option value="indeterminee">À déterminer</option>
        </select>
      </div>

      {/* Bilan de couverture (distinct des risques) */}
      {analyseEffectuee && !chargementQualite && !erreurQualite && couverture && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs ${
            couverturePartielle || couverture.statutIa === "indisponible"
              ? "border-amber-500/35 bg-amber-500/10 text-amber-200"
              : "border-slate-800 bg-slate-950/45 text-slate-300"
          }`}
        >
          <p>
            <strong className="font-semibold">Couverture :</strong>{" "}
            {couverture.nbFichiersAnalyses} fichier{couverture.nbFichiersAnalyses > 1 ? "s" : ""} analysé{couverture.nbFichiersAnalyses > 1 ? "s" : ""} ({couverture.nbLignesAnalysees} ligne{couverture.nbLignesAnalysees > 1 ? "s" : ""})
            {couverture.statutIa === "indisponible" && (
              <span> — analyse IA (Groq) indisponible, résultats par règles uniquement.</span>
            )}
            {couverture.nbRejeteesIa ? (
              <span> — {couverture.nbRejeteesIa} suggestion{couverture.nbRejeteesIa > 1 ? "s" : ""} IA écartée{couverture.nbRejeteesIa > 1 ? "s" : ""} (référence invalide).</span>
            ) : null}
          </p>
          {couverture.fichiersLaissesDeCote.length > 0 && (
            <p className="mt-1 break-words text-[11px] opacity-90">
              Non analysés ({couverture.fichiersLaissesDeCote.length}) :{" "}
              {couverture.fichiersLaissesDeCote.slice(0, 6).join(", ")}
              {couverture.fichiersLaissesDeCote.length > 6
                ? ` (+${couverture.fichiersLaissesDeCote.length - 6} autre(s))`
                : ""}
              . Ces fichiers ne sont pas comptés comme des risques.
            </p>
          )}
          {couverture.fichiersNonEnvoyesIa.length > 0 && (
            <p className="mt-1 break-words text-[11px] opacity-90">
              Non envoyés à l&apos;IA ({couverture.fichiersNonEnvoyesIa.length}) :{" "}
              {couverture.fichiersNonEnvoyesIa.slice(0, 6).join(", ")}
              {couverture.fichiersNonEnvoyesIa.length > 6
                ? ` (+${couverture.fichiersNonEnvoyesIa.length - 6} autre(s))`
                : ""}
              .
            </p>
          )}
        </div>
      )}

      {/* Chargement */}
      {(chargementQualite || chargementErreur) && (
        <div className="flex items-center gap-2.5 rounded-xl border border-cyan-500/30 bg-slate-950/60 px-4 py-3 text-xs text-cyan-300">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-cyan-400 border-t-transparent" />
          <span>
            {chargementQualite
              ? "Analyse du projet en cours, le rapport apparaîtra ici automatiquement…"
              : "Recherche d'une piste d'explication pour le message d'erreur…"}
          </span>
        </div>
      )}

      {/* Message spécifique pour la catégorie « Erreurs détectées » */}
      {filtreType === "erreur" && comptes.erreur === 0 && (
        <div className="rounded-2xl border border-dashed border-slate-700/70 bg-slate-950/40 p-6 text-center text-xs leading-relaxed text-slate-400">
          <p className="font-semibold text-slate-200">
            Aucune erreur confirmée n&apos;est remontée pour le moment
          </p>
          <p className="mt-1">
            Les observations de qualité, risques à vérifier et hypothèses de l&apos;IA ne sont
            pas classées comme des erreurs confirmées sans vérification.
          </p>
        </div>
      )}

      {/* Piste d'explication IA pour une erreur signalée par l'utilisateur */}
      {afficherDiagnosticIa && diagnosticErreur && (
        <article className="space-y-3 rounded-2xl border border-cyan-500/35 border-l-4 border-l-cyan-400 bg-slate-950/65 p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-slate-100">
                Piste d&apos;explication proposée par l&apos;IA
              </h4>
              <p className="mt-0.5 text-xs text-slate-400">
                Concernant : <span className="font-mono text-slate-300">{diagnosticErreur.message}</span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-medium ${STYLES_GRAVITE.indeterminee.classe}`}>
                À déterminer
              </span>
              <span className="rounded-full border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-0.5 text-[10px] font-medium text-cyan-300">
                IA · À confirmer
              </span>
            </div>
          </div>

          <div className="text-xs leading-relaxed">{renderMarkdown(diagnosticErreur.texte)}</div>

          <p className="rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2 text-[11px] text-slate-400">
            <strong className="text-slate-300">Pourquoi cette prudence ?</strong> Cette
            analyse s&apos;appuie sur la lecture du code autour du message que tu as fourni.
            Pense à tester la correction proposée pour confirmer qu&apos;elle résout le problème.
          </p>

          {diagnosticErreur.sources.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-800 pt-3">
              <span className="text-[11px] text-slate-400">Fichiers concernés :</span>
              {diagnosticErreur.sources.map((s, idx) => (
                <button
                  key={`${s.file}-${s.start_line}-${idx}`}
                  type="button"
                  onClick={() => onOuvrirSource({ ...s, outil: "analyser_erreur" })}
                  className="rounded-lg border border-slate-700/70 bg-slate-900 px-2.5 py-1 font-mono text-[11px] text-cyan-300 transition hover:border-cyan-400"
                >
                  {s.file}:{s.start_line}
                  {s.end_line !== s.start_line ? `-${s.end_line}` : ""}
                </button>
              ))}
            </div>
          )}
        </article>
      )}

      {/* Liste des observations issues du diagnostic — distingue échec / réussite vide / non lancé */}
      {erreurQualite && !chargementQualite ? (
        <div
          role="alert"
          className="rounded-2xl border border-red-500/40 bg-red-950/40 p-6 text-center text-xs text-red-200"
        >
          <p className="font-semibold text-red-300">
            L&apos;analyse du code n&apos;a pas abouti
          </p>
          <p className="mt-1">{erreurQualite}</p>
        </div>
      ) : totalBrut === 0 && !chargementQualite && !chargementErreur ? (
        <div className="rounded-2xl border border-dashed border-slate-700/70 bg-slate-950/40 p-8 text-center text-xs text-slate-400">
          {analyseEffectuee || scoreQualite !== null ? (
            <>
              <p className="font-semibold text-emerald-300">
                Analyse terminée — aucun problème détecté
              </p>
              <p className="mt-1">
                Le diagnostic de <code className="break-all font-mono text-slate-300">{cibleQualite ?? "ce projet"}</code>{" "}
                s&apos;est déroulé correctement
                {scoreQualite !== null && (
                  <>
                    {" "}avec un indice de santé de <strong>{scoreQualite}/100</strong>
                  </>
                )}
                .
              </p>
            </>
          ) : (
            <p>
              Lance un diagnostic ci-dessus pour obtenir un rapport clair sur la qualité
              du code, les risques potentiels et les améliorations possibles.
            </p>
          )}
        </div>
      ) : (
        filtreType !== "erreur" &&
        problemesFiltres.length === 0 &&
        !afficherDiagnosticIa && (
          <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-6 text-center text-xs text-slate-400">
            Aucun élément ne correspond aux filtres choisis ({totalElements} affichable{totalElements > 1 ? "s" : ""}).
          </div>
        )
      )}

      {problemesFiltres.length > 0 && (
        <div className="space-y-3">
          {problemesFiltres.map((item) => {
            const cat = metaCategorie(item.type);
            const grav = STYLES_GRAVITE[item.gravite] ?? STYLES_GRAVITE.indeterminee;
            const sourceLabel = LABELS_SOURCE[item.sourceType ?? "regle"];

            return (
              <article
                key={item.id}
                className={`space-y-3 overflow-hidden rounded-2xl border bg-slate-950/60 p-4 ${cat.accentCard}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <h4 className="break-words text-sm font-semibold text-slate-100">
                      {item.titre}
                    </h4>
                    <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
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
                        className="max-w-full break-all text-left font-mono text-cyan-300 hover:underline"
                      >
                        {item.fichier}
                      </button>
                      {item.ligneDebut !== undefined && (
                        <span className="shrink-0 rounded-md border border-slate-700/70 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                          Ligne {item.ligneDebut}
                          {item.ligneFin && item.ligneFin !== item.ligneDebut
                            ? ` à ${item.ligneFin}`
                            : ""}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-medium ${grav.classe}`}>
                      {item.gravite === "indeterminee"
                        ? grav.label
                        : `Gravité ${grav.label.toLowerCase()}`}
                    </span>
                    <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-medium ${cat.badgeClass}`}>
                      {cat.labelCourt}
                    </span>
                    <span className="rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-300">
                      {sourceLabel}
                    </span>
                    {!item.verifie && (
                      <span className="rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-400">
                        À vérifier
                      </span>
                    )}
                  </div>
                </div>

                {item.extrait && (
                  <pre className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-2 font-mono text-[11px] leading-relaxed text-slate-200">
                    <code>{item.extrait}</code>
                  </pre>
                )}

                <p className="text-xs leading-relaxed text-slate-200">
                  {item.description}
                </p>

                {item.explication && item.explication !== item.description && (
                  <div className="rounded-xl border border-slate-800 bg-slate-900/55 px-3 py-2 text-[11px] leading-relaxed text-slate-300">
                    <strong className="text-slate-100">Impact :</strong>{" "}
                    {item.explication}
                  </div>
                )}

                {item.correction && (
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs leading-relaxed text-emerald-300">
                    <strong>Action proposée :</strong> {item.correction}
                  </div>
                )}

                {!item.correction && item.verification && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-amber-200">
                    <strong>Vérification à effectuer :</strong> {item.verification}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Section secondaire repliable réservée aux utilisateurs avancés */}
      <details className="rounded-2xl border border-slate-800 bg-slate-950/45 px-4 py-3 text-xs text-slate-400">
        <summary className="cursor-pointer select-none font-medium text-slate-300 transition hover:text-cyan-300">
          Détails techniques
        </summary>
        <div className="mt-3 space-y-2 border-t border-slate-800 pt-3 text-[11px] leading-relaxed">
          <p>
            <strong className="text-slate-300">Outils backend utilisés :</strong>{" "}
            <code className="font-mono text-cyan-300">analyser_qualite</code>{" "}
            (vérifications statiques internes sur les 20 plus gros fichiers ou sur le
            fichier sélectionné) et{" "}
            <code className="font-mono text-cyan-300">analyser_erreur</code> (recherche
            contextuelle + hypothèse IA).
          </p>
          <p>
            <strong className="text-slate-300">Périmètre actuel :</strong> aucun
            compilateur ni linter externe n&apos;est exécuté côté serveur. C&apos;est pour
            cette raison que les observations de qualité et les pistes IA ne sont jamais
            converties automatiquement en erreurs confirmées.
          </p>
          {cibleQualite && (
            <p>
              <strong className="text-slate-300">Dernière cible analysée :</strong>{" "}
              <code className="font-mono text-slate-200">{cibleQualite}</code>
              {scoreQualite !== null && (
                <span> — indice brut : {scoreQualite}/100 ({problemes.length} point(s) relevé(s))</span>
              )}
            </p>
          )}
        </div>
      </details>
    </div>
  );
}
