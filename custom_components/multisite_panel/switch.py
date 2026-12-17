"""Automaton: ein Schalter pro Schaltplan (aktiv/inaktiv), Plan 8.5."""

from __future__ import annotations

from typing import Any

from homeassistant.components.switch import SwitchEntity
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.util import slugify

from .automaton import SIGNAL_CIRCUITS, AutomatonRuntime
from .const import DOMAIN
from .data import MultisiteConfigEntry


async def async_setup_entry(
    hass: HomeAssistant, entry: MultisiteConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    runtime = entry.runtime_data.automaton
    known: set[str] = set()

    @callback
    def sync() -> None:
        current = set(runtime.circuits)
        async_add_entities(CircuitSwitch(runtime, cid) for cid in sorted(current - known))
        registry = er.async_get(hass)
        for cid in known - current:
            if entity_id := registry.async_get_entity_id("switch", DOMAIN, f"automaton_{cid}"):
                registry.async_remove(entity_id)
        known.clear()
        known.update(current)

    sync()
    entry.async_on_unload(async_dispatcher_connect(hass, SIGNAL_CIRCUITS, sync))


class CircuitSwitch(SwitchEntity):
    _attr_should_poll = False
    _attr_icon = "mdi:gate-and"

    def __init__(self, runtime: AutomatonRuntime, circuit_id: str) -> None:
        self._runtime = runtime
        self._circuit_id = circuit_id
        self._attr_unique_id = f"automaton_{circuit_id}"
        self.entity_id = f"switch.automaton_{slugify(circuit_id)}"

    @property
    def available(self) -> bool:
        return self._circuit_id in self._runtime.circuits

    @property
    def name(self) -> str:
        return str(self._runtime.circuits.get(self._circuit_id, {}).get("name") or self._circuit_id)

    @property
    def is_on(self) -> bool:
        return bool(self._runtime.circuits.get(self._circuit_id, {}).get("enabled", True))

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(async_dispatcher_connect(self.hass, SIGNAL_CIRCUITS, self.async_write_ha_state))

    async def async_turn_on(self, **kwargs: Any) -> None:
        await self._runtime.async_set_enabled(self._circuit_id, True)
        self.async_write_ha_state()

    async def async_turn_off(self, **kwargs: Any) -> None:
        await self._runtime.async_set_enabled(self._circuit_id, False)
        self.async_write_ha_state()
