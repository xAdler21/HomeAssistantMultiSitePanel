"""Automaton: ein Sensor pro Ausgang (Signal am Ausgang, auch für normale Automationen), Plan 8.5."""

from __future__ import annotations

from homeassistant.components.binary_sensor import BinarySensorEntity
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.util import slugify

from .automaton import OUTPUT_TYPES, SIGNAL_CIRCUITS, SIGNAL_OUTPUT, AutomatonRuntime
from .const import DOMAIN
from .data import MultisiteConfigEntry


def _outputs(runtime: AutomatonRuntime) -> set[tuple[str, str]]:
    return {
        (cid, node["id"])
        for cid, circuit in runtime.circuits.items()
        for node in circuit.get("nodes", [])
        if node.get("type") in OUTPUT_TYPES
    }


async def async_setup_entry(
    hass: HomeAssistant, entry: MultisiteConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    runtime = entry.runtime_data.automaton
    known: set[tuple[str, str]] = set()

    @callback
    def sync() -> None:
        current = _outputs(runtime)
        async_add_entities(OutputSensor(runtime, cid, nid) for cid, nid in sorted(current - known))
        registry = er.async_get(hass)
        for cid, nid in known - current:
            if entity_id := registry.async_get_entity_id("binary_sensor", DOMAIN, f"automaton_{cid}_{nid}"):
                registry.async_remove(entity_id)
        known.clear()
        known.update(current)

    sync()
    entry.async_on_unload(async_dispatcher_connect(hass, SIGNAL_CIRCUITS, sync))


class OutputSensor(BinarySensorEntity):
    _attr_should_poll = False
    _attr_icon = "mdi:export"

    def __init__(self, runtime: AutomatonRuntime, circuit_id: str, node_id: str) -> None:
        self._runtime = runtime
        self._circuit_id = circuit_id
        self._node_id = node_id
        self._attr_unique_id = f"automaton_{circuit_id}_{node_id}"
        self.entity_id = f"binary_sensor.automaton_{slugify(circuit_id)}_{slugify(node_id)}"

    def _node(self) -> dict[str, object]:
        circuit = self._runtime.circuits.get(self._circuit_id, {})
        return next((n for n in circuit.get("nodes", []) if n.get("id") == self._node_id), {})

    @property
    def available(self) -> bool:
        return bool(self._node()) and self._runtime.engine is not None

    @property
    def name(self) -> str:
        circuit = self._runtime.circuits.get(self._circuit_id, {})
        config = self._node().get("config")
        label = config.get("name") if isinstance(config, dict) else None
        return f"{circuit.get('name') or self._circuit_id} · {label or self._node_id}"

    @property
    def is_on(self) -> bool | None:
        return self._runtime.output(self._circuit_id, self._node_id)

    async def async_added_to_hass(self) -> None:
        @callback
        def changed(circuit_id: str, node_id: str, _value: bool) -> None:
            if (circuit_id, node_id) == (self._circuit_id, self._node_id):
                self.async_write_ha_state()

        self.async_on_remove(async_dispatcher_connect(self.hass, SIGNAL_OUTPUT, changed))
        self.async_on_remove(async_dispatcher_connect(self.hass, SIGNAL_CIRCUITS, self.async_write_ha_state))
