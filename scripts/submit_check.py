"""`make submit-check`: block submission on any license, hygiene or numeric-parity violation.

Checks (all must pass):
  1. required files exist; when submission.yaml sets `repo_url` / `demo_url`, each answers HTTP 200 to a
     logged-out request (the demo's `/`, `/api/health`, `/api/preset/default` and `/api/bench` too).
     `SUBMIT_CHECK_OFFLINE=1` skips the network probes.
  2. no GRID data in the index or anywhere in git object history (`git rev-list --objects --all`):
     no raw feed formats, `meta/`, `series.csv` or `data/cache/` paths, no `data/aggregates/` blob over
     1.5 MB, and no `networth15` / GRID `game_id` keys in any version of `data/aggregates/draft_series.json`
  2b. every commit author, committer and subject in `git log --all` is free of personal handles,
     restricted terms and non-noreply email addresses
  3. tracked text files plus every file under web/src and web/scripts (tracked or not yet): no long or
     medium dashes, no personal paths or handles, no secrets, no unverified-claim markers, no terms
     restricted by the Riot Developer Policy
  4. web build output and dependencies (web/dist, web/node_modules, web/shots) are never tracked
  5. every metric in README.md exists in bench/results.json (decimals, percentages, counts >= 100)
  6. bench/results.json acceptance block is all green
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REQUIRED = [
    "README.md", "LICENSE", "AI_SHOWCASE.md", "submission.yaml", "Makefile", "pyproject.toml",
    "docs/DATA_LICENSE_AND_ATTRIBUTION.md", "docs/api-contract.md", "bench/results.json",
    "data/aggregates/draft_series.json", "data/aggregates/player_pool_cliffs.json",
    "data/aggregates/team_macro_profiles.json", "data/aggregates/etl_manifest.json",
    ".idea/fearlessroom.iml", ".idea/modules.xml", ".idea/misc.xml",
    ".idea/runConfigurations/FearlessRoom_Tests.xml", ".idea/runConfigurations/FearlessRoom_Backtest.xml",
    ".junie/guidelines.md", ".air/workflow-log.md",
    ".idea/runConfigurations/FearlessRoom_Serve.xml", ".idea/runConfigurations/FearlessRoom_Web_Dev.xml",
    "vercel.json", ".vercelignore", "api/index.py",
    "web/package.json", "web/package-lock.json", "web/index.html", "web/src/main.tsx", "web/src/App.tsx",
    "web/scripts/verify_ui.mjs",
]  # fmt: skip
WEB_SCAN_DIRS = ("web/src", "web/scripts")
AGGREGATE_BLOB_LIMIT = 1_500_000  # bytes, per blob under data/aggregates/
PUBLIC_DRAFTS = "data/aggregates/draft_series.json"
TELEMETRY_KEYS = ('"networth15"', '"game_id"')
NOREPLY_EMAIL = re.compile(r"^[A-Za-z0-9._+-]+@users\.noreply\.github\.com$")
WEB_NEVER_TRACKED = ("web/dist/", "web/node_modules/", "web/shots/")
DATA_SUFFIXES = (".zst", ".jsonl", ".parquet", ".sqlite", ".sqlite3", ".duckdb")
# Patterns are assembled from pieces so this file does not trip its own scan.
BANNED = {
    "long dash": "\u2014",
    "medium dash": "\u2013",
    "personal path": "/" + "Users/",
    "local username": "super" + "sw",
    "work handle": "f-" + "lab",
    "unverified marker": "(" + "가설" + ")",
}
SECRET_RE = re.compile(
    r"(AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|sk-[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|"
    r"-----BEGIN [A-Z ]*PRIVATE KEY-----|(?i:api[_-]?key|secret|token)\s*[:=]\s*['\"][A-Za-z0-9_\-]{16,})"
)
POLICY_RE = re.compile(
    r"\b("
    + "|".join(
        [
            "b" + "et",
            "b" + "ets",
            "b" + "etting",
            "wag" + "er\\w*",
            "gam" + "bl\\w*",
            "od" + "ds",
            "sports" + "book",
            "cryp" + "to\\w*",
            "block" + "chain",
        ]
    )
    + r")\b",
    re.I,
)
VERSION_ALLOW = {"3.12", "3.14", "0.1.0", "0.2.0", "2.0", "1.0"}
# Identifiers quoted in README prose, not metrics: a GRID series id, the organizers' forum topic, the API port.
ID_ALLOW = {"2885343", "45930", "8000"}
# Viewport sizes the UI is verified at (1440x900 desktop, 390x844 phone), the default preset's series id,
# and the HTTP status the Fearless guard shows.
UI_ALLOW = {"1440", "900", "390", "844", "3000378", "422"}


def tracked_files() -> list[str]:
    return subprocess.run(
        ["git", "ls-files"], cwd=ROOT, capture_output=True, text=True, check=True
    ).stdout.split()


def history_paths() -> list[str]:
    out = subprocess.run(
        ["git", "rev-list", "--objects", "--all"], cwd=ROOT, capture_output=True, text=True, check=True
    ).stdout
    return [line.split(" ", 1)[1] for line in out.splitlines() if " " in line]


def is_grid_data(path: str) -> bool:
    name = path.rsplit("/", 1)[-1]
    return (
        path.endswith(DATA_SUFFIXES)
        or name == "series.csv"
        or path.startswith(("meta/", "data/cache/"))
        or "/meta/" in path
    )


def history_blobs() -> list[tuple[str, str, int]]:
    """(sha, path, size) for every blob reachable from any ref."""
    out = subprocess.run(
        ["git", "rev-list", "--objects", "--all"], cwd=ROOT, capture_output=True, text=True, check=True
    ).stdout
    pairs = [line.split(" ", 1) for line in out.splitlines() if " " in line]
    if not pairs:
        return []
    batch = subprocess.run(
        ["git", "cat-file", "--batch-check=%(objectname) %(objecttype) %(objectsize)"],
        cwd=ROOT,
        input="\n".join(sha for sha, _ in pairs) + "\n",
        capture_output=True,
        text=True,
        check=True,
    ).stdout.splitlines()
    return [
        (sha, path, int(info.split()[2]))
        for (sha, path), info in zip(pairs, batch, strict=True)
        if info.split()[1] == "blob"
    ]


def check_history_blobs(blobs: list[tuple[str, str, int]]) -> list[str]:
    errors = [
        f"data/aggregates blob over {AGGREGATE_BLOB_LIMIT:,} bytes in git history: {path} ({size:,} bytes, {sha[:10]})"
        for sha, path, size in blobs
        if path.startswith("data/aggregates/") and size > AGGREGATE_BLOB_LIMIT
    ]
    for sha, path, _size in blobs:
        if path != PUBLIC_DRAFTS:
            continue
        text = subprocess.run(
            ["git", "cat-file", "blob", sha], cwd=ROOT, capture_output=True, text=True, check=True
        ).stdout
        errors += [
            f"per-game telemetry key {k} in {path} blob {sha[:10]}" for k in TELEMETRY_KEYS if k in text
        ]
    return errors


def commit_identities() -> list[str]:
    return subprocess.run(
        ["git", "log", "--all", "--format=%an %ae %cn %ce %s"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    ).stdout.splitlines()


def check_identities(lines: list[str]) -> list[str]:
    errors = []
    for line in lines:
        for label, needle in BANNED.items():
            if needle in line:
                errors.append(f"{label} in commit identity or subject: {line[:90]}")
        if m := POLICY_RE.search(line):
            errors.append(f"restricted term {m.group(0)!r} in commit identity or subject: {line[:90]}")
        emails = [w for w in line.split() if "@" in w]
        errors += [f"non-noreply email in git history: {e}" for e in emails if not NOREPLY_EMAIL.match(e)]
    return errors


def check_files(files: list[str]) -> list[str]:
    return [f"missing required file: {f}" for f in REQUIRED if not (ROOT / f).exists()] + check_links()


DEMO_PATHS = ("/", "/api/health", "/api/preset/default", "/api/bench")


def submission_url(key: str) -> str | None:
    text = (ROOT / "submission.yaml").read_text(encoding="utf-8")
    m = re.search(rf"^{key}:\s*(https://\S+)", text, re.M)
    return m.group(1) if m else None


def http_status(url: str) -> int | str:
    """Status of a logged-out GET: no cookies, no tokens, no auth header."""
    req = urllib.request.Request(url, headers={"User-Agent": "fearlessroom-submit-check"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code
    except OSError as e:
        return f"unreachable ({e})"


def check_links() -> list[str]:
    if os.environ.get("SUBMIT_CHECK_OFFLINE") == "1":
        return []
    urls = []
    if repo := submission_url("repo_url"):
        urls.append(repo)
    if demo := submission_url("demo_url"):
        urls += [demo.rstrip("/") + p for p in DEMO_PATHS]
    return [f"logged-out GET {u} -> {st}" for u in urls if (st := http_status(u)) != 200]


def check_data(files: list[str]) -> list[str]:
    errors = [f"GRID data tracked: {f}" for f in files if is_grid_data(f)]
    errors += [f"GRID data in git history: {p}" for p in history_paths() if is_grid_data(p)]
    return errors + check_history_blobs(history_blobs())


def web_files() -> list[str]:
    """Web sources on disk, so the scan also covers files that are not committed yet."""
    return sorted(
        str(p.relative_to(ROOT))
        for d in WEB_SCAN_DIRS
        if (ROOT / d).is_dir()
        for p in (ROOT / d).rglob("*")
        if p.is_file()
    )


def check_web_artifacts(files: list[str]) -> list[str]:
    return [f"web build artifact tracked: {f}" for f in files if f.startswith(WEB_NEVER_TRACKED)]


def check_text(files: list[str]) -> list[str]:
    errors = []
    for f in files:
        path = ROOT / f
        try:
            text = path.read_text(encoding="utf-8")
        except (UnicodeDecodeError, FileNotFoundError):
            continue
        for label, needle in BANNED.items():
            if needle in text:
                errors.append(f"{label} in {f}")
        if SECRET_RE.search(text):
            errors.append(f"possible secret in {f}")
        if m := POLICY_RE.search(text):
            errors.append(f"restricted term {m.group(0)!r} in {f}")
    return errors


def numeric_leaves(obj) -> set[str]:
    out: set[str] = set()
    if isinstance(obj, dict):
        for v in obj.values():
            out |= numeric_leaves(v)
    elif isinstance(obj, list):
        for v in obj:
            out |= numeric_leaves(v)
    elif isinstance(obj, (int, float)) and not isinstance(obj, bool):
        for v in (obj, abs(obj)):
            out |= {_fmt(v), _fmt(round(v * 100, 1)), _fmt(round(v * 100, 2))}
            if isinstance(v, float):
                out |= {_fmt(round(v, 1)), _fmt(round(v, 2)), _fmt(round(v, 3))}
    return out


def _fmt(v: float) -> str:
    return f"{v:.6f}".rstrip("0").rstrip(".")


def readme_numbers(text: str) -> list[str]:
    text = re.sub(r"```.*?```", "", text, flags=re.S)  # code blocks
    text = re.sub(r"\]\([^)]*\)", "]", text)  # link targets
    text = re.sub(
        r"[\w./-]+\.(py|md|json|yaml|xml|toml|iml|tsx|ts|mjs|css)(:\d+(-\d+)?)?", "", text
    )  # file paths with line anchors
    text = re.sub(r"\d{4}-\d{2}-\d{2}", "", text)  # dates
    nums = re.findall(r"(?<![\w.])-?\+?(\d{1,3}(?:,\d{3})+|\d+\.\d+|\d{3,})(?![\w.])", text)
    out = []
    for n in nums:
        n = n.replace(",", "")
        if n in VERSION_ALLOW | ID_ALLOW | UI_ALLOW or (n.isdigit() and 2024 <= int(n) <= 2027):
            continue
        out.append(n)
    return out


def check_parity() -> list[str]:
    results = json.loads((ROOT / "bench/results.json").read_text(encoding="utf-8"))
    allowed = numeric_leaves(results)
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    missing = sorted({n for n in readme_numbers(readme) if _fmt(float(n)) not in allowed})
    errors = [f"README number not found in bench/results.json: {n}" for n in missing]
    if not results.get("acceptance", {}).get("all_passed"):
        errors.append("bench/results.json acceptance.all_passed is not true")
    return errors


def main() -> int:
    files = tracked_files()
    scanned = sorted(set(files) | set(web_files()))
    checks = {
        "required files + public links": check_files(files),
        "GRID data (index + history blobs)": check_data(files),
        "git identities (git log --all)": check_identities(commit_identities()),
        "web artifacts untracked": check_web_artifacts(files),
        "hygiene scan": check_text(scanned),
        "README <-> bench/results.json parity": check_parity(),
    }
    failed = False
    for name, errors in checks.items():
        status = "PASS" if not errors else "FAIL"
        failed |= bool(errors)
        scope = f" ({len(scanned)} files: tracked + {len(web_files())} under web/src, web/scripts)"
        print(f"[{status}] {name}" + (scope if name == "hygiene scan" else ""))
        for e in errors[:30]:
            print(f"       {e}")
    print("submit-check:", "FAIL" if failed else "PASS")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
