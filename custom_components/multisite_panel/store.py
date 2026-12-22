"""Stores in .storage und Übernahme der Konfiguration aus Version 0.4."""

from __future__ import annotations

import logging
from types import ModuleType
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers import issue_registry as ir
from homeassistant.helpers.storage import Store

from .const import (
    DOMAIN,
    STORE_AUTOMATON,
    STORE_AUTOMATON_STATE,
    STORE_ENERGY,
    STORE_PLANS,
    STORE_SITES,
    STORE_V04,
    STORE_VERSION,
)
from .corecall import CoreError, call
from .registry import async_registry_with_users

_LOGGER = logging.getLogger(__name__)


class Stores:
    """Alle Stores, je mit Schema-Version (Migrationen kommen hier hinzu, sobald es Version 2 gibt)."""

    def __init__(self, hass: HomeAssistant) -> None:
        self.sites: Store[dict[str, Any]] = Store(hass, STORE_VERSION, STORE_SITES)
        self.energy: Store[dict[str, Any]] = Store(hass, STORE_VERSION, STORE_ENERGY)
        self.plans: Store[dict[str, Any]] = Store(hass, STORE_VERSION, STORE_PLANS)
        self.automaton: Store[dict[str, Any]] = Store(hass, STORE_VERSION, STORE_AUTOMATON)
        self.automaton_state: Store[dict[str, Any]] = Store(hass, STORE_VERSION, STORE_AUTOMATON_STATE)


async def async_load_config(
    hass: HomeAssistant, core: ModuleType, stores: Stores
) -> tuple[dict[str, Any], dict[str, Any], list[Any]]:
    """Lädt Standorte, Energie und Lagepläne; beim allerersten Start Übernahme aus 0.4."""
    sites = await stores.sites.async_load()
    if sites is None:
        imported = await _async_import_v04(hass, core)
        if imported is not None:
            await stores.sites.async_save(imported["sites"])
            await stores.energy.async_save(imported["energy"])
            await stores.plans.async_save({"plans": imported["plans"]})
            sites = imported["sites"]
    energy = await stores.energy.async_load()
    plans = await stores.plans.async_load()
    normalized: dict[str, Any] = call(core.sites_normalize, sites or {})
    return (
        normalized,
        call(core.energy_normalize, energy or {}),
        normalize_plans(core, (plans or {}).get("plans", []), normalized),
    )


# Schlüssel der Lagepläne aus 0.4 (frühere 1.0-Stände übernahmen `plaene` unverändert)
_V04_PLAN_KEYS = {"bild", "punkte", "standort", "breite", "hoehe"}


def normalize_plans(core: ModuleType, plans: Any, sites: Any) -> list[Any]:
    """Lagepläne prüfen (Rust); Einträge im 0.4-Format vorher übersetzen. CoreError bei Fehlern."""
    if isinstance(plans, list) and any(isinstance(p, dict) and _V04_PLAN_KEYS & p.keys() for p in plans):
        # Die heutigen Standorte als 0.4-Standorte: `standort` behält damit seine ID
        standorte = sites.get("sites") if isinstance(sites, dict) else None
        result = call(core.migrate_v04, {"plaene": plans, "standorte": standorte}, {})
        _LOGGER.info(
            "Lagepläne aus dem Format von 0.4 übersetzt: %s", [i["message"] for i in result["issues"]]
        )
        plans = result["plans"]
    normalized: list[Any] = call(core.plans_normalize, {"plans": plans})["plans"]
    return normalized


async def _async_import_v04(hass: HomeAssistant, core: ModuleType) -> dict[str, Any] | None:
    """Übersetzt .storage/multisite_panel.config (0.4); die alte Datei bleibt als Sicherung liegen."""
    old = await Store[dict[str, Any]](hass, 1, STORE_V04).async_load()
    if not old or not isinstance(old.get("config"), dict):
        return None
    try:
        result: dict[str, Any] = call(core.migrate_v04, old["config"], await async_registry_with_users(hass))
    except CoreError as err:
        _LOGGER.error("Konfiguration aus 0.4 nicht übernommen: %s", err.message)
        return None
    review = sum(1 for node in result["energy"].get("nodes", []) if node.get("review"))
    ir.async_create_issue(
        hass,
        DOMAIN,
        "import_v04",
        is_fixable=False,
        severity=ir.IssueSeverity.WARNING,
        translation_key="import_v04",
        translation_placeholders={
            "sites": str(len(result["sites"].get("sites", []))),
            "review": str(review),
            "issues": "\n".join(f"- {i['message']}" for i in result.get("issues", [])) or "-",
        },
    )
    _LOGGER.info("Konfiguration aus 0.4 übernommen")
    return result
