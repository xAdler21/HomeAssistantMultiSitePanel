"""Frontend anmelden: gebaute Dateien ausliefern, Karten/Strategie auf jeder Seite, zwei Admin-Panels."""

from __future__ import annotations

from collections.abc import Callable
import hashlib
import logging
from pathlib import Path

from homeassistant.components import frontend, panel_custom
from homeassistant.components.http import StaticPathConfig
from homeassistant.core import HomeAssistant

from .const import (
    AUTOMATON_PANEL_ELEMENT,
    AUTOMATON_PANEL_ICON,
    AUTOMATON_PANEL_TITLE,
    AUTOMATON_PANEL_URL,
    SETUP_PANEL_ELEMENT,
    SETUP_PANEL_ICON,
    SETUP_PANEL_TITLE,
    SETUP_PANEL_URL,
    STATIC_URL,
)

_LOGGER = logging.getLogger(__name__)

DIST = Path(__file__).parent / "frontend" / "dist"
ENTRIES = ("multisite.js", "setup.js", "automaton.js")


async def async_register_static(hass: HomeAssistant) -> None:
    """Einmal pro HA-Start (Routen lassen sich nicht doppelt anmelden)."""
    # Einstiegsdateien kommen immer mit ?v=<hash>, alles andere hat den Hash im Namen
    await hass.http.async_register_static_paths([StaticPathConfig(STATIC_URL, str(DIST), cache_headers=True)])


def _hashes() -> dict[str, str]:
    result = {}
    for name in ENTRIES:
        path = DIST / name
        result[name] = hashlib.sha256(path.read_bytes()).hexdigest()[:12] if path.is_file() else "0"
    return result


async def async_register_frontend(hass: HomeAssistant) -> Callable[[], None]:
    """Meldet Karten-Bundle und Panels an; gibt eine Funktion zum Abmelden zurück."""
    hashes = await hass.async_add_executor_job(_hashes)
    if "0" in hashes.values():
        _LOGGER.error("Frontend-Dateien fehlen in %s (Paket unvollständig?)", DIST)

    def url(name: str) -> str:
        return f"{STATIC_URL}/{name}?v={hashes[name]}"

    cards = url("multisite.js")
    frontend.add_extra_js_url(hass, cards)
    for url_path, element, title, icon, module in (
        (SETUP_PANEL_URL, SETUP_PANEL_ELEMENT, SETUP_PANEL_TITLE, SETUP_PANEL_ICON, "setup.js"),
        (
            AUTOMATON_PANEL_URL,
            AUTOMATON_PANEL_ELEMENT,
            AUTOMATON_PANEL_TITLE,
            AUTOMATON_PANEL_ICON,
            "automaton.js",
        ),
    ):
        await panel_custom.async_register_panel(
            hass,
            frontend_url_path=url_path,
            webcomponent_name=element,
            sidebar_title=title,
            sidebar_icon=icon,
            module_url=url(module),
            require_admin=True,
        )

    def unregister() -> None:
        frontend.remove_extra_js_url(hass, cards)
        frontend.async_remove_panel(hass, SETUP_PANEL_URL)
        frontend.async_remove_panel(hass, AUTOMATON_PANEL_URL)

    return unregister
