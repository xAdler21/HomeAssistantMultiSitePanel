"""Diagnose: Hinweise für das Einrichtungs-Panel und der Download unter Geräte & Dienste."""

from __future__ import annotations

from typing import Any

from homeassistant.core import HomeAssistant

from .corecall import call
from .data import MultisiteConfigEntry, MultisiteData
from .energy import async_missing_statistics
from .plans import async_plan_issues
from .registry import registry_snapshot


def _prefixed(issues: list[dict[str, Any]], prefix: str) -> list[dict[str, Any]]:
    return [{**i, "path": f"{prefix}.{i['path']}" if i.get("path") else prefix} for i in issues]


async def async_diagnose(hass: HomeAssistant, data: MultisiteData) -> list[dict[str, Any]]:
    """Alle Hinweise (Plan 6.7) aus allen Bereichen, Pfade mit Bereichspräfix."""
    issues = _prefixed(call(data.core.sites_diagnose, data.sites, registry_snapshot(hass)), "sites")
    issues += _prefixed(call(data.core.energy_diagnose, data.energy), "energy")
    known = set(hass.states.async_entity_ids())
    for node in data.energy.get("nodes", []):
        for key, entity_id in (node.get("sensors") or {}).items():
            if isinstance(entity_id, str) and entity_id and entity_id not in known:
                issues.append(
                    {
                        "level": "warning",
                        "code": "unknown_entity",
                        "path": f"energy.nodes.{node['id']}.sensors.{key}",
                        "message": f"Entität {entity_id} gibt es nicht",
                        "node": node["id"],
                    }
                )
    issues += [
        {
            "level": "warning",
            "code": "no_statistics",
            "path": "energy",
            "message": f"{sid} hat keine Langzeitstatistik (state_class fehlt?), die Bilanz bleibt leer",
            "node": None,
        }
        for sid in await async_missing_statistics(hass, data)
    ]
    plans = call(data.core.plans_diagnose, {"plans": data.plans}, data.sites)
    issues += _prefixed(plans + await async_plan_issues(hass, data), "plans")
    for circuit_id, circuit in data.automaton.circuits.items():
        issues += _prefixed(call(data.core.automaton_validate, circuit), f"automaton.{circuit_id}")
    return issues


async def async_get_config_entry_diagnostics(
    hass: HomeAssistant, entry: MultisiteConfigEntry
) -> dict[str, Any]:
    """Konfiguration (enthält keine Geheimnisse) und alle Hinweise."""
    data = entry.runtime_data
    return {
        "core_version": data.core.__version__,
        "sites": data.sites,
        "energy": data.energy,
        "plans": len(data.plans),
        "automaton": list(data.automaton.circuits.values()),
        "issues": await async_diagnose(hass, data),
    }
