"use client";

import { useEffect, useId, useRef } from "react";

interface ConfirmDeleteDialogProps {
  open: boolean;
  titre: string;
  description: string;
  detailIrreversible?: string;
  libelleConfirmer?: string;
  libelleAnnuler?: string;
  onConfirm: () => void;
  onCancel: () => void;
  returnFocusRef: React.RefObject<HTMLElement | null>;
}

/**
 * Modale de confirmation accessible reposant sur l'élément natif HTML <dialog>.
 * - Focus initial sur « Annuler »
 * - Fermeture via la touche Échap ou clic sur l'arrière-plan
 * - Restitution automatique du focus sur le bouton d'origine à la fermeture
 */
export function ConfirmDeleteDialog({
  open,
  titre,
  description,
  detailIrreversible = "Cette action est irréversible.",
  libelleConfirmer = "Supprimer",
  libelleAnnuler = "Annuler",
  onConfirm,
  onCancel,
  returnFocusRef,
}: ConfirmDeleteDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const annulerBtnRef = useRef<HTMLButtonElement>(null);
  const titreId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
      // Place systématiquement le focus initial sur le bouton sûr (« Annuler »)
      const frame = requestAnimationFrame(() => {
        annulerBtnRef.current?.focus();
      });
      return () => cancelAnimationFrame(frame);
    }

    if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const restaurerFocus = () => {
    const cible = returnFocusRef.current;
    if (!cible) return;
    requestAnimationFrame(() => {
      if (cible.isConnected) {
        cible.focus();
      }
    });
  };

  const handleClose = () => {
    onCancel();
    restaurerFocus();
  };

  const handleConfirmClick = () => {
    dialogRef.current?.close();
    onConfirm();
    restaurerFocus();
  };

  const handleCancelClick = () => {
    dialogRef.current?.close();
    onCancel();
    restaurerFocus();
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titreId}
      aria-describedby={descriptionId}
      onCancel={(e) => {
        // Laisse Échap fermer via le cycle contrôlé et restaurer le focus proprement
        e.preventDefault();
        handleCancelClick();
      }}
      onClick={(e) => {
        // Ferme si l'utilisateur clique sur l'arrière-plan (hors de la boîte)
        if (e.target === dialogRef.current) {
          handleCancelClick();
        }
      }}
      onClose={() => {
        if (open) {
          handleClose();
        }
      }}
      className="m-auto w-[min(92vw,28rem)] rounded-2xl border border-slate-700/80 bg-slate-900 p-0 text-slate-100 shadow-2xl backdrop:bg-slate-950/75 backdrop:backdrop-blur-sm"
    >
      <div className="space-y-4 p-6">
        <div className="flex items-start gap-3.5">
          <div
            aria-hidden="true"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-red-500/40 bg-red-500/15 text-red-400"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-5 w-5"
            >
              <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
          </div>

          <div className="min-w-0 space-y-1.5">
            <h2 id={titreId} className="text-base font-bold text-slate-100">
              {titre}
            </h2>
            <p id={descriptionId} className="text-sm leading-relaxed text-slate-300">
              {description}
            </p>
            <p className="text-xs font-medium text-red-300">
              {detailIrreversible}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-800 pt-4">
          <button
            ref={annulerBtnRef}
            type="button"
            onClick={handleCancelClick}
            className="rounded-xl border border-slate-600/80 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-100 transition hover:border-slate-500 hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-cyan-400/70 focus:ring-offset-2 focus:ring-offset-slate-900"
          >
            {libelleAnnuler}
          </button>
          <button
            type="button"
            onClick={handleConfirmClick}
            className="rounded-xl border border-red-500/70 bg-red-600 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-red-900/30 transition hover:bg-red-500 focus:outline-none focus:ring-2 focus:ring-red-400 focus:ring-offset-2 focus:ring-offset-slate-900"
          >
            {libelleConfirmer}
          </button>
        </div>
      </div>
    </dialog>
  );
}
