"""Fingerprint consistency engine, contract in docs/reference/consistency-api.md."""

from .engine import check, devices_table, fix, generate, rules_table

__all__ = ["check", "devices_table", "fix", "generate", "rules_table"]
