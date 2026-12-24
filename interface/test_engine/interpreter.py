"""Interprétation pédagogique par Groq des résultats réels + proposition encadrée de tests."""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from groq import Groq

from interface.test_engine.models import AIInterpretation, ExecutionResult, ProjectInspection

# Réutilise le même modèle Groq que agent/orchestrator.py
MODELE_GROQ = "openai/gpt-oss-120b"

PROMPT_INTERPRETATION = """Tu es GENIUS AI, un tuteur pédagogique en génie logiciel.

Règles STRICTES et non négociables :
1. Base-toi UNIQUEMENT sur les résultats réels d'exécution fournis ci-dessous (statut, compteurs, code de retour, stdout, stderr).
2. N'invente JAMAIS un test réussi, échoué ou exécuté qui n'apparaît pas dans les logs réels.
3. Si aucun test n'a pu être exécuté (Docker indisponible, dépendance manquante, timeout, aucun test), explique-le clairement sans prétendre que les tests sont passés.
4. Distingue clairement les faits confirmés (ce que les logs prouvent) des causes probables / hypothèses.
5. Ne prétends jamais avoir modifié le projet de l'étudiant.
6. Réponds en français clair, structuré et accessible à un étudiant, en JSON valide avec exactement ces clés :
   - "summary": synthèse claire (2-3 phrases)
   - "passed_explanation": explication des tests réussis (ou chaîne vide si aucun)
   - "failures_analysis": analyse des échecs et causes probables (ou chaîne vide si aucun)
   - "technical_errors": erreurs techniques / configuration / dépendances détectées (ou chaîne vide)
   - "recommendations": liste de 2 à 5 actions concrètes recommandées (tableau de chaînes)
"""

PROMPT_GENERATION_TESTS = """Tu es GENIUS AI, un assistant pédagogique en tests logiciels.

Un projet ne contient aucun test automatisé. À partir des extraits de code fournis, propose 1 à 2 fichiers de tests unitaires simples et exécutables (UNIQUEMENT en Python `unittest` OU JavaScript `node:test` selon le langage fourni).

Règles STRICTES :
1. N'invente aucune fonction absente des extraits fournis.
2. Les fichiers proposés doivent rester autonomes, lisibles et sûrs (pas de suppression, pas de réseau, pas de subprocess).
3. Réponds UNIQUEMENT en JSON valide :
   {
     "summary": "explication courte",
     "files": [
       {"filename": "test_module.py", "language": "python", "content": "..."}
     ]
   }
"""


def _extract_json_block(raw_text: str) -> dict[str, Any] | None:
    cleaned = raw_text.strip()
    match = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned)
    if match:
        cleaned = match.group(1).strip()
    try:
        data = json.loads(cleaned)
        return data if isinstance(data, dict) else None
    except json.JSONDecodeError:
        return None


def interpret_test_run(
    inspection: ProjectInspection,
    result: ExecutionResult,
) -> AIInterpretation:
    """Transmet les résultats réels à Groq pour obtenir une explication accessible aux étudiants."""
    load_dotenv()
    api_key = os.getenv("GROQ_API_KEY", "").strip()
    if not api_key:
        return AIInterpretation(
            available=False,
            summary=(
                "Interprétation IA indisponible : la variable GROQ_API_KEY est absente. "
                "Les compteurs et logs bruts ci-dessus restent les résultats réels de l'exécution."
            ),
            error_message="GROQ_API_KEY manquante dans .env.",
        )

    payload = {
        "project_name": inspection.project_name,
        "languages": inspection.languages,
        "frameworks": inspection.frameworks,
        "runner": result.command,
        "sandbox_mode": result.sandbox_mode,
        "status": result.status,
        "exit_code": result.exit_code,
        "duration_ms": result.duration_ms,
        "error_message": result.error_message,
        "metrics": result.metrics.to_dict(),
        "stdout_excerpt": result.stdout[:6000],
        "stderr_excerpt": result.stderr[:6000],
    }

    try:
        client = Groq(api_key=api_key)
        completion = client.chat.completions.create(
            model=MODELE_GROQ,
            messages=[
                {"role": "system", "content": PROMPT_INTERPRETATION},
                {
                    "role": "user",
                    "content": (
                        "Analyse ces résultats RÉELS d'exécution de tests :\n\n"
                        f"{json.dumps(payload, ensure_ascii=False, indent=2)}"
                    ),
                },
            ],
            temperature=0.0,
        )
        raw = (completion.choices[0].message.content or "").strip() if completion.choices else ""
        parsed = _extract_json_block(raw)
        if parsed:
            recs = parsed.get("recommendations")
            return AIInterpretation(
                available=True,
                summary=str(parsed.get("summary", "")).strip() or "Exécution analysée.",
                passed_explanation=str(parsed.get("passed_explanation", "")).strip(),
                failures_analysis=str(parsed.get("failures_analysis", "")).strip(),
                technical_errors=str(parsed.get("technical_errors", "")).strip(),
                recommendations=[str(r) for r in recs if str(r).strip()][:6]
                if isinstance(recs, list)
                else [],
                raw_text=raw,
            )

        return AIInterpretation(
            available=True,
            summary=raw[:600] if raw else "Réponse IA reçue.",
            raw_text=raw,
        )
    except Exception as exc:
        return AIInterpretation(
            available=False,
            summary=(
                "L'interprétation par Groq a échoué, mais les résultats et logs réels "
                "du moteur d'exécution sont bien disponibles ci-dessus."
            ),
            error_message=f"Erreur Groq : {exc}",
        )


def propose_unit_tests(
    repo_dir: Path,
    inspection: ProjectInspection,
    max_source_files: int = 3,
) -> dict[str, Any]:
    """Propose des brouillons de tests unitaires (sans écrire sur le disque ni modifier le projet)."""
    load_dotenv()
    api_key = os.getenv("GROQ_API_KEY", "").strip()
    if not api_key:
        return {
            "available": False,
            "summary": "GROQ_API_KEY absente : impossible de générer des propositions de tests.",
            "files": [],
            "error": "GROQ_API_KEY manquante dans .env.",
        }

    # Sélectionne jusqu'à 3 fichiers sources représentatifs (Python ou JS)
    target_exts = (".py",) if "python" in inspection.languages else (".js", ".mjs", ".cjs")
    excerpts: list[dict[str, str]] = []
    for current_dir, dirnames, filenames in os.walk(repo_dir):
        dirnames[:] = sorted(
            d for d in dirnames if d not in {"node_modules", "vendor", ".git", "venv", "__pycache__", ".next", "dist", "build"}
        )
        for filename in sorted(filenames):
            if not filename.lower().endswith(target_exts):
                continue
            full_path = Path(current_dir) / filename
            try:
                content = full_path.read_text(encoding="utf-8", errors="ignore")
            except OSError:
                continue
            if not content.strip():
                continue
            excerpts.append(
                {
                    "file": full_path.relative_to(repo_dir).as_posix(),
                    "content": content[:3500],
                }
            )
            if len(excerpts) >= max_source_files:
                break
        if len(excerpts) >= max_source_files:
            break

    if not excerpts:
        return {
            "available": False,
            "summary": "Aucun fichier source Python ou JavaScript éligible trouvé pour proposer des tests.",
            "files": [],
            "error": None,
        }

    try:
        client = Groq(api_key=api_key)
        completion = client.chat.completions.create(
            model=MODELE_GROQ,
            messages=[
                {"role": "system", "content": PROMPT_GENERATION_TESTS},
                {
                    "role": "user",
                    "content": json.dumps(
                        {
                            "project_name": inspection.project_name,
                            "languages": inspection.languages,
                            "sources": excerpts,
                        },
                        ensure_ascii=False,
                    ),
                },
            ],
            temperature=0.1,
        )
        raw = (completion.choices[0].message.content or "").strip() if completion.choices else ""
        parsed = _extract_json_block(raw)
        if not parsed:
            return {
                "available": False,
                "summary": "La réponse IA n'a pas pu être interprétée en JSON valide.",
                "files": [],
                "error": "Format invalide retourné par Groq.",
            }

        safe_files: list[dict[str, str]] = []
        for item in parsed.get("files") or []:
            if not isinstance(item, dict):
                continue
            fname = Path(str(item.get("filename", ""))).name
            content = str(item.get("content", ""))
            lang = str(item.get("language", "")).lower()
            if not fname or not content.strip():
                continue
            if not fname.lower().endswith((".py", ".js", ".mjs", ".cjs")):
                continue
            safe_files.append(
                {
                    "filename": fname,
                    "language": "python" if fname.lower().endswith(".py") else (lang or "javascript"),
                    "content": content,
                }
            )

        return {
            "available": True,
            "summary": str(parsed.get("summary", "Proposition de tests unitaires.")),
            "files": safe_files,
            "error": None,
        }
    except Exception as exc:
        return {
            "available": False,
            "summary": "Erreur lors de la proposition de tests par Groq.",
            "files": [],
            "error": str(exc),
        }
