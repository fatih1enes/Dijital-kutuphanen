"""Antigravity Stop hook: runs `ruff check` on modified Python files before turn completion."""

import json
import os
import shutil
import subprocess
import sys


def allow() -> None:
    sys.stdout.write(json.dumps({"decision": "allow"}) + "\n")
    sys.stdout.flush()


def main() -> None:
    try:
        raw = sys.stdin.read()
        payload = json.loads(raw) if raw.strip() else {}
    except Exception:
        allow()
        return

    if payload.get("terminationReason") != "NO_TOOL_CALL" or payload.get("continuationActive"):
        allow()
        return

    cwd = payload.get("cwd") or os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
    if not os.path.isdir(cwd):
        allow()
        return

    ruff_bin = (
        shutil.which("ruff")
        or r"C:\Users\fatih\AppData\Local\Programs\Python\Python313\Scripts\ruff.exe"
    )
    if not os.path.exists(ruff_bin):
        allow()
        return

    try:
        git_proc = subprocess.run(
            ["git", "status", "--porcelain", "-uall", "--", "*.py"],
            cwd=cwd,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=5,
        )
        if git_proc.returncode != 0 or not git_proc.stdout.strip():
            allow()
            return

        py_files: list[str] = []
        for line in git_proc.stdout.splitlines():
            if len(line) < 4:
                continue
            status = line[:2]
            if "D" in status:
                continue
            rel_path = line[3:].strip().strip('"')
            if " -> " in rel_path:
                rel_path = rel_path.split(" -> ", 1)[1].strip().strip('"')
            full_path = os.path.join(cwd, rel_path)
            if rel_path.endswith(".py") and os.path.isfile(full_path):
                py_files.append(rel_path)

        if not py_files:
            allow()
            return

        ruff_proc = subprocess.run(
            [ruff_bin, "check", "--output-format=concise", *py_files],
            cwd=cwd,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=10,
        )
        if ruff_proc.returncode == 0:
            allow()
            return

        diagnostics = (ruff_proc.stdout or ruff_proc.stderr or "").strip()
        if len(diagnostics) > 2000:
            diagnostics = diagnostics[:2000] + "\n... (truncated)"

        sys.stdout.write(
            json.dumps(
                {
                    "decision": "continue",
                    "reason": (
                        "Değiştirilen Python dosyalarında Ruff lint hataları bulundu. "
                        "Yanıtı tamamlamadan önce bu hataları düzelt:\n" + diagnostics
                    ),
                },
                ensure_ascii=False,
            )
            + "\n"
        )
        sys.stdout.flush()
    except Exception:
        allow()


if __name__ == "__main__":
    main()
