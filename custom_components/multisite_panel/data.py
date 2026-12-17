"""Laufzeitdaten der Integration (entry.runtime_data)."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from types import ModuleType
from typing import TYPE_CHECKING, Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant

from .const import DOMAIN
from .store import Stores

if TYPE_CHECKING:
    from .automaton import AutomatonRuntime


@dataclass
class MultisiteData:
    core: ModuleType
    stores: Stores
    sites: dict[str, Any]
    energy: dict[str, Any]
    plans: list[Any]
    automaton: AutomatonRuntime = field(init=False)
    unload: list[Callable[[], None]] = field(default_factory=list)


type MultisiteConfigEntry = ConfigEntry[MultisiteData]


def loaded_data(hass: HomeAssistant) -> MultisiteData | None:
    """Daten des (einzigen) geladenen Eintrags oder None."""
    entries = hass.config_entries.async_loaded_entries(DOMAIN)
    return entries[0].runtime_data if entries else None
