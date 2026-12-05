#!/usr/bin/env python3
"""Package and verify the scoped, read-only review evidence from a Narys checkout."""

import hashlib
import json
import re
import subprocess
import sys
import zipfile
from pathlib import Path, PurePosixPath
from urllib.parse import unquote


ROOT = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
REPORT = ROOT / "docs/research/semantic-extraction-current-state"
ZIP = REPORT.with_suffix(".zip")
PREFIX = REPORT.name
TREE_ROOTS = [
    ".agents/skills/extract-semantic-model",
    "apps/narys/src/app/api/auth",
    "apps/narys/src/app/api/workspaces",
    "apps/narys/src/config",
    "apps/narys/src/feature/semantic-model",
    "apps/narys/src/feature/architecture/application",
    "apps/narys/src/feature/architecture/domain",
    "apps/narys/src/feature/architecture/infrastructure",
    "apps/narys/src/feature/architecture/ui/projection-canvas",
    "apps/narys/src/ui/primitives",
    "apps/narys/evals/extraction",
    "apps/narys/tests/unit",
    "apps/narys/tests/integration",
    "apps/narys/tests/browser",
    "apps/narys/tests/fixtures",
    "docs/sir",
    "docs/extraction",
    "docs/ontology",
    "docs/design/projection",
    "docs/design/prototypes/canvas-storybook/taskboard/src",
    "docs/design/prototypes/canvas-storybook/src/golden",
]
FILES = [
    "AGENTS.md", "ARCHITECTURE.md", "SPEC.md", "EXPERIENCE.md", "DESIGN.md",
    "README.md", "REVIEW.md", "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml",
    "narys.toml", ".narysignore", "apps/narys/package.json", "apps/narys/tsconfig.json",
    "apps/narys/vitest.config.ts", "apps/narys/src/app/page.tsx", "apps/narys/scripts/worker-once.ts",
    "apps/narys/scripts/export-sir.ts",
    "apps/narys/src/feature/architecture/repository-selection-contract.ts",
    "apps/narys/src/feature/architecture/repository-files-contract.ts",
    "apps/narys/src/feature/architecture/ui/code-map.tsx",
    "apps/narys/src/feature/architecture/ui/evidence-panel.tsx",
    "apps/narys/src/feature/architecture/ui/github-session-action.tsx",
    "apps/narys/src/feature/architecture/ui/repository-onboarding.tsx",
    "apps/narys/src/feature/architecture/ui/repository-selection.tsx",
    "apps/narys/src/feature/architecture/ui/repository-picker-workspace.tsx",
    "apps/narys/src/feature/architecture/ui/workspace-entry.tsx",
    "apps/narys/src/feature/architecture/ui/workspace-project-bar.tsx",
    "apps/narys/src/feature/architecture/ui/workspace-setup-client.ts",
    "apps/narys/src/feature/architecture/ui/repository-canvas/narys-repository/messages.ts",
    "docs/design/prototypes/canvas-storybook/src/NarysRepositoryExtraction.stories.tsx",
    "docs/design/prototypes/canvas-storybook/src/ManagedRepositoryWorkspace.stories.tsx",
    "docs/design/prototypes/canvas-storybook/src/RepositorySelection.stories.tsx",
    "docs/design/prototypes/canvas-storybook/src/ProjectionComponents.stories.tsx",
    "docs/design/prototypes/canvas-storybook/.storybook/main.ts",
    "docs/design/prototypes/canvas-storybook/package.json",
    "docs/research/2026-11-29-generating-source-backed-semantic-maps.md",
    "docs/research/2026-12-02-managed-agents-repository-extraction.md",
]
TEXT_SUFFIXES = {".ts", ".tsx", ".mts", ".js", ".mjs", ".cjs", ".css", ".json", ".yml", ".yaml",
                 ".md", ".sql", ".ttl", ".nt", ".rq", ".tsv", ".sha256", ".txt", ".svg", ".toml"}
BLOCKED_PARTS = {".git", ".data", "node_modules", ".next", "test-results", "playwright-report",
                 ".turbo", "validation-reports", "__pycache__", "dist", "build", "coverage"}
PROHIBITED_TEXT = re.compile(
    rb"-----BEGIN (?:OPENSSH |RSA |EC |DSA |ENCRYPTED )?PRIVATE KEY-----"
    rb"|\b(?:sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9_]{24,}"
    rb"|github_pat_[A-Za-z0-9_]{30,}|xox[baprs]-[A-Za-z0-9-]{15,})\b"
)


def git(*args):
    return subprocess.check_output(["git", "-C", str(ROOT), *args])


def eligible(path):
    relative = path.relative_to(ROOT)
    if path.is_symlink() or not path.is_file() or path.suffix not in TEXT_SUFFIXES:
        return False
    if any(part in BLOCKED_PARTS or part.startswith(".env") for part in relative.parts):
        return False
    if path.stat().st_size > 8 * 1024 * 1024:
        raise ValueError(f"Unexpected large file in evidence allowlist: {relative}")
    return True


def record_bytes(archive, manifest, path, original, data, kind, status=None):
    if PROHIBITED_TEXT.search(data):
        raise ValueError(f"Potential secret in {path}")
    archive.writestr(f"{PREFIX}/{path}", data)
    row = {
        "bundlePath": path,
        "originalPath": original,
        "sha256": hashlib.sha256(data).hexdigest(),
        "bytes": len(data),
        "provenance": kind,
    }
    if status is not None:
        row["workingTreeStatus"] = status
    manifest.append(row)


def artifact_provenance(path):
    if path.startswith("artifacts/pinned-source/"):
        return "copied from analyzed Git blobs"
    if path == "artifacts/failed-run.json":
        return "redacted fields extracted from local operational state and recorded observations"
    if path == "artifacts/proposals.probes.json":
        return "locally generated validation traces with authored probe proposals"
    if path in {"artifacts/narys-structural-slice.json", "artifacts/selected-handles.json"}:
        return "excerpt extracted from locally replayed exact inputs"
    if path.startswith("artifacts/") or path.endswith("structural-replay.json") or path.endswith(".scene.json"):
        return "generated by offline production-code replay"
    return "investigation report or reproduction procedure"


statuses = {}
for entry in git("status", "--porcelain=v1", "--no-renames", "-z", "-uall").split(b"\0"):
    if entry:
        statuses[entry[3:].decode()] = entry[:2].decode()

source_paths = {ROOT / path for path in FILES if (ROOT / path).is_file()}
for directory in TREE_ROOTS:
    source_paths.update(path for path in (ROOT / directory).rglob("*") if eligible(path))
for source in sorted(source_paths):
    if source.is_symlink() or not source.resolve().is_relative_to(ROOT):
        raise ValueError(f"Outside repository: {source.relative_to(ROOT)}")

members = []
with zipfile.ZipFile(ZIP, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
    for file in sorted(REPORT.rglob("*")):
        if not file.is_file() or file.is_symlink() or file.name == "manifest.json":
            continue
        path = file.relative_to(REPORT).as_posix()
        original = file.relative_to(ROOT).as_posix()
        if path.startswith("artifacts/pinned-source/"):
            original = path.removeprefix("artifacts/pinned-source/")
        record_bytes(archive, members, path, original, file.read_bytes(), artifact_provenance(path))
    for file in sorted(source_paths):
        path = file.relative_to(ROOT).as_posix()
        record_bytes(archive, members, f"source/{path}", path, file.read_bytes(),
                     "copied without modification from inspected working tree", statuses.get(path, "tracked unchanged"))
    manifest = {
        "format": "Narys semantic extraction architecture review bundle",
        "investigationDate": "2026-12-05",
        "repository": "matejpalenik/narys",
        "sourceWorkingTreeHead": git("rev-parse", "HEAD").decode().strip(),
        "sourceWorkingTreeBranch": git("branch", "--show-current").decode().strip(),
        "analyzedGitRevision": "84f4d3eb95254e53902496a1d6b0a66125e66f71",
        "declaredWorkingTreeBaselineCounts": {"modified": 161, "deleted": 284, "untracked": 1135},
        "scope": "Scoped source and fixture evidence from a dirty working tree. Actual historical extraction input remains distinct.",
        "contractVersions": {
            "SIR": "0.1.0-draft.3",
            "projection": "0.1.0-draft.1",
            "inspector": "0.1.0-draft.1",
            "federation": "software-foundation-integration-draft",
            "extractionSkill": "Unversioned. See individual SHA-256 entries.",
            "openaiSDK": "7.65.0",
            "typescript": "5.9.3",
        },
        "reproduction": "See README.md and measurements/verification.md. Replays use the source checkout and an in-process provider double.",
        "entryCountExcludingManifest": len(members),
        "entries": members,
    }
    encoded = (json.dumps(manifest, indent=2) + "\n").encode()
    archive.writestr(f"{PREFIX}/manifest.json", encoded)
    (REPORT / "manifest.json").write_bytes(encoded)

with zipfile.ZipFile(ZIP) as archive:
    if archive.testzip() is not None:
        raise ValueError("ZIP CRC check failed")
    expected_names = {f"{PREFIX}/{row['bundlePath']}" for row in members} | {f"{PREFIX}/manifest.json"}
    assert set(archive.namelist()) == expected_names
    assert len(archive.namelist()) == len(expected_names)
    for row in members:
        name = f"{PREFIX}/{row['bundlePath']}"
        payload = archive.read(name)
        assert len(payload) == row["bytes"], name
        assert hashlib.sha256(payload).hexdigest() == row["sha256"], name
    md_link = re.compile(r"\]\((?:<([^>]+)>|([^\s)]+))\)")
    for name in sorted(expected_names):
        relative = PurePosixPath(name).relative_to(PREFIX)
        if relative.parts[0] == "source" or relative.suffix != ".md":
            continue
        for match in md_link.finditer(archive.read(name).decode()):
            target = unquote(match[1] or match[2])
            if target.startswith(("#", "http:", "https:", "mailto:")):
                continue
            target, _, anchor = target.partition("#")
            parts = list(relative.parent.parts)
            for segment in PurePosixPath(target).parts:
                if segment == "..":
                    if not parts:
                        raise ValueError(f"{name}: link escapes the bundle: {target}")
                    parts.pop()
                elif segment != ".":
                    parts.append(segment)
            linked = f"{PREFIX}/{'/'.join(parts)}"
            if linked not in expected_names and not any(member.startswith(linked + "/") for member in expected_names):
                raise ValueError(f"{name}: missing link target {target}")
            line = re.fullmatch(r"L(\d+)(?:-L(\d+))?", anchor)
            if line and linked in expected_names:
                last = int(line[2] or line[1])
                if last > len(archive.read(linked).splitlines()):
                    raise ValueError(f"{name}: line anchor outside {target}")

print(json.dumps({"zip": str(ZIP), "bytes": ZIP.stat().st_size,
                  "sha256": hashlib.sha256(ZIP.read_bytes()).hexdigest(),
                  "verifiedEntries": len(members), "sourceFiles": len(source_paths)}, indent=2))
