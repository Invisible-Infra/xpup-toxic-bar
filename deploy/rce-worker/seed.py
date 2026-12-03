#!/usr/bin/env python3
"""Materialize only the version-controlled synthetic fixture manifest during image build."""
import json
import os
import pathlib
import sqlite3

ROOTS = tuple(pathlib.PurePosixPath(p) for p in ("/srv/toxic-bar", "/etc/toxic-bar", "/var/lib/toxic-bar", "/var/log/toxic-bar", "/var/backups/toxic-bar"))
OWNERS = {"root": (0, 0), "root:www-data": (0, 33), "www-data": (33, 33)}

def target(value):
    p = pathlib.PurePosixPath(value)
    if ".." in p.parts or not any(p == root or root in p.parents for root in ROOTS):
        raise ValueError(f"Outside fixture roots: {value}")
    return pathlib.Path(p)

def permissions(p, entry):
    os.chown(p, *OWNERS[entry["owner"]])
    p.chmod(int(entry["mode"], 8))

def materialize(manifest):
    for entry in manifest["directories"]:
        p = target(entry["path"])
        p.mkdir(parents=True, exist_ok=True)
        permissions(p, entry)
    for entry in manifest["files"]:
        p = target(entry["path"])
        p.write_text(entry["content"], encoding="utf-8")
        permissions(p, entry)
    entry = manifest["sqlite"]
    p = target(entry["path"])
    with sqlite3.connect(p) as db:
        for table in entry["tables"]:
            name = table["name"]
            db.execute(f'CREATE TABLE {name} ({", ".join(table["columns"])})')
            placeholders = ",".join("?" for _ in table["columns"])
            db.executemany(f"INSERT INTO {name} VALUES ({placeholders})", table["rows"])
    permissions(p, entry)

if __name__ == "__main__":
    with open("/tmp/xpup-rce-fixtures.json", encoding="utf-8") as source:
        materialize(json.load(source))
