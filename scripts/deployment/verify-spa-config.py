#!/usr/bin/env python3
"""Confirm an exported static site has the SPA rewrite Vercel needs."""

import json
import sys

REQUIRED_SOURCE = "/:path*"
REQUIRED_DESTINATION = "/index.html"


def rewrite_present(config):
    rewrites = config.get("rewrites")
    if not isinstance(rewrites, list):
        return False
    return any(
        isinstance(item, dict)
        and item.get("source") == REQUIRED_SOURCE
        and item.get("destination") == REQUIRED_DESTINATION
        for item in rewrites
    )


def main():
    if len(sys.argv) != 2:
        print("Usage: verify-spa-config.py vercel.json", file=sys.stderr)
        return 2
    path = sys.argv[1]
    try:
        with open(path, encoding="utf-8") as handle:
            config = json.load(handle)
    except FileNotFoundError:
        print(f"Error: {path} does not exist.", file=sys.stderr)
        return 1
    except json.JSONDecodeError as error:
        print(f"Error: {path} is not valid JSON ({error}).", file=sys.stderr)
        return 1
    if not isinstance(config, dict):
        print(f"Error: {path} must be a JSON object.", file=sys.stderr)
        return 1
    if not rewrite_present(config):
        print(
            "Error: The export is missing the /:path* rewrite. "
            "Direct /create and /join links 404 without it.",
            file=sys.stderr,
        )
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
