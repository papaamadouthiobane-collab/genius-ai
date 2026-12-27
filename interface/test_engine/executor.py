"""Exécuteur sécurisé de tests : isolation Docker stricte par défaut (+ mode local restreint explicite)."""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import time
import uuid
from pathlib import Path
from typing import Any

from interface.test_engine.cache import get_cached_docker_status, set_cached_docker_status
from interface.test_engine.models import ExecutionPlan, ExecutionResult
from interface.test_engine.parsers import parse_test_output
from interface.test_engine.security import (
    build_sanitized_env,
    cleanup_temp_dir,
    create_isolated_workspace_copy,
    truncate_log,
)

# Limites par défaut (surchargeables via variables d'environnement serveur)
DEFAULT_TIMEOUT_SECONDS = int(os.getenv("GENIUS_TEST_TIMEOUT_SECONDS", "30"))
MAX_TIMEOUT_SECONDS = 120
DEFAULT_DOCKER_MEMORY = os.getenv("GENIUS_DOCKER_MEMORY", "512m")
DEFAULT_DOCKER_CPUS = os.getenv("GENIUS_DOCKER_CPUS", "1")
DEFAULT_DOCKER_PIDS = os.getenv("GENIUS_DOCKER_PIDS", "128")

# Liste blanche stricte des exécutables autorisés (aucune commande shell arbitraire)
ALLOWED_EXECUTABLES: set[str] = {"python", "python3", "node", "npm", "npx", "php"}


def check_docker_status(*, force_refresh: bool = False) -> dict[str, Any]:
    """Vérifie réellement si le CLI et le daemon Docker sont opérationnels (cache TTL court)."""
    if not force_refresh:
        cached = get_cached_docker_status()
        if cached is not None:
            return cached

    docker_bin = shutil.which("docker")
    if not docker_bin:
        status = {
            "installed": False,
            "available": False,
            "version": None,
            "error": "Docker n'est pas installé sur ce serveur.",
        }
        set_cached_docker_status(status)
        return status

    try:
        proc = subprocess.run(
            [docker_bin, "info", "--format", "{{.ServerVersion}}"],
            capture_output=True,
            text=True,
            timeout=5,
            shell=False,
        )
        if proc.returncode == 0:
            status = {
                "installed": True,
                "available": True,
                "version": proc.stdout.strip() or None,
                "error": None,
            }
        else:
            err_text = (proc.stderr or proc.stdout or "").strip()
            status = {
                "installed": True,
                "available": False,
                "version": None,
                "error": err_text or "Le daemon Docker n'est pas démarré.",
            }
    except subprocess.TimeoutExpired:
        status = {
            "installed": True,
            "available": False,
            "version": None,
            "error": "Le daemon Docker ne répond pas (délai dépassé).",
        }
    except OSError as exc:
        status = {
            "installed": True,
            "available": False,
            "version": None,
            "error": f"Impossible d'exécuter la commande docker : {exc}",
        }

    set_cached_docker_status(status)
    return status


def _kill_process_tree(proc: subprocess.Popen[str]) -> None:
    """Arrête proprement un processus et ses enfants (Windows & Unix)."""
    # Sur Windows, termine d'abord directement le processus puis ses enfants éventuels
    try:
        proc.kill()
    except Exception:
        pass
    try:
        if os.name == "nt":
            subprocess.run(
                ["taskkill", "/F", "/T", "/PID", str(proc.pid)],
                capture_output=True,
                timeout=3,
                shell=False,
            )
    except Exception:
        pass


def _build_docker_command(
    docker_bin: str,
    container_name: str,
    workspace_copy: Path,
    plan: ExecutionPlan,
) -> list[str]:
    """Construit la ligne de commande docker run durcie (sans shell, sans réseau, sans secrets)."""
    workdir = "/workspace"
    subdir = (plan.working_subdir or ".").strip().replace("\\", "/").strip("/")
    if subdir and subdir != "." and ".." not in Path(subdir).parts:
        workdir = f"/workspace/{subdir}"

    # Force python3 inside Linux slim containers when plan says python
    runner_cmd = list(plan.command)
    if runner_cmd and runner_cmd[0] == "python":
        runner_cmd[0] = "python3"

    return [
        docker_bin,
        "run",
        "--rm",
        "--name",
        container_name,
        "--network",
        "none",
        "--memory",
        DEFAULT_DOCKER_MEMORY,
        "--memory-swap",
        DEFAULT_DOCKER_MEMORY,
        "--cpus",
        DEFAULT_DOCKER_CPUS,
        "--pids-limit",
        DEFAULT_DOCKER_PIDS,
        "--cap-drop",
        "ALL",
        "--security-opt",
        "no-new-privileges",
        "--user",
        "65534:65534",
        "--read-only",
        "--tmpfs",
        "/tmp:rw,nosuid,size=64m",
        "-e",
        "HOME=/tmp",
        "-e",
        "PYTHONDONTWRITEBYTECODE=1",
        "-e",
        "PYTHONUNBUFFERED=1",
        "-e",
        "CI=true",
        "-e",
        "NO_COLOR=1",
        "-v",
        f"{str(workspace_copy)}:/workspace:ro",
        "-w",
        workdir,
        plan.docker_image,
        *runner_cmd,
    ]


def _classify_result(
    plan: ExecutionPlan,
    exit_code: int | None,
    stdout: str,
    stderr: str,
    timed_out: bool,
    duration_ms: int,
    sandbox_mode: str,
    docker_image: str | None = None,
) -> ExecutionResult:
    metrics = parse_test_output(plan.runner, stdout, stderr)

    if timed_out:
        return ExecutionResult(
            status="timeout",
            sandbox_mode=sandbox_mode,
            command=plan.command,
            docker_image=docker_image,
            exit_code=exit_code,
            duration_ms=duration_ms,
            stdout=truncate_log(stdout),
            stderr=truncate_log(stderr),
            timed_out=True,
            error_message="L'exécution des tests a dépassé la limite de temps autorisée et a été arrêtée.",
            metrics=metrics,
        )

    if metrics.missing_dependency:
        return ExecutionResult(
            status="missing_dependency",
            sandbox_mode=sandbox_mode,
            command=plan.command,
            docker_image=docker_image,
            exit_code=exit_code,
            duration_ms=duration_ms,
            stdout=truncate_log(stdout),
            stderr=truncate_log(stderr),
            error_message=metrics.missing_dependency_detail or plan.missing_dependency_hint or "Dépendance manquante détectée.",
            metrics=metrics,
        )

    if metrics.config_error and not metrics.parsed_reliably:
        return ExecutionResult(
            status="config_error",
            sandbox_mode=sandbox_mode,
            command=plan.command,
            docker_image=docker_image,
            exit_code=exit_code,
            duration_ms=duration_ms,
            stdout=truncate_log(stdout),
            stderr=truncate_log(stderr),
            error_message="Erreur de syntaxe ou de configuration empêchant l'exécution des tests.",
            metrics=metrics,
        )

    if exit_code == 0 and metrics.failed == 0 and metrics.errors == 0:
        # Si le runner n'a découvert 0 test, ne pas déclarer un faux succès silencieux
        if metrics.discovered == 0:
            return ExecutionResult(
                status="no_tests",
                sandbox_mode=sandbox_mode,
                command=plan.command,
                docker_image=docker_image,
                exit_code=0,
                duration_ms=duration_ms,
                stdout=truncate_log(stdout),
                stderr=truncate_log(stderr),
                error_message="Le runner s'est exécuté mais n'a découvert aucun test.",
                metrics=metrics,
            )
        status = "passed"
        error_msg = None
    else:
        status = "failed"
        error_msg = (
            f"{metrics.failed + metrics.errors} test(s) en échec ou en erreur."
            if (metrics.failed + metrics.errors) > 0
            else f"La commande de test a retourné le code {exit_code}."
        )

    return ExecutionResult(
        status=status,
        sandbox_mode=sandbox_mode,
        command=plan.command,
        docker_image=docker_image,
        exit_code=exit_code,
        duration_ms=duration_ms,
        stdout=truncate_log(stdout),
        stderr=truncate_log(stderr),
        error_message=error_msg,
        metrics=metrics,
    )


def _run_in_docker(
    plan: ExecutionPlan,
    workspace_copy: Path,
    timeout_seconds: int,
) -> ExecutionResult:
    docker_status = check_docker_status()
    if not docker_status["available"]:
        return ExecutionResult(
            status="docker_unavailable",
            sandbox_mode="none",
            command=plan.command,
            docker_image=plan.docker_image,
            error_message=(
                f"Exécution isolée impossible : {docker_status['error']} "
                "Démarre Docker Desktop pour exécuter les tests en environnement isolé."
            ),
        )

    docker_bin = shutil.which("docker") or "docker"
    container_name = f"genius-test-{uuid.uuid4().hex[:12]}"
    docker_cmd = _build_docker_command(docker_bin, container_name, workspace_copy, plan)

    started = time.monotonic()
    timed_out = False
    stdout = ""
    stderr = ""
    exit_code: int | None = None

    try:
        proc = subprocess.Popen(
            docker_cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
            shell=False,
        )
        try:
            stdout, stderr = proc.communicate(timeout=timeout_seconds)
            exit_code = proc.returncode
        except subprocess.TimeoutExpired:
            timed_out = True
            # Force l'arrêt et le nettoyage du conteneur Docker
            try:
                subprocess.run(
                    [docker_bin, "rm", "-f", container_name],
                    capture_output=True,
                    timeout=10,
                    shell=False,
                )
            except Exception:
                pass
            _kill_process_tree(proc)
            try:
                stdout, stderr = proc.communicate(timeout=1.5)
            except Exception:
                proc.kill()
    except OSError as exc:
        duration_ms = int((time.monotonic() - started) * 1000)
        return ExecutionResult(
            status="docker_error",
            sandbox_mode="docker",
            command=plan.command,
            docker_image=plan.docker_image,
            duration_ms=duration_ms,
            error_message=f"Erreur lors du lancement de Docker : {exc}",
        )

    duration_ms = int((time.monotonic() - started) * 1000)

    # Erreurs propres au daemon Docker (image absente, daemon tombé, permission refusée)
    if exit_code == 125 and not timed_out:
        return ExecutionResult(
            status="docker_error",
            sandbox_mode="docker",
            command=plan.command,
            docker_image=plan.docker_image,
            exit_code=exit_code,
            duration_ms=duration_ms,
            stdout=truncate_log(stdout),
            stderr=truncate_log(stderr),
            error_message=(
                f"Erreur Docker (code 125) avec l'image '{plan.docker_image}'. "
                "Vérifie que l'image est disponible localement (`docker pull`)."
            ),
        )

    return _classify_result(
        plan=plan,
        exit_code=exit_code,
        stdout=stdout,
        stderr=stderr,
        timed_out=timed_out,
        duration_ms=duration_ms,
        sandbox_mode="docker",
        docker_image=plan.docker_image,
    )


def _run_local_restricted(
    plan: ExecutionPlan,
    workspace_copy: Path,
    timeout_seconds: int,
) -> ExecutionResult:
    """Mode local restreint explicite (uniquement si activé volontairement par config serveur).

    Travaille toujours sur une copie temporaire, sans variables secrètes, avec liste blanche
    d'exécutables et arrêt forcé de l'arbre de processus au timeout.
    """
    cmd = list(plan.command)
    if cmd[0] in {"python", "python3"}:
        cmd[0] = sys.executable
    else:
        resolved = shutil.which(cmd[0])
        if not resolved:
            return ExecutionResult(
                status="missing_dependency",
                sandbox_mode="local_restricted",
                command=plan.command,
                error_message=f"Exécutable '{cmd[0]}' introuvable sur ce serveur.",
            )
        cmd[0] = resolved

    subdir = (plan.working_subdir or ".").strip().replace("\\", "/").strip("/")
    cwd = workspace_copy
    if subdir and subdir != "." and ".." not in Path(subdir).parts:
        candidate = (workspace_copy / subdir).resolve()
        if candidate.is_dir() and candidate.is_relative_to(workspace_copy):
            cwd = candidate

    # Corrige le chemin éventuel vers le dossier de tests générés en mode local
    cmd = [
        str(workspace_copy / ".genius_generated_tests")
        if arg == "/workspace/.genius_generated_tests"
        else arg
        for arg in cmd
    ]

    safe_env = build_sanitized_env({"HOME": str(workspace_copy)})
    started = time.monotonic()
    timed_out = False
    stdout = ""
    stderr = ""
    exit_code: int | None = None

    try:
        proc = subprocess.Popen(
            cmd,
            cwd=str(cwd),
            env=safe_env,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
            shell=False,
        )
        try:
            stdout, stderr = proc.communicate(timeout=timeout_seconds)
            exit_code = proc.returncode
        except subprocess.TimeoutExpired:
            timed_out = True
            _kill_process_tree(proc)
            try:
                stdout, stderr = proc.communicate(timeout=1.5)
            except Exception:
                proc.kill()
    except OSError as exc:
        duration_ms = int((time.monotonic() - started) * 1000)
        return ExecutionResult(
            status="execution_error",
            sandbox_mode="local_restricted",
            command=plan.command,
            duration_ms=duration_ms,
            error_message=f"Erreur lors de l'exécution locale : {exc}",
        )

    duration_ms = int((time.monotonic() - started) * 1000)
    return _classify_result(
        plan=plan,
        exit_code=exit_code,
        stdout=stdout,
        stderr=stderr,
        timed_out=timed_out,
        duration_ms=duration_ms,
        sandbox_mode="local_restricted",
    )


def execute_test_plan(
    repo_dir: Path,
    plan: ExecutionPlan | None,
    *,
    generated_dir: Path | None = None,
    timeout_seconds: int = DEFAULT_TIMEOUT_SECONDS,
    allow_local_fallback: bool | None = None,
) -> ExecutionResult:
    """Exécute réellement un plan de test autorisé dans un environnement isolé."""
    if plan is None:
        return ExecutionResult(
            status="no_tests",
            sandbox_mode="none",
            error_message="Aucun test automatisé n'a été détecté dans ce projet.",
        )

    if not plan.command or plan.command[0] not in ALLOWED_EXECUTABLES:
        return ExecutionResult(
            status="execution_error",
            sandbox_mode="none",
            command=plan.command,
            error_message="Commande de test refusée par la liste blanche de sécurité.",
        )

    bounded_timeout = max(1, min(int(timeout_seconds), MAX_TIMEOUT_SECONDS))
    if allow_local_fallback is None:
        allow_local_fallback = os.getenv("GENIUS_ALLOW_UNSAFE_LOCAL_RUNNER", "").strip() == "1"

    workspace_copy: Path | None = None
    try:
        workspace_copy = create_isolated_workspace_copy(repo_dir, extra_generated_dir=generated_dir)
        docker_res = _run_in_docker(plan, workspace_copy, bounded_timeout)
        if docker_res.status == "docker_unavailable" and allow_local_fallback:
            return _run_local_restricted(plan, workspace_copy, bounded_timeout)
        return docker_res
    finally:
        cleanup_temp_dir(workspace_copy)
