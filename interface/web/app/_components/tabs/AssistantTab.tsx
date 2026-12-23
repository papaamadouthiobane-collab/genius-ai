"use client";

import { FormEvent, ReactNode, useState } from "react";
import { MessageConversation, Source } from "../../_lib/projectAnalysis";

interface AssistantTabProps {
  repoId: string;
  repoNom: string;
  conversation: MessageConversation[];
  chargement: boolean;
  erreur: string | null;
  onEnvoyerQuestion: (question: string) => Promise<void>;
  onOuvrirSource: (source: Source) => void;
  renderMarkdown: (texte: string) => ReactNode;
}

const RACCOURCIS = [
  {
    label: "Rechercher du code",
    prompt: "Où est gérée la logique principale dans ce projet ?",
  },
  {
    label: "Expliquer une fonction",
    prompt: "Explique comment fonctionne la fonction principale de ce projet.",
  },
  {
    label: "Analyser la qualité",
    prompt: "Fais une analyse de la qualité et de la dette du code.",
  },
  {
    label: "Analyser l'impact",
    prompt: "Quel est l'impact d'une modification sur le contrôleur principal ?",
  },
  {
    label: "Suggérer des tests",
    prompt: "Propose un plan de tests pour le fichier principal du projet.",
  },
];

export function AssistantTab({
  repoId,
  repoNom,
  conversation,
  chargement,
  erreur,
  onEnvoyerQuestion,
  onOuvrirSource,
  renderMarkdown,
}: AssistantTabProps) {
  const [saisie, setSaisie] = useState("");

  const soumettre = async (e: FormEvent) => {
    e.preventDefault();
    const q = saisie.trim();
    if (!q || chargement) return;
    setSaisie("");
    await onEnvoyerQuestion(q);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-700/60 bg-slate-950/60 px-4 py-2.5 text-xs">
        <span className="text-slate-300">
          Contexte actif :{" "}
          <strong className="font-mono text-cyan-300">{repoNom}</strong> ({repoId})
        </span>
        <span className="text-[11px] text-slate-400">
          Note : chaque message est envoyé via <code className="font-mono">POST /chat</code>{" "}
          (mémoire de fil conservée côté client).
        </span>
      </div>

      {/* Raccourcis d'intention */}
      <div className="flex flex-wrap gap-2">
        {RACCOURCIS.map((item) => (
          <button
            key={item.label}
            type="button"
            disabled={chargement}
            onClick={() => setSaisie(item.prompt)}
            className="rounded-xl border border-slate-700/70 bg-slate-950/60 px-3 py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-cyan-400/60 hover:text-cyan-200 disabled:opacity-50"
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Fil de discussion synchronisé avec l'historique réel */}
      <div className="max-h-[460px] space-y-4 overflow-y-auto rounded-2xl border border-slate-700/60 bg-slate-950/55 p-4">
        {conversation.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400">
            <p className="font-semibold text-slate-200">
              Aucun échange pour ce projet pour le moment
            </p>
            <p className="mt-1">
              Pose une question, colle une erreur ou clique sur un raccourci ci-dessus.
            </p>
          </div>
        ) : (
          conversation.map((msg) => (
            <div key={msg.id} className="space-y-2">
              <div className="ml-auto max-w-[90%] rounded-2xl border border-cyan-500/35 bg-cyan-500/10 px-4 py-2.5 text-xs text-slate-100">
                <p className="mb-1 font-mono text-[10px] font-semibold uppercase text-cyan-300">
                  Vous
                </p>
                <p className="leading-relaxed">{msg.question}</p>
              </div>

              {msg.statut === "en_cours" ? (
                <div className="max-w-[92%] rounded-2xl border border-slate-700/60 bg-slate-900/70 px-4 py-3 text-xs text-cyan-300">
                  <div className="flex items-center gap-2">
                    <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-cyan-400 border-t-transparent" />
                    <span>GENIUS AI analyse le dépôt…</span>
                  </div>
                </div>
              ) : msg.statut === "echoue" ? (
                <div
                  role="alert"
                  className="max-w-[92%] rounded-2xl border border-red-500/40 bg-red-950/40 px-4 py-3 text-xs text-red-200"
                >
                  <strong>Échec :</strong> {msg.erreur ?? "Erreur inconnue."}
                </div>
              ) : (
                <div className="max-w-[95%] space-y-2.5 rounded-2xl border border-slate-700/60 bg-slate-900/80 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-cyan-300">
                      GENIUS AI
                    </span>
                    {msg.outil && (
                      <span className="rounded-full border border-slate-700 bg-slate-950/70 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                        {msg.outil}
                      </span>
                    )}
                  </div>
                  <div className="text-xs leading-6">{renderMarkdown(msg.reponse)}</div>
                  {msg.sources.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 border-t border-slate-800 pt-2.5">
                      {msg.sources.map((s, idx) => (
                        <button
                          key={`${msg.id}-${s.file}-${idx}`}
                          type="button"
                          onClick={() =>
                            onOuvrirSource({
                              ...s,
                              outil: msg.outil ?? undefined,
                              erreur: msg.outil === "analyser_erreur",
                            })
                          }
                          className="rounded-md border border-slate-700/70 bg-slate-950/70 px-2 py-0.5 font-mono text-[10px] text-cyan-300 transition hover:border-cyan-400"
                        >
                          {s.file}:{s.start_line}
                          {s.end_line !== s.start_line ? `-${s.end_line}` : ""}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {erreur && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/40 bg-red-950/50 px-3.5 py-2.5 text-xs text-red-200"
        >
          {erreur}
        </div>
      )}

      {/* Formulaire de question */}
      <form onSubmit={(e) => void soumettre(e)} className="flex flex-col gap-2 sm:flex-row">
        <input
          type="text"
          value={saisie}
          onChange={(e) => setSaisie(e.target.value)}
          disabled={chargement}
          placeholder={`Poser une question sur ${repoNom}…`}
          aria-label="Message pour l'assistant IA"
          className="min-w-0 flex-1 rounded-xl border border-slate-700/70 bg-slate-950/70 px-4 py-2.5 text-sm text-slate-100 placeholder-slate-400 outline-none focus:border-cyan-400/70"
        />
        <button
          type="submit"
          disabled={chargement || !saisie.trim()}
          className="shrink-0 rounded-xl bg-gradient-to-r from-blue-500 to-cyan-500 px-5 py-2.5 text-sm font-semibold text-white transition hover:from-blue-400 hover:to-cyan-400 disabled:opacity-50"
        >
          {chargement ? "Envoi…" : "Envoyer"}
        </button>
      </form>
    </div>
  );
}
