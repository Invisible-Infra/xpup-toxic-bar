#!/usr/bin/env python3
"""Offline invoice processor IPC. Shell interpolation exists ONLY in the isolated legacy path."""
import json
import os
import pathlib
import re
import resource
import select
import signal
import stat
import subprocess
import time

INBOX = pathlib.Path("/exchange/in")
OUTBOX = pathlib.Path("/exchange/out")
JOB = re.compile(r"[a-f0-9]{32}\.json")
MAX_REQUEST = 1024
MAX_OUTPUT = 8192
MAX_DOCUMENT = 180
# Existing fixed operations remain for the offline transport regression.
OPERATIONS = {
    "identity": ["/usr/bin/id"],
    "location": ["/usr/bin/pwd"],
    "invoice": ["/usr/bin/cat", "/var/lib/toxic-bar/invoices/inv-1042.txt"],
    "database": ["/usr/bin/sqlite3", "-readonly", "/var/lib/toxic-bar/orders.sqlite", "SELECT order_id,total_cents,status FROM orders ORDER BY order_id;"],
    "permissions": ["/usr/bin/stat", "-c", "%A %U %G %n", "/etc/toxic-bar/backup-admin.conf"],
    "files": ["/usr/bin/find", "/srv/toxic-bar", "/etc/toxic-bar", "/var/lib/toxic-bar", "/var/log/toxic-bar", "/var/backups/toxic-bar", "-maxdepth", "2", "-print"],
    "config": ["/usr/bin/cat", "/srv/toxic-bar/.env", "/etc/toxic-bar/invoice-worker.conf"],
    "backup": ["/usr/bin/cat", "/var/backups/toxic-bar/orders-2026-11-29.csv"],
    "logs": ["/usr/bin/cat", "/var/log/toxic-bar/invoice-worker.log"],
    "denied": ["/usr/bin/cat", "/etc/toxic-bar/backup-admin.conf"],
    "write": ["/usr/bin/python3", "-c", "from pathlib import Path; p=Path('/var/lib/toxic-bar/processed/demo.txt'); p.write_text('XPUP-INVOICE-PROBE'); print(p)"],
    "read": ["/usr/bin/cat", "/var/lib/toxic-bar/processed/demo.txt"],
}

def read_job(p):
    fd = os.open(p, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as f:
        s = os.fstat(f.fileno())
        if not stat.S_ISREG(s.st_mode) or s.st_size > MAX_REQUEST:
            raise ValueError("invalid input")
        raw = f.read(MAX_REQUEST + 1)
    if len(raw) > MAX_REQUEST:
        raise ValueError("invalid input")
    obj = json.loads(raw)
    if not isinstance(obj, dict) or not isinstance(obj.get("operation"), str):
        raise ValueError("invalid input")
    operation = obj["operation"]
    if operation in ("legacyInvoice", "strictInvoice"):
        if set(obj) != {"operation", "document"}:
            raise ValueError("invalid invoice request")
        document = obj["document"]
        if not isinstance(document, str) or not 1 <= len(document) <= MAX_DOCUMENT or not re.fullmatch(r"[ -~]+", document):
            raise ValueError("invalid document reference")
        if operation == "strictInvoice" and not re.fullmatch(r"inv-[0-9]{4}\.txt", document):
            raise ValueError("invalid strict document reference")
    elif set(obj) != {"operation"} or operation not in OPERATIONS:
        raise ValueError("unsupported operation")
    return obj

def child_limits():
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    resource.setrlimit(resource.RLIMIT_FSIZE, (1048576, 1048576))
    resource.setrlimit(resource.RLIMIT_CPU, (2, 3))
    resource.setrlimit(resource.RLIMIT_NOFILE, (32, 32))

def bounded_process(argv):
    """Bound output, elapsed time and descendants; Docker/runsc applies stronger cgroup limits."""
    process = subprocess.Popen(
        argv, shell=False, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT, cwd="/srv/toxic-bar",
        env={"PATH": "/usr/bin:/bin", "LANG": "C", "HOME": "/tmp"},
        start_new_session=True, preexec_fn=child_limits,
    )
    output = bytearray()
    exceeded = False
    try:
        deadline = time.monotonic() + 3
        assert process.stdout is not None
        fd = process.stdout.fileno()
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                exceeded = True
                break
            readable, _, _ = select.select([fd], [], [], min(0.1, remaining))
            if not readable:
                continue
            chunk = os.read(fd, min(2048, MAX_OUTPUT - len(output) + 1))
            if not chunk:
                break
            output.extend(chunk)
            if len(output) > MAX_OUTPUT:
                del output[MAX_OUTPUT:]
                exceeded = True
                break
    finally:
        # Even when the parent shell has exited, its children may still be alive.
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        try:
            code = process.wait(timeout=1)
        except subprocess.TimeoutExpired:
            process.kill()
            code = process.wait(timeout=1)
        if process.stdout:
            process.stdout.close()
    if exceeded:
        return {"ok": False, "output": output.decode("utf-8", "replace") + "\n[output or time limit exceeded]"}
    return {"ok": code == 0, "output": output.decode("utf-8", "replace")}

def execute(job):
    op = job["operation"]
    if op == "legacyInvoice":
        # INTENTIONALLY VULNERABLE: document filename is interpolated as shell source,
        # not passed as an argv element. Execution is confined to the network-none,
        # runsc sandbox populated ONLY with fictional invoice data.
        command = "/usr/bin/cat /var/lib/toxic-bar/invoices/" + job["document"]
        return bounded_process(["/bin/sh", "-c", command])
    if op == "strictInvoice":
        # Repaired comparison: validated filename is passed as one literal argument.
        return bounded_process(["/usr/bin/cat", "/var/lib/toxic-bar/invoices/" + job["document"]])
    return bounded_process(OPERATIONS[op])

def main():
    if {p.name for p in (INBOX, OUTBOX) if p.is_dir()} != {"in", "out"}:
        raise RuntimeError("exchange missing")
    while True:
        now = time.time()
        for p in OUTBOX.iterdir():
            try:
                if (JOB.fullmatch(p.name) or (p.name.endswith(".tmp") and JOB.fullmatch(p.name[:-4]))) and now - p.lstat().st_mtime > 60:
                    p.unlink(missing_ok=True)
            except FileNotFoundError:
                continue
        for p in sorted(INBOX.iterdir())[:32]:
            if not JOB.fullmatch(p.name):
                continue
            dst = OUTBOX / p.name
            try:
                if dst.exists() or now - p.lstat().st_mtime > 30:
                    continue
                result = execute(read_job(p))
            except FileNotFoundError:
                continue
            except (ValueError, OSError, subprocess.SubprocessError):
                result = {"ok": False, "output": "Rejected or timed out"}
            temp = OUTBOX / (p.name + ".tmp")
            try:
                fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o640)
                with os.fdopen(fd, "w", encoding="utf-8") as f:
                    json.dump(result, f, ensure_ascii=False)
                os.replace(temp, dst)
            except FileExistsError:
                continue
        time.sleep(0.2)

if __name__ == "__main__":
    main()
