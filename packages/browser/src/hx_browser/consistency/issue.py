"""Issue and Rule shapes shared by the rule modules.

Agent Note: .agents/notes/implemented/feature/2026-12-30-fingerprint-consistency-engine.md
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Callable

ERROR, WARN, INFO = "error", "warn", "info"


@dataclass
class Issue:
    rule: str
    severity: str
    field: str
    actual: object
    suggest: object = None
    patch: dict = field(default_factory=dict)
    message: str = ""

    def public(self) -> dict:
        return asdict(self)


@dataclass(frozen=True)
class Rule:
    id: str
    group: str
    severity: str
    fields: tuple[str, ...]
    title: str
    fn: Callable

    def public(self) -> dict:
        return {
            "id": self.id,
            "group": self.group,
            "severity": self.severity,
            "fields": list(self.fields),
            "title": self.title,
        }


def _issue(rule: Rule, field_: str, actual, suggest=None, message: str = "", severity: str = "", patch=None) -> Issue:
    p = patch if patch is not None else ({field_: suggest} if suggest is not None else {})
    return Issue(rule.id, severity or rule.severity, field_, actual, suggest, p, message or rule.title)
