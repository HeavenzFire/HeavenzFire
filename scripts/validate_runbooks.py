#!/usr/bin/env python3
"""Validate Q16 runbook Markdown links and repository-backed Python commands.

Uses only the Python standard library. Does not execute commands from documentation.
"""
from __future__ import annotations
import argparse
import re
import shlex
import urllib.parse
from pathlib import Path

LINK_RE = re.compile(r"(?<!!)\[[^\]]*\]\((?:<([^>]+)>|([^\s)]+))(?:\s+[^)]*)?\)")
HEADING_RE = re.compile(r"^#{1,6}\s+(.+?)\s*#*\s*$")
PYTHON_NAMES = {"python", "python3", "py"}

def heading_slug(text: str) -> str:
    text = re.sub(r"\x60([^\x60]+)\x60", r"\1", text)
    text = re.sub(r"\*\*|__|\*|_|~~", "", text).strip().lower()
    text = re.sub(r"[^\w\- ]", "", text, flags=re.UNICODE)
    return re.sub(r"[\s]+", "-", text).strip("-")

def markdown_anchors(path: Path) -> set[str]:
    anchors, counts = set(), {}
    for line in path.read_text(encoding="utf-8").splitlines():
        match = HEADING_RE.match(line)
        if match:
            slug = heading_slug(match.group(1))
            count = counts.get(slug, 0)
            counts[slug] = count + 1
            anchors.add(slug if count == 0 else f"{slug}-{count}")
    return anchors

def validate_links(root: Path, markdown_files: list[Path]) -> list[str]:
    errors = []
    for source in markdown_files:
        for line_no, line in enumerate(source.read_text(encoding="utf-8").splitlines(), 1):
            for match in LINK_RE.finditer(line):
                raw = (match.group(1) or match.group(2) or "").strip()
                parsed = urllib.parse.urlsplit(raw)
                if parsed.scheme or raw.startswith("//"):
                    continue
                target_text = urllib.parse.unquote(parsed.path)
                target = source if not target_text else (source.parent / target_text).resolve()
                try:
                    target.relative_to(root.resolve())
                except ValueError:
                    errors.append(f"{source.relative_to(root)}:{line_no}: link escapes repository: {raw}")
                    continue
                if not target.exists() or not target.is_file():
                    errors.append(f"{source.relative_to(root)}:{line_no}: missing link target: {raw}")
                    continue
                if parsed.fragment and urllib.parse.unquote(parsed.fragment) not in markdown_anchors(target):
                    anchor = urllib.parse.unquote(parsed.fragment)
                    errors.append(f"{source.relative_to(root)}:{line_no}: missing anchor #{anchor} in {target.relative_to(root)}")
    return errors

def validate_python_commands(root: Path, markdown_files: list[Path]) -> list[str]:
    errors = []
    for source in markdown_files:
        lines = source.read_text(encoding="utf-8").splitlines()
        in_fence, fence_char, fence_len, language = False, "", 0, ""
        for line_no, line in enumerate(lines, 1):
            fence = re.match(r"^\s*(\x60{3,}|~{3,})\s*([\w+-]*)", line)
            if fence:
                marker, lang = fence.groups()
                if not in_fence:
                    in_fence, fence_char, fence_len, language = True, marker[0], len(marker), lang.lower()
                elif marker[0] == fence_char and len(marker) >= fence_len:
                    in_fence = False
                continue
            if not in_fence or language not in {"powershell", "pwsh", "bash", "sh", "shell", "cmd", "batch"}:
                continue
            stripped = line.strip()
            if not stripped or stripped.startswith(("#", "//", "REM ")):
                continue
            try:
                tokens = shlex.split(stripped, posix=False)
            except ValueError:
                continue
            if not tokens or Path(tokens[0].strip('"')).name.lower() not in PYTHON_NAMES:
                continue
            args = [token.strip('"') for token in tokens[1:]]
            if not args:
                errors.append(f"{source.relative_to(root)}:{line_no}: Python command has no target")
            elif args[0] == "-m" and len(args) >= 2:
                if args[1] == "unittest":
                    for module in args[2:]:
                        if module.startswith("-"):
                            continue
                        candidate = Path(*module.split(".")).with_suffix(".py")
                        if not (root / candidate).is_file() and not (root / candidate / "__init__.py").is_file():
                            errors.append(f"{source.relative_to(root)}:{line_no}: missing unittest module: {module}")
            elif not args[0].startswith("-"):
                candidate = Path(args[0])
                if candidate.suffix == ".py" and not (root / candidate).is_file():
                    errors.append(f"{source.relative_to(root)}:{line_no}: missing Python script: {candidate.as_posix()}")
    return errors

def validate(root: Path, docs: Path) -> list[str]:
    root, docs = root.resolve(), docs.resolve()
    if not docs.is_dir():
        return [f"documentation directory does not exist: {docs}"]
    files = sorted(docs.rglob("*.md"))
    if not files:
        return [f"no Markdown files found under {docs}"]
    return validate_links(root, files) + validate_python_commands(root, files)

def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--docs", type=Path, default=Path("docs/runbooks"))
    args = parser.parse_args(argv)
    root = args.root.resolve()
    docs = args.docs if args.docs.is_absolute() else root / args.docs
    errors = validate(root, docs)
    if errors:
        print(f"Q16 validation: FAIL ({len(errors)} issue(s))")
        for error in errors:
            print(f"ERROR: {error}")
        return 1
    print(f"Q16 validation: PASS ({len(list(docs.rglob('*.md')))} Markdown files; relative links, anchors, and documented Python targets checked)")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
