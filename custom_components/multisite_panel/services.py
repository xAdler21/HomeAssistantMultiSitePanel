"""Dienste multisite_panel.automaton_reload und multisite_panel.automaton_trigger_button (Plan 8.5)."""

from __future__ import annotations

from homeassistant.core import HomeAssistant, ServiceCall, callback
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import config_validation as cv
import probatio

from .automaton import AutomatonRuntime
from .const import DOMAIN
from .data import loaded_data


def _runtime(hass: HomeAssistant) -> AutomatonRuntime:
    data = loaded_data(hass)
    if data is None:
        raise ServiceValidationError(translation_domain=DOMAIN, translation_key="not_loaded")
    return data.automaton


@callback
def async_register_services(hass: HomeAssistant) -> None:
    async def reload(call: ServiceCall) -> None:
        await _runtime(call.hass).async_reload()

    async def trigger_button(call: ServiceCall) -> None:
        runtime = _runtime(call.hass)
        circuit, node = call.data["circuit"], call.data["node"]
        nodes = runtime.circuits.get(circuit, {}).get("nodes", [])
        if not any(n.get("id") == node and n.get("type") == "button" for n in nodes):
            raise ServiceValidationError(
                translation_domain=DOMAIN,
                translation_key="unknown_button",
                translation_placeholders={"circuit": circuit, "node": node},
            )
        runtime.press(circuit, node)

    hass.services.async_register(DOMAIN, "automaton_reload", reload)
    hass.services.async_register(
        DOMAIN,
        "automaton_trigger_button",
        trigger_button,
        schema=probatio.Schema(
            {probatio.Required("circuit"): cv.string, probatio.Required("node"): cv.string}
        ),
    )
