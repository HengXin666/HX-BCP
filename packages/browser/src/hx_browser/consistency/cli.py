"""hxb consistency, JSON in and out, exit code 0 clean, 1 warn only, 2 error.

Agent Note: .agents/notes/implemented/feature/2026-12-30-fingerprint-consistency-engine.md
"""

from __future__ import annotations

import argparse
import json
import sys

from . import engine

EXIT_CLEAN, EXIT_WARN, EXIT_ERROR, EXIT_USAGE = 0, 1, 2, 3


def add_parser(sub) -> None:
    p = sub.add_parser("consistency", help="fingerprint consistency check, fix and generate")
    act = p.add_subparsers(dest="action", required=True)
    act.add_parser("rules")
    d = act.add_parser("devices")
    d.add_argument("--os", default="")
    d.add_argument("--family", default="")
    for name in ("check", "fix"):
        c = act.add_parser(name)
        c.add_argument("-f", "--file", default="-", help="profile or {profile, context} JSON, - for stdin")
        _context_args(c)
    g = act.add_parser("generate")
    g.add_argument("--os", default="")
    g.add_argument("--family", default="")
    g.add_argument("--kernel", default="")
    g.add_argument("--device", default="")
    g.add_argument("--country", default="")
    g.add_argument("--seed", type=int, default=None)
    _context_args(g)


def _context_args(p) -> None:
    p.add_argument("--egress-country", default="")
    p.add_argument("--egress-tz", default="")
    p.add_argument("--egress-ip", default="")
    p.add_argument("--kernel-family", default="")
    p.add_argument("--kernel-major", type=int, default=0)
    p.add_argument("--host-os", default="")


def _host(args) -> str:
    if args.host_os:
        return args.host_os
    from .context import host_os

    return host_os()


def _context(args, given: dict | None) -> dict:
    ctx = dict(given or {})
    if args.egress_country or args.egress_tz or args.egress_ip:
        ctx["egress"] = {"country": args.egress_country, "timezone": args.egress_tz, "ip": args.egress_ip}
    kernel = dict(ctx.get("kernel") or {})
    if args.kernel_family:
        kernel["family"] = args.kernel_family
    if args.kernel_major:
        kernel["major"] = args.kernel_major
    ctx["kernel"] = kernel
    ctx["host_os"] = ctx.get("host_os") or _host(args)
    return ctx


def _read(path: str) -> dict:
    text = sys.stdin.read() if path == "-" else open(path, encoding="utf-8").read()
    return json.loads(text or "{}")


def _exit_for(issues: list[dict]) -> int:
    sev = {i["severity"] for i in issues}
    return EXIT_ERROR if "error" in sev else EXIT_WARN if "warn" in sev else EXIT_CLEAN


def run(args) -> int:
    if args.action == "rules":
        out, code = engine.rules_table(), EXIT_CLEAN
    elif args.action == "devices":
        out, code = engine.devices_table(args.os, args.family), EXIT_CLEAN
    elif args.action == "generate":
        c = {
            "os": args.os,
            "family": args.family or args.kernel_family,
            "kernel": args.kernel,
            "device": args.device,
            "country": args.country,
            "seed": args.seed,
            "major": args.kernel_major,
            "host_os": _host(args),
        }
        eg = _context(args, None).get("egress")
        if eg:
            c["egress"] = eg
        try:
            out = engine.generate(c)
        except ValueError as e:
            print(json.dumps({"error": str(e)}, ensure_ascii=False))
            return EXIT_USAGE
        code = _exit_for(out["issues"])
    else:
        data = _read(args.file)
        profile = data["profile"] if "profile" in data else data
        ctx = _context(args, data.get("context"))
        out = engine.check(profile, ctx) if args.action == "check" else engine.fix(profile, ctx)
        code = _exit_for(out["issues"] if args.action == "check" else out["remaining"])
    print(json.dumps(out, ensure_ascii=False, indent=2))
    return code


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="hxb")
    add_parser(parser.add_subparsers(dest="cmd", required=True))
    return run(parser.parse_args(argv))
