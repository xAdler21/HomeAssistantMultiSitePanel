"""Multi-Site Panel: Home Assistant für mehrere Standorte mit vielen Gebäuden.

Die Logik (Automaton, Energie, Standorte) steckt im Rust-Kern `multisite_core`, diese
Integration verbindet ihn mit Home Assistant (docs/architektur.md).
"""

from __future__ import annotations

import logging
from typing import Any

from homeassistant.const import Platform
from homeassistant.core import Event, HomeAssistant, callback
from homeassistant.exceptions import ConfigEntryError
from homeassistant.helpers import area_registry as ar
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.start import async_at_started
from homeassistant.helpers.typing import ConfigType

from .automaton import AutomatonRuntime
from .const import DOMAIN, SIGNAL_CONFIG_UPDATED
from .core import load_core
from .data import MultisiteConfigEntry, MultisiteData
from .frontend import async_register_frontend, async_register_static
from .plans import async_register_image_views
from .services import async_register_services
from .sites import async_sync_site_labels
from .store import Stores, async_load_config
from .websocket import async_register_websocket

_LOGGER = logging.getLogger(__name__)

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)
PLATFORMS = [Platform.BINARY_SENSOR, Platform.SWITCH]


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Einmal pro Start: Dateien ausliefern, Bild-Schnittstelle und Websocket-Befehle anmelden."""
    await async_register_static(hass)
    async_register_image_views(hass)
    async_register_websocket(hass)
    async_register_services(hass)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: MultisiteConfigEntry) -> bool:
    try:
        core = await hass.async_add_import_executor_job(load_core)
    except ImportError as err:
        raise ConfigEntryError(f"Rust-Kern fehlt: {err}") from err
    _LOGGER.debug("Rust-Kern %s geladen", core.__version__)

    stores = Stores(hass)
    sites, energy, plans = await async_load_config(hass, core, stores)
    data = MultisiteData(core=core, stores=stores, sites=sites, energy=energy, plans=plans)
    entry.runtime_data = data
    data.unload.append(await async_register_frontend(hass))

    @callback
    def sync_labels(_event: Event[Any] | HomeAssistant | None = None) -> None:
        async_sync_site_labels(hass, data)

    data.unload.append(hass.bus.async_listen(ar.EVENT_AREA_REGISTRY_UPDATED, sync_labels))
    # Sofort, wenn HA schon läuft, sonst nach dem Start (Bereiche anderer Integrationen kommen später)
    data.unload.append(async_at_started(hass, sync_labels))

    data.automaton = AutomatonRuntime(hass, core, stores)
    data.unload.append(await data.automaton.async_setup())
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    # Nach „Neu laden“: noch offene Seiten bekommen den neuen Stand
    async_dispatcher_send(hass, SIGNAL_CONFIG_UPDATED, data)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: MultisiteConfigEntry) -> bool:
    if not await hass.config_entries.async_unload_platforms(entry, PLATFORMS):
        return False
    for undo in reversed(entry.runtime_data.unload):
        undo()
    # Sofort schreiben: nach „Neu laden“ liest das neue Setup den Zustand gleich wieder ein
    await entry.runtime_data.automaton.async_persist_state()
    return True
