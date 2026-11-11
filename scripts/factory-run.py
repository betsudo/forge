#!/usr/bin/env python3
"""Run one explicit Pi role and retain aggregate-only local evidence."""
import argparse
import fcntl
import json
import os
from pathlib import Path
import signal
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
ROLES = ("product-manager", "developer", "reviewer", "cloudflare", "designer")
BUCKETS = ("input", "output", "cacheRead", "cacheWrite")


def git(*args):
    return subprocess.check_output(["git", "-C", ROOT, *args], text=True).strip()


def summarize(events):
    counts = dict(turns=0, tool_calls=0, tool_errors=0, assistant_messages=0)
    usage = dict.fromkeys(BUCKETS, 0)
    failed = None
    output = ""
    for event in events:
        kind = event.get("type")
        if kind == "turn_start":
            counts["turns"] += 1
        elif kind == "tool_execution_start":
            counts["tool_calls"] += 1
        elif kind == "tool_execution_end" and event.get("isError"):
            counts["tool_errors"] += 1
        elif kind == "message_end":
            msg = event.get("message", {})
            if msg.get("role") != "assistant":
                continue
            counts["assistant_messages"] += 1
            failed = msg.get("stopReason") in ("error", "aborted")
            for key in BUCKETS:
                value = (msg.get("usage") or {}).get(key)
                usage[key] = (usage[key] + value
                              if usage[key] is not None and type(value) is int and value >= 0
                              else None)
            output = "\n".join(c.get("text", "") for c in msg.get("content", [])
                               if c.get("type") == "text")
    if not counts["assistant_messages"]:
        usage = dict.fromkeys(BUCKETS)
    return counts, usage, failed, output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("role", choices=ROLES)
    parser.add_argument("task", type=Path, help="Markdown work item outside the checkout")
    parser.add_argument("--seconds", type=int, default=180)
    args = parser.parse_args()
    if not 1 <= args.seconds <= 900:
        parser.error("seconds must be 1..900")
    task = args.task.resolve()
    if task.is_relative_to(ROOT) or not task.is_file() or not 1 <= task.stat().st_size <= 16384:
        parser.error("task must be an external, nonempty file of at most 16 KiB")
    common = Path(git("rev-parse", "--path-format=absolute", "--git-common-dir"))
    if args.role == "developer" and (
        common == ROOT / ".git" or not git("branch", "--show-current").startswith("codex/")
        or git("status", "--porcelain")
    ):
        parser.error("developer requires a clean linked codex/ issue worktree")
    state = common / "forge-factory"
    state.mkdir(mode=0o700, exist_ok=True)
    with (state / "run.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            parser.error("another Forge factory run holds the lease")
        head = git("rev-parse", "HEAD")
        role = ROOT / ".pi" / "agents" / f"{args.role}.agent.md"
        tools = "read,grep,find,ls"
        if args.role == "developer":
            tools += ",edit,write"
        cmd = ["pi", "--offline", "--no-approve", "--no-extensions", "--no-skills",
               "--no-prompt-templates", "--no-themes", "--no-context-files", "--no-session", "--mode", "json",
               "--tools", tools, "--append-system-prompt", str(ROOT / "AGENTS.md"),
               "--append-system-prompt", str(role)]
        if args.role == "cloudflare":
            cmd += ["--skill", str(ROOT / ".pi/skills/cloudflare/SKILL.md")]
        settings = json.loads((ROOT / ".pi/settings.json").read_text())
        cmd += ["--provider", settings["defaultProvider"], "--model", settings["defaultModel"],
                "--thinking", settings["defaultThinkingLevel"], "@" + str(task),
                "Carry out the attached work item within the Forge role and policy."]
        started = time.monotonic()
        timed_out = False
        with tempfile.TemporaryFile() as raw:
            proc = subprocess.Popen(cmd, cwd=ROOT, stdin=subprocess.DEVNULL, stdout=raw,
                                    start_new_session=True)
            try:
                proc.wait(timeout=args.seconds)
            except (subprocess.TimeoutExpired, KeyboardInterrupt):
                timed_out = True
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                proc.wait()
            raw.seek(0)
            def events():
                for line in raw:
                    try:
                        event = json.loads(line)
                    except (ValueError, UnicodeError):
                        continue
                    if isinstance(event, dict):
                        yield event
            counts, usage, failed, output = summarize(events())
        status = ("interrupted" if timed_out else "failed" if proc.returncode or failed
                  or not output.strip() else "completed")
        receipt = dict(schema=1, role=args.role, head_before=head, head_after=git("rev-parse", "HEAD"),
                       elapsed_seconds=round(time.monotonic() - started, 3), exit_code=proc.returncode,
                       status=status, usage=usage, **counts)
        with tempfile.NamedTemporaryFile(mode="w", dir=state, prefix="run-", suffix=".json",
                                         delete=False) as file:
            json.dump(receipt, file, indent=2)
            print(f"Receipt: {file.name}")
        print(json.dumps(receipt))
        if status == "completed":
            print(output)
        return 0 if status == "completed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
