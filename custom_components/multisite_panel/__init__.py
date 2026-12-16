"""Multi-Site Panel: Home Assistant für mehrere Standorte mit vielen Gebäuden.

Die Logik (Automaton, Energie, Standorte) steckt im Rust-Kern `multisite_core`, diese
Integration verbindet ihn mit Home Assistant.
"""

from __future__ import annotations

import logging

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryNotReady
from homeassistant.helpers import config_validation as cv

from .const import DOMAIN
from .core import load_core

_LOGGER = logging.getLogger(__name__)

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    try:
        core = await hass.async_add_import_executor_job(load_core)
    except ImportError as err:
        raise ConfigEntryNotReady(f"Rust-Kern fehlt: {err}") from err
    _LOGGER.debug("Rust-Kern %s geladen", core.__version__)
    entry.runtime_data = core
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    return True
