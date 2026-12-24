"""Garde-fous de sécurité pour les archives ZIP, la copie temporaire et l'isolation d'exécution."""

from __future__ import annotations

import io
import os
import re
import shutil
import stat
import tempfile
import zipfile
from pathlib import Path

from interface.test_engine.models import SecurityFinding

# Limites strictes sur les archives ZIP (protection Zip Bomb / DoS)
MAX_ZIP_FILES = 5000
MAX_ZIP_UNCOMPRESSED_BYTES = 200 * 1024 * 1024  # 200 Mo décompressés
MAX_ZIP_COMPRESSION_RATIO = 100.0
MAX_LOG_CHARS = 25000

# Fichiers sensibles qui ne doivent jamais être copiés dans le bac à sable
SENSITIVE_FILENAMES: set[str] = {
    ".env",
    ".env.local",
    ".env.production",
    ".env.development",
    "id_rsa",
    "id_ed25519",
    "credentials.json",
}

# Variables d'environnement à supprimer systématiquement pour tout processus enfant
ENV_SECRET_PATTERN = re.compile(
    r"(KEY|SECRET|TOKEN|PASS|PWD|CREDENTIAL|GROQ|OPENAI|ANTHROPIC|AWS_|AZURE_|GCP_|DATABASE_URL)",
    re.IGNORECASE,
)

# Motifs statiques à risque (détection informative — ne remplace pas l'isolation Docker)
DANGEROUS_PATTERNS: list[tuple[re.Pattern[str], str, str, str]] = [
    (
        re.compile(r"\brm\s+-[a-zA-Z]*r[a-zA-Z]*f?\s+/(?:\s|$|\*)", re.IGNORECASE),
        "rm_rf_root",
        "high",
        "Commande destructive potentielle visant la racine du système.",
    ),
    (
        re.compile(r"\b(?:shutil\.rmtree|rimraf)\s*\(\s*['\"](?:/|[A-Za-z]:\\)", re.IGNORECASE),
        "destructive_delete",
        "high",
        "Suppression récursive potentiellement dirigée hors du projet.",
    ),
    (
        re.compile(r"\b(?:os\.system|subprocess\.(?:Popen|run|call|check_output)|child_process\.(?:exec|spawn))\b"),
        "shell_exec",
        "medium",
        "Appel système / exécution de sous-processus détecté (à vérifier).",
    ),
    (
        re.compile(r"\b(?:curl|wget)\b[^|\n]+\|\s*(?:sh|bash|pwsh|powershell)", re.IGNORECASE),
        "remote_pipe_exec",
        "high",
        "Téléchargement et exécution directe d'un script distant détectés.",
    ),
    (
        re.compile(r"\b(?:socket\.connect|nc\s+-e|/dev/tcp/|bash\s+-i)\b", re.IGNORECASE),
        "network_or_reverse_shell",
        "high",
        "Comportement réseau suspect ou shell inversé potentiel détecté.",
    ),
    (
        re.compile(r"\b(?:GROQ_API_KEY|OPENAI_API_KEY|/etc/passwd|os\.environ|process\.env)\b"),
        "env_or_secret_access",
        "medium",
        "Accès à des variables d'environnement ou fichiers système sensibles détecté.",
    ),
    (
        re.compile(r"\b(?:eval|exec)\s*\("),
        "dynamic_eval",
        "medium",
        "Évaluation dynamique de code (eval/exec) détectée.",
    ),
]

SCANNABLE_EXTENSIONS: tuple[str, ...] = (
    ".py",
    ".js",
    ".jsx",
    ".ts",
    ".tsx",
    ".mjs",
    ".cjs",
    ".php",
    ".sh",
    ".bat",
    ".ps1",
    ".json",
)

SKIP_SCAN_DIRS: set[str] = {
    "node_modules",
    "vendor",
    ".git",
    "venv",
    "__pycache__",
    ".next",
    "dist",
    "build",
}


def validate_zip_archive_bytes(contenu: bytes) -> tuple[bool, str | None]:
    """Vérifie qu'une archive ZIP est valide et exempte de Zip Slip, Zip Bomb ou liens symboliques."""
    if not contenu:
        return False, "Le fichier ZIP envoyé est vide."

    if not zipfile.is_zipfile(io.BytesIO(contenu)):
        return False, "Le fichier envoyé n'est pas une archive ZIP valide."

    try:
        with zipfile.ZipFile(io.BytesIO(contenu)) as archive:
            infos = archive.infolist()
            if len(infos) > MAX_ZIP_FILES:
                return (
                    False,
                    f"Archive ZIP refusée : trop de fichiers ({len(infos)} > {MAX_ZIP_FILES}).",
                )

            total_uncompressed = 0
            compressed_size = max(len(contenu), 1)

            for info in infos:
                name = info.filename
                # Refuse chemins absolus ou traversée de répertoire (Zip Slip)
                if name.startswith(("/", "\\")) or re.match(r"^[A-Za-z]:", name):
                    return False, f"Archive ZIP invalide (chemin absolu interdit : {name})."
                parts = Path(name.replace("\\", "/")).parts
                if ".." in parts:
                    return False, f"Archive ZIP invalide (traversée de répertoire interdite : {name})."

                # Refuse les liens symboliques Unix embarqués dans le ZIP
                unix_mode = (info.external_attr >> 16) & 0o170000
                if unix_mode == stat.S_IFLNK:
                    return False, f"Archive ZIP invalide (lien symbolique interdit : {name})."

                total_uncompressed += max(info.file_size, 0)
                if total_uncompressed > MAX_ZIP_UNCOMPRESSED_BYTES:
                    return (
                        False,
                        "Archive ZIP refusée : taille décompressée dépassant la limite de 200 Mo.",
                    )

            ratio = total_uncompressed / compressed_size
            if total_uncompressed > 10 * 1024 * 1024 and ratio > MAX_ZIP_COMPRESSION_RATIO:
                return (
                    False,
                    f"Archive ZIP refusée : taux de compression suspect ({ratio:.1f}x, risque de Zip Bomb).",
                )
    except zipfile.BadZipFile:
        return False, "Archive ZIP corrompue ou illisible."
    except OSError as exc:
        return False, f"Erreur lors de la validation du ZIP : {exc}"

    return True, None


def build_sanitized_env(extra: dict[str, str] | None = None) -> dict[str, str]:
    """Construit un environnement minimal dépourvu de clés API, tokens et secrets hôtes."""
    safe_env: dict[str, str] = {
        "CI": "true",
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONUNBUFFERED": "1",
        "PYTHONNOUSERSITE": "1",
        "NO_COLOR": "1",
        "TERM": "dumb",
    }

    # Conserve uniquement les variables système minimales nécessaires au fonctionnement des runtimes
    for key in ("PATH", "PATHEXT", "SYSTEMROOT", "WINDIR", "COMSPEC", "LANG", "LC_ALL"):
        val = os.environ.get(key)
        if val and not ENV_SECRET_PATTERN.search(key):
            safe_env[key] = val

    if extra:
        for key, val in extra.items():
            if not ENV_SECRET_PATTERN.search(key):
                safe_env[key] = val

    return safe_env


def scan_dangerous_patterns(repo_dir: Path, max_files: int = 120) -> list[SecurityFinding]:
    """Analyse statique informative des scripts et tests à la recherche de motifs à risque."""
    findings: list[SecurityFinding] = []
    if not repo_dir.is_dir():
        return findings

    scanned = 0
    for current_dir, dirnames, filenames in os.walk(repo_dir):
        dirnames[:] = sorted(d for d in dirnames if d not in SKIP_SCAN_DIRS)
        for filename in sorted(filenames):
            if scanned >= max_files:
                return findings
            if not filename.lower().endswith(SCANNABLE_EXTENSIONS):
                continue

            full_path = Path(current_dir) / filename
            if full_path.is_symlink():
                continue

            try:
                if full_path.stat().st_size > 256 * 1024:
                    continue
                text = full_path.read_text(encoding="utf-8", errors="ignore")
            except OSError:
                continue

            rel_path = full_path.relative_to(repo_dir).as_posix()
            scanned += 1

            for line_no, line in enumerate(text.splitlines(), start=1):
                for regex, pattern_id, severity, message in DANGEROUS_PATTERNS:
                    if regex.search(line):
                        findings.append(
                            SecurityFinding(
                                file=rel_path,
                                line=line_no,
                                pattern=pattern_id,
                                severity=severity,
                                message=message,
                            )
                        )
                        if len(findings) >= 40:
                            return findings
                        break

    return findings


def create_isolated_workspace_copy(
    source_dir: Path,
    extra_generated_dir: Path | None = None,
) -> Path:
    """Crée une copie temporaire propre du projet (sans .env ni liens symboliques)."""
    temp_root = Path(tempfile.mkdtemp(prefix="genius_test_ws_")).resolve()

    def _ignore(directory: str, entries: list[str]) -> set[str]:
        ignored: set[str] = set()
        for entry in entries:
            entry_path = Path(directory) / entry
            lower = entry.lower()
            if entry in {".git", "__pycache__", ".next"}:
                ignored.add(entry)
            elif lower in SENSITIVE_FILENAMES:
                ignored.add(entry)
            elif entry_path.is_symlink():
                ignored.add(entry)
        return ignored

    try:
        shutil.copytree(source_dir, temp_root, dirs_exist_ok=True, ignore=_ignore, symlinks=False)
        if extra_generated_dir and extra_generated_dir.is_dir():
            target_gen = temp_root / ".genius_generated_tests"
            shutil.copytree(
                extra_generated_dir,
                target_gen,
                dirs_exist_ok=True,
                ignore=_ignore,
                symlinks=False,
            )
    except Exception:
        shutil.rmtree(temp_root, ignore_errors=True)
        raise

    return temp_root


def cleanup_temp_dir(path: Path | None) -> None:
    """Supprime proprement un répertoire temporaire sans jamais toucher aux projets originaux."""
    if not path:
        return
    try:
        if path.exists() and path.name.startswith("genius_test_ws_"):
            shutil.rmtree(path, ignore_errors=True)
    except OSError:
        pass


def truncate_log(text: str, max_chars: int = MAX_LOG_CHARS) -> str:
    """Borne la taille des logs retournés et persistés en base."""
    if not text:
        return ""
    if len(text) <= max_chars:
        return text
    return text[:max_chars] + f"\n\n… [Sortie tronquée à {max_chars} caractères]"
