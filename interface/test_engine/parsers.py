"""Parseurs déterministes des sorties réelles de pytest, unittest, Jest, Vitest, Node, PHPUnit et Pest."""

from __future__ import annotations

import os
import re

from interface.test_engine.models import ParsedTestMetrics, SlowTestInfo

# Seuil au-delà duquel un test individuel est signalé comme lent (en millisecondes)
SLOW_TEST_THRESHOLD_MS = int(os.getenv("GENIUS_SLOW_TEST_MS", "500"))

# Signatures fiables de dépendances manquantes ou d'erreurs de configuration
MISSING_DEP_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"ModuleNotFoundError:\s*No module named ['\"]([^'\"]+)['\"]"), "Module Python manquant : {}"),
    (re.compile(r"ImportError:\s*cannot import name ['\"]([^'\"]+)['\"]"), "Import Python impossible : {}"),
    (re.compile(r"No module named (pytest|[A-Za-z0-9_.-]+)"), "Module Python manquant : {}"),
    (re.compile(r"Cannot find module ['\"]([^'\"]+)['\"]"), "Module Node.js manquant : {}"),
    (re.compile(r"Error \[ERR_MODULE_NOT_FOUND\]:\s*(.+)"), "Module ES manquant : {}"),
    (re.compile(r"(phpunit|pest|jest|vitest):\s*(?:not found|command not found)", re.IGNORECASE), "Binaire de test introuvable : {}"),
    (re.compile(r"Could not open input file:\s*(vendor/bin/\S+)", re.IGNORECASE), "Dépendance Composer manquante : {}"),
    (re.compile(r"vendor/autoload\.php.*No such file", re.IGNORECASE), "Autoloadeur Composer absent (vendor/autoload.php manquant)."),
]

CONFIG_ERROR_PATTERNS: list[re.Pattern[str]] = [
    re.compile(r"SyntaxError:", re.IGNORECASE),
    re.compile(r"IndentationError:", re.IGNORECASE),
    re.compile(r"Parse error:", re.IGNORECASE),
    re.compile(r"ERROR collecting\s+", re.IGNORECASE),
    re.compile(r"Could not read configuration file", re.IGNORECASE),
    re.compile(r"Invalid JSON", re.IGNORECASE),
]


def _detect_env_errors(combined: str, metrics: ParsedTestMetrics) -> None:
    for regex, template in MISSING_DEP_PATTERNS:
        m = regex.search(combined)
        if m:
            metrics.missing_dependency = True
            detail = m.group(1).strip() if m.lastindex else ""
            metrics.missing_dependency_detail = (
                template.format(detail) if "{}" in template else template
            )
            break

    for regex in CONFIG_ERROR_PATTERNS:
        if regex.search(combined):
            metrics.config_error = True
            break


def _parse_pytest(combined: str, metrics: ParsedTestMetrics) -> None:
    # Ex: "=== 3 passed, 1 failed, 2 skipped, 1 error in 0.42s ==="
    summary_line = ""
    for line in reversed(combined.splitlines()):
        if re.search(r"\b\d+\s+(?:passed|failed|error|errors|skipped|xfailed|xpassed)\b", line):
            summary_line = line
            break

    if summary_line:
        metrics.parsed_reliably = True
        for pattern, attr in (
            (r"(\d+)\s+passed\b", "passed"),
            (r"(\d+)\s+failed\b", "failed"),
            (r"(\d+)\s+skipped\b", "skipped"),
            (r"(\d+)\s+errors?\b", "errors"),
            (r"(\d+)\s+xfailed\b", "skipped"),
            (r"(\d+)\s+xpassed\b", "passed"),
        ):
            m = re.search(pattern, summary_line)
            if m:
                setattr(metrics, attr, getattr(metrics, attr) + int(m.group(1)))

    for m in re.finditer(r"^(?:FAILED|ERROR)\s+(\S+)", combined, re.MULTILINE):
        name = m.group(1).strip()
        if name not in metrics.failed_cases:
            metrics.failed_cases.append(name)

    if metrics.parsed_reliably:
        metrics.discovered = metrics.passed + metrics.failed + metrics.skipped + metrics.errors
    else:
        m_col = re.search(r"collected\s+(\d+)\s+items?", combined)
        if m_col:
            metrics.discovered = int(m_col.group(1))

    # Extrait les durées réelles produites par `pytest --durations=5`
    for m in re.finditer(r"^\s*(\d+(?:\.\d+)?)s\s+(call|setup|teardown)\s+(\S+)", combined, re.MULTILINE):
        dur_ms = int(round(float(m.group(1)) * 1000))
        if dur_ms >= SLOW_TEST_THRESHOLD_MS:
            metrics.slow_tests.append(SlowTestInfo(name=m.group(3).strip(), duration_ms=dur_ms, phase=m.group(2)))


def _parse_unittest(combined: str, metrics: ParsedTestMetrics) -> None:
    m_ran = re.search(r"Ran\s+(\d+)\s+tests?\s+in\s+", combined)
    if not m_ran:
        return

    total = int(m_ran.group(1))
    metrics.discovered = total
    metrics.parsed_reliably = True

    failures = 0
    errors = 0
    skipped = 0

    m_failed = re.search(r"FAILED\s*\(([^)]+)\)", combined)
    if m_failed:
        details = m_failed.group(1)
        mf = re.search(r"failures=(\d+)", details)
        me = re.search(r"errors=(\d+)", details)
        ms = re.search(r"skipped=(\d+)", details)
        if mf:
            failures = int(mf.group(1))
        if me:
            errors = int(me.group(1))
        if ms:
            skipped = int(ms.group(1))
    else:
        m_ok = re.search(r"OK\s*\(([^)]+)\)", combined)
        if m_ok:
            ms = re.search(r"skipped=(\d+)", m_ok.group(1))
            if ms:
                skipped = int(ms.group(1))

    metrics.failed = failures
    metrics.errors = errors
    metrics.skipped = skipped
    metrics.passed = max(0, total - failures - errors - skipped)

    for m in re.finditer(r"^(?:FAIL|ERROR):\s+(.+)$", combined, re.MULTILINE):
        name = m.group(1).strip()
        if name not in metrics.failed_cases:
            metrics.failed_cases.append(name)


def _parse_jest_or_vitest(combined: str, metrics: ParsedTestMetrics) -> None:
    # Ex Jest:   "Tests:       1 failed, 2 skipped, 3 passed, 6 total"
    # Ex Vitest: "Tests  1 failed | 3 passed (4)"
    m_line = re.search(r"^\s*Tests\s*:?\s+(.+)$", combined, re.MULTILINE)
    if m_line:
        line = m_line.group(1)
        mp = re.search(r"(\d+)\s+passed\b", line)
        mf = re.search(r"(\d+)\s+failed\b", line)
        ms = re.search(r"(\d+)\s+skipped\b", line)
        mt = re.search(r"(\d+)\s+total\b", line)
        m_paren = re.search(r"\((\d+)\)", line)

        if mp or mf or ms:
            metrics.parsed_reliably = True
            metrics.passed = int(mp.group(1)) if mp else 0
            metrics.failed = int(mf.group(1)) if mf else 0
            metrics.skipped = int(ms.group(1)) if ms else 0
            if mt:
                metrics.discovered = int(mt.group(1))
            elif m_paren:
                metrics.discovered = int(m_paren.group(1))
            else:
                metrics.discovered = metrics.passed + metrics.failed + metrics.skipped

    for m in re.finditer(r"^\s*(?:●|×|FAIL)\s+(.+)$", combined, re.MULTILINE):
        name = m.group(1).strip()
        if len(name) < 120 and name not in metrics.failed_cases:
            metrics.failed_cases.append(name)

    # Extrait les tests lents Jest/Vitest (ex: "✓ long test (1240 ms)")
    for m in re.finditer(r"^\s*[✓✔×]\s+(.+?)\s+\((\d+)\s*ms\)\s*$", combined, re.MULTILINE):
        dur_ms = int(m.group(2))
        if dur_ms >= SLOW_TEST_THRESHOLD_MS:
            metrics.slow_tests.append(SlowTestInfo(name=m.group(1).strip(), duration_ms=dur_ms))


def _parse_node_test(combined: str, metrics: ParsedTestMetrics) -> None:
    # Format TAP / spec Node.js (v18+) : "# tests 3", "ℹ pass 2", "ℹ fail 1", "ℹ skipped 0"
    mt = re.search(r"^[#ℹ]\s*tests\s+(\d+)\s*$", combined, re.MULTILINE | re.IGNORECASE)
    mp = re.search(r"^[#ℹ]\s*pass\s+(\d+)\s*$", combined, re.MULTILINE | re.IGNORECASE)
    mf = re.search(r"^[#ℹ]\s*fail\s+(\d+)\s*$", combined, re.MULTILINE | re.IGNORECASE)
    ms = re.search(r"^[#ℹ]\s*skipped\s+(\d+)\s*$", combined, re.MULTILINE | re.IGNORECASE)

    if mt or mp or mf:
        metrics.parsed_reliably = True
        metrics.passed = int(mp.group(1)) if mp else 0
        metrics.failed = int(mf.group(1)) if mf else 0
        metrics.skipped = int(ms.group(1)) if ms else 0
        metrics.discovered = (
            int(mt.group(1)) if mt else metrics.passed + metrics.failed + metrics.skipped
        )

    for m in re.finditer(r"^not ok \d+\s*-\s*(.+)$", combined, re.MULTILINE):
        name = m.group(1).strip()
        if name not in metrics.failed_cases:
            metrics.failed_cases.append(name)

    # Extrait les tests lents node:test (ex: "✔ long test (650.12ms)")
    for m in re.finditer(r"^\s*[✔✖✓×]\s+(.+?)\s+\((\d+(?:\.\d+)?)\s*ms\)\s*$", combined, re.MULTILINE):
        dur_ms = int(round(float(m.group(2))))
        if dur_ms >= SLOW_TEST_THRESHOLD_MS:
            metrics.slow_tests.append(SlowTestInfo(name=m.group(1).strip(), duration_ms=dur_ms))


def _parse_phpunit_or_pest(combined: str, metrics: ParsedTestMetrics) -> None:
    # Pest : "Tests:    2 failed, 3 passed (5 assertions)"
    m_pest = re.search(r"Tests:\s+([^\n]*(?:passed|failed)[^\n]*)", combined, re.IGNORECASE)
    if m_pest:
        line = m_pest.group(1)
        mp = re.search(r"(\d+)\s+passed\b", line, re.IGNORECASE)
        mf = re.search(r"(\d+)\s+failed\b", line, re.IGNORECASE)
        ms = re.search(r"(\d+)\s+skipped\b", line, re.IGNORECASE)
        if mp or mf or ms:
            metrics.parsed_reliably = True
            metrics.passed = int(mp.group(1)) if mp else 0
            metrics.failed = int(mf.group(1)) if mf else 0
            metrics.skipped = int(ms.group(1)) if ms else 0
            metrics.discovered = metrics.passed + metrics.failed + metrics.skipped
            return

    # PHPUnit OK : "OK (5 tests, 10 assertions)"
    m_ok = re.search(r"OK\s*\((\d+)\s+tests?", combined)
    if m_ok:
        total = int(m_ok.group(1))
        metrics.parsed_reliably = True
        metrics.discovered = total
        metrics.passed = total
        return

    # PHPUnit summary : "Tests: 5, Assertions: 8, Errors: 1, Failures: 2, Skipped: 1."
    m_sum = re.search(r"Tests:\s*(\d+)(?:,\s*Assertions:\s*\d+)?([^\n]*)", combined)
    if m_sum:
        total = int(m_sum.group(1))
        rest = m_sum.group(2)
        mf = re.search(r"Failures:\s*(\d+)", rest)
        me = re.search(r"Errors:\s*(\d+)", rest)
        ms = re.search(r"Skipped:\s*(\d+)", rest)
        mi = re.search(r"Incomplete:\s*(\d+)", rest)
        failures = int(mf.group(1)) if mf else 0
        errors = int(me.group(1)) if me else 0
        skipped = (int(ms.group(1)) if ms else 0) + (int(mi.group(1)) if mi else 0)
        metrics.parsed_reliably = True
        metrics.discovered = total
        metrics.failed = failures
        metrics.errors = errors
        metrics.skipped = skipped
        metrics.passed = max(0, total - failures - errors - skipped)

    for m in re.finditer(r"^\d+\)\s+([A-Za-z0-9_\\:]+)$", combined, re.MULTILINE):
        name = m.group(1).strip()
        if name not in metrics.failed_cases:
            metrics.failed_cases.append(name)


def parse_test_output(runner: str, stdout: str, stderr: str) -> ParsedTestMetrics:
    """Parse réellement la sortie du runner sans jamais inventer de résultat."""
    combined = f"{stdout}\n{stderr}".strip()
    metrics = ParsedTestMetrics()
    if not combined:
        return metrics

    _detect_env_errors(combined, metrics)

    if runner == "pytest":
        _parse_pytest(combined, metrics)
    elif runner == "unittest":
        _parse_unittest(combined, metrics)
    elif runner in {"jest", "vitest"}:
        _parse_jest_or_vitest(combined, metrics)
    elif runner == "node_test":
        _parse_node_test(combined, metrics)
    elif runner == "npm_test":
        # Essaie les formats JS courants sans rien inventer
        _parse_jest_or_vitest(combined, metrics)
        if not metrics.parsed_reliably:
            _parse_node_test(combined, metrics)
    elif runner in {"phpunit", "pest"}:
        _parse_phpunit_or_pest(combined, metrics)

    # Trie et dédoublonne les tests lents par durée décroissante
    if metrics.slow_tests:
        seen: dict[str, SlowTestInfo] = {}
        for st in metrics.slow_tests:
            existing = seen.get(st.name)
            if not existing or st.duration_ms > existing.duration_ms:
                seen[st.name] = st
        metrics.slow_tests = sorted(seen.values(), key=lambda x: -x.duration_ms)[:10]

    return metrics
