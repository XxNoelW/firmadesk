#!/usr/bin/env python3
"""Read applied D1 migration names from wrangler d1 execute --json output.

`no such table: d1_migrations` is printed on stdout when --json is set.
"""
import json
import sys


def applied_names(stdout: str, stderr: str = "") -> list[str]:
    blob = f"{stdout}\n{stderr}"
    lowered = blob.lower()
    if "no such table" in lowered and "d1_migrations" in lowered:
        return []
    start = stdout.find("[")
    obj = stdout.find("{")
    if start < 0 or (obj >= 0 and obj < start):
        start = obj
    if start < 0:
        raise SystemExit("Could not read d1_migrations:\n" + blob)
    try:
        data = json.loads(stdout[start:])
    except json.JSONDecodeError as err:
        raise SystemExit("Could not read d1_migrations:\n" + blob) from err
    rows = data if isinstance(data, list) else [data]
    names: list[str] = []
    for item in rows:
        if not isinstance(item, dict):
            continue
        if item.get("success") is False or "error" in item:
            text = json.dumps(item)
            if "no such table" in text.lower() and "d1_migrations" in text.lower():
                return []
            raise SystemExit("Could not read d1_migrations:\n" + text)
        for row in item.get("results") or []:
            name = row.get("name")
            if name:
                names.append(name)
    return names


def main() -> None:
    stdout = open(sys.argv[1], encoding="utf-8", errors="replace").read() if len(sys.argv) > 1 else sys.stdin.read()
    stderr = open(sys.argv[2], encoding="utf-8", errors="replace").read() if len(sys.argv) > 2 else ""
    for name in applied_names(stdout, stderr):
        print(name)


if __name__ == "__main__":
    main()
