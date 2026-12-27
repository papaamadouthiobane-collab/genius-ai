"""Modèles structurés du moteur d'exécution réelle de tests GENIUS AI."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any

# Modes d'exécution officiels du moteur de tests GENIUS AI
VALID_EXECUTION_MODES: tuple[str, ...] = ("fast", "standard", "complete")
MODE_LABELS: dict[str, str] = {
    "fast": "Rapide (Démonstration)",
    "standard": "Standard",
    "complete": "Complet",
}


@dataclass
class SlowTestInfo:
    """Test identifié comme particulièrement lent à partir des durées réelles du runner."""

    name: str
    duration_ms: int
    phase: str = "call"

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class ExecutionPlan:
    """Commande de test autorisée (liste blanche stricte, jamais générée par LLM)."""

    runner: str  # pytest | unittest | jest | vitest | npm_test | node_test | phpunit | pest
    language: str  # python | javascript | php
    command: list[str]
    docker_image: str
    description: str
    working_subdir: str = "."
    missing_dependency_hint: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class SecurityFinding:
    """Signalement statique détecté dans un fichier ou script avant exécution."""

    file: str
    line: int
    pattern: str
    severity: str  # high | medium | low
    message: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class ProjectInspection:
    """Résultat complet de l'inspection d'un projet importé."""

    repo_id: str
    project_name: str
    languages: list[str] = field(default_factory=list)
    frameworks: list[str] = field(default_factory=list)
    config_files: list[str] = field(default_factory=list)
    dependencies: dict[str, list[str]] = field(default_factory=dict)
    test_files: list[str] = field(default_factory=list)
    generated_test_files: list[str] = field(default_factory=list)
    has_tests: bool = False
    execution_plan: ExecutionPlan | None = None
    alternative_plans: list[ExecutionPlan] = field(default_factory=list)
    security_findings: list[SecurityFinding] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "repo_id": self.repo_id,
            "project_name": self.project_name,
            "languages": self.languages,
            "frameworks": self.frameworks,
            "config_files": self.config_files,
            "dependencies": self.dependencies,
            "test_files": self.test_files,
            "generated_test_files": self.generated_test_files,
            "has_tests": self.has_tests,
            "execution_plan": self.execution_plan.to_dict() if self.execution_plan else None,
            "alternative_plans": [p.to_dict() for p in self.alternative_plans],
            "security_findings": [f.to_dict() for f in self.security_findings],
            "warnings": self.warnings,
        }


@dataclass
class ParsedTestMetrics:
    """Compteurs réellement extraits de la sortie standard/erreur d'un runner."""

    discovered: int | None = None
    passed: int = 0
    failed: int = 0
    skipped: int = 0
    errors: int = 0
    failed_cases: list[str] = field(default_factory=list)
    slow_tests: list[SlowTestInfo] = field(default_factory=list)
    missing_dependency: bool = False
    missing_dependency_detail: str | None = None
    config_error: bool = False
    parsed_reliably: bool = False

    def to_dict(self) -> dict[str, Any]:
        data = asdict(self)
        data["slow_tests"] = [t.to_dict() for t in self.slow_tests]
        return data


@dataclass
class ExecutionResult:
    """Résultat brut d'une exécution réelle (Docker ou mode local restreint explicite)."""

    status: str  # passed | failed | timeout | docker_unavailable | docker_error | missing_dependency | no_tests | config_error | execution_error
    sandbox_mode: str  # docker | local_restricted | none
    command: list[str] = field(default_factory=list)
    docker_image: str | None = None
    exit_code: int | None = None
    duration_ms: int = 0
    stdout: str = ""
    stderr: str = ""
    timed_out: bool = False
    error_message: str | None = None
    metrics: ParsedTestMetrics = field(default_factory=ParsedTestMetrics)
    mode: str = "standard"
    selected_test_files: list[str] = field(default_factory=list)
    skipped_test_files: list[str] = field(default_factory=list)
    skipped_by_mode: int = 0
    mode_limitations: list[str] = field(default_factory=list)
    from_cache: bool = False
    cached_from_run_id: str | None = None
    cached_at: str | None = None
    fingerprint: str | None = None
    timings_ms: dict[str, int] = field(default_factory=dict)
    quality_summary: dict[str, Any] | None = None
    progress_steps: list[dict[str, Any]] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        data = asdict(self)
        data["metrics"] = self.metrics.to_dict()
        return data


@dataclass
class AIInterpretation:
    """Interprétation Groq strictement fondée sur les résultats réels d'exécution."""

    available: bool
    summary: str
    passed_explanation: str = ""
    failures_analysis: str = ""
    technical_errors: str = ""
    recommendations: list[str] = field(default_factory=list)
    raw_text: str = ""
    error_message: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)
