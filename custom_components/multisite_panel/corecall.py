"""Aufrufe in den Rust-Kern: JSON hin, JSON zurück, Fehler als CoreError."""

from __future__ import annotations

from collections.abc import Callable
import json
from typing import Any

from homeassistant.helpers.json import json_dumps


class CoreError(Exception):
    """Fehler aus dem Rust-Kern: code (englisch), message (deutsch), issues (Hinweise)."""

    def __init__(self, code: str, message: str, issues: list[dict[str, Any]] | None = None) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.issues = issues or []

    def as_json(self) -> str:
        return json_dumps({"code": self.code, "message": self.message, "issues": self.issues})


def call(func: Callable[..., str], *args: Any) -> Any:
    """Ruft eine Kernfunktion auf. dict/list werden als JSON übergeben, das Ergebnis wird gelesen."""
    raw = [json_dumps(a) if isinstance(a, (dict, list)) else a for a in args]
    try:
        return json.loads(func(*raw))
    except ValueError as err:
        try:
            data = json.loads(str(err))
        except ValueError:
            raise CoreError("core_error", str(err)) from err
        raise CoreError(data.get("code", "core_error"), data.get("message", ""), data.get("issues")) from err
