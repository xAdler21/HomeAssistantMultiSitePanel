"""Automaton-Laufzeit: verbindet die Rust-Engine mit Home Assistant (Plan 8.4, docs/architektur.md 2.3).

Die Engine rechnet; hier werden nur Zustandswechsel und Zeitpunkte hineingegeben und die Aktionen
ausgeführt. Ein Rückruf ist immer nur für den nächsten Weckzeitpunkt geplant (keine Ticks).
"""

from __future__ import annotations

from collections import deque
from collections.abc import Callable
from datetime import datetime
import json
import logging
import re
from typing import Any

from homeassistant.core import (
    CALLBACK_TYPE,
    Context,
    Event,
    EventStateChangedData,
    HomeAssistant,
    State,
    callback,
)
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import issue_registry as ir
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.event import async_track_point_in_utc_time, async_track_state_change_event
from homeassistant.helpers.json import json_dumps
from homeassistant.helpers.start import async_at_started
from homeassistant.util import dt as dt_util
from homeassistant.util.hass_dict import HassKey

from .const import DOMAIN
from .corecall import CoreError, call
from .store import Stores

_LOGGER = logging.getLogger(__name__)

EVENT_AUTOMATON = f"{DOMAIN}_automaton"
SIGNAL_OUTPUT = f"{DOMAIN}_automaton_output"  # (circuit_id, node_id, value)
SIGNAL_CIRCUITS = f"{DOMAIN}_automaton_circuits"  # Schaltpläne hinzugefügt/entfernt/geändert
LOG_SIZE = 500
LOG_PERSIST = 50
OUTPUT_TYPES = frozenset({"switch_out", "scene_out", "notify_out", "climate_out"})
ENTITY_ID = re.compile(r"^[a-z0-9_]+\.[a-z0-9_]+$")


def now_ms() -> int:
    return int(dt_util.utcnow().timestamp() * 1000)


def _state_json(state: State | None) -> dict[str, Any] | None:
    if state is None:
        return None
    return {"state": state.state, "attributes": dict(state.attributes)}


def _referenced_entities(value: Any) -> set[str]:
    """Alle Strings in der Konfiguration, die wie Entitäts-IDs aussehen (für die Startzustände)."""
    if isinstance(value, str):
        return {value} if ENTITY_ID.match(value) else set()
    if isinstance(value, dict):
        return set().union(*(_referenced_entities(v) for v in value.values())) if value else set()
    if isinstance(value, list):
        return set().union(*(_referenced_entities(v) for v in value)) if value else set()
    return set()


LISTENERS: HassKey[dict[str, set[Callable[[dict[str, Any]], None]]]] = HassKey(f"{DOMAIN}_listeners")


class AutomatonRuntime:
    """Eine Engine für alle Schaltpläne."""

    def __init__(self, hass: HomeAssistant, core: Any, stores: Stores) -> None:
        self.hass = hass
        self.core = core
        self.stores = stores
        self.engine: Any = None
        self.circuits: dict[str, dict[str, Any]] = {}
        self.logs: dict[str, deque[dict[str, Any]]] = {}
        self.outputs: dict[str, dict[str, bool]] = {}
        # Überlebt „Neu laden“ der Integration, damit offene Seiten weiter Live-Werte bekommen
        self.listeners = hass.data.setdefault(LISTENERS, {})
        self._save_pending = False
        self._unsub_states: CALLBACK_TYPE | None = None
        self._unsub_timer: CALLBACK_TYPE | None = None
        self._watched: list[str] = []

    # --- Start/Stopp -------------------------------------------------------------------------

    async def async_setup(self) -> Callable[[], None]:
        """Lädt die Schaltpläne; die Engine startet, sobald HA läuft (Zustände sind dann da)."""
        stored = await self.stores.automaton.async_load() or {}
        self.circuits = {c["id"]: c for c in stored.get("circuits", []) if isinstance(c, dict) and "id" in c}
        state = await self.stores.automaton_state.async_load() or {}
        for circuit_id, entries in (state.get("logs") or {}).items():
            self.logs[circuit_id] = deque(entries, maxlen=LOG_SIZE)
        snapshot = state.get("snapshot")

        @callback
        def started(_hass: HomeAssistant) -> None:
            self._start(snapshot)

        # Erst wenn HA läuft: dann sind die Zustände aller Entitäten da
        cancel = async_at_started(self.hass, started)

        def stop() -> None:
            cancel()
            self.async_stop()

        return stop

    @callback
    def _start(self, snapshot: dict[str, Any] | None) -> None:
        env = {
            "time_zone": self.hass.config.time_zone,
            "latitude": self.hass.config.latitude,
            "longitude": self.hass.config.longitude,
            "elevation": self.hass.config.elevation,
        }
        self.engine = self.core.Engine(json_dumps(env))
        circuits = list(self.circuits.values())
        self._run(
            "load",
            json_dumps(circuits),
            json_dumps(snapshot) if snapshot else None,
            json_dumps(self._states(circuits)),
            now_ms(),
        )

    @callback
    def async_stop(self) -> None:
        for unsub in (self._unsub_states, self._unsub_timer):
            if unsub:
                unsub()
        self._unsub_states = self._unsub_timer = None
        self._watched = []  # nach einem Neustart der Engine neu abonnieren

    # --- Änderungen an Schaltplänen -----------------------------------------------------------

    async def async_save_circuit(self, circuit: dict[str, Any]) -> dict[str, Any]:
        """Prüft (Rust), speichert und lädt den Schaltplan in die laufende Engine. CoreError bei Fehlern."""
        normalized: dict[str, Any] = call(self.core.automaton_normalize, circuit)
        issues = call(self.core.automaton_validate, normalized)
        if any(i["level"] == "error" for i in issues):
            raise CoreError("invalid", f"{len(issues)} Hinweise im Schaltplan", issues)
        self.circuits[normalized["id"]] = normalized
        await self._persist_circuits()
        ir.async_delete_issue(self.hass, DOMAIN, f"automaton_{normalized['id']}")
        if self.engine is not None:
            self._run("upsert", json_dumps(normalized), json_dumps(self._states([normalized])), now_ms())
        async_dispatcher_send(self.hass, SIGNAL_CIRCUITS)
        return normalized

    async def async_delete_circuit(self, circuit_id: str) -> None:
        if self.circuits.pop(circuit_id, None) is None:
            return
        await self._persist_circuits()
        if self.engine is not None:
            self._run("remove", circuit_id, now_ms())
        self.logs.pop(circuit_id, None)
        self.outputs.pop(circuit_id, None)
        ir.async_delete_issue(self.hass, DOMAIN, f"automaton_{circuit_id}")
        async_dispatcher_send(self.hass, SIGNAL_CIRCUITS)

    async def async_set_enabled(self, circuit_id: str, enabled: bool) -> None:
        circuit = self.circuits[circuit_id]
        circuit["enabled"] = enabled
        await self._persist_circuits()
        if self.engine is not None:
            self._run("set_enabled", circuit_id, enabled, now_ms())
        self._log(circuit_id, {"kind": "enabled", "value": enabled})
        async_dispatcher_send(self.hass, SIGNAL_CIRCUITS)

    async def async_reload(self) -> None:
        """Dienst automaton_reload: Schaltpläne neu aus dem Store laden (Zustand bleibt erhalten)."""
        snapshot = json.loads(self.engine.snapshot()) if self.engine is not None else None
        self.async_stop()
        stored = await self.stores.automaton.async_load() or {}
        self.circuits = {c["id"]: c for c in stored.get("circuits", []) if isinstance(c, dict) and "id" in c}
        self._start(snapshot)
        async_dispatcher_send(self.hass, SIGNAL_CIRCUITS)

    @callback
    def press(self, circuit_id: str, node_id: str) -> None:
        """Dienst automaton_trigger_button: virtueller Tastendruck."""
        if self.engine is None:
            raise HomeAssistantError("Automaton läuft noch nicht")
        self._run("press", circuit_id, node_id, now_ms())

    def values(self, circuit_id: str) -> dict[str, Any]:
        if self.engine is None or circuit_id not in self.circuits:
            return {
                "enabled": self.circuits.get(circuit_id, {}).get("enabled", False),
                "nodes": {},
                "edges": {},
            }
        return call(self.engine.values, circuit_id)

    def output(self, circuit_id: str, node_id: str) -> bool | None:
        """Signal am Ausgang (zuletzt gemeldeter Wechsel, sonst der aktuelle Wert der Engine)."""
        if (value := self.outputs.get(circuit_id, {}).get(node_id)) is not None:
            return value
        if self.engine is None or circuit_id not in self.circuits:
            return None
        node_value = self.values(circuit_id).get("nodes", {}).get(node_id)
        return None if node_value is None else bool(node_value)

    def log(self, circuit_id: str) -> list[dict[str, Any]]:
        return list(self.logs.get(circuit_id, ()))

    async def _persist_circuits(self) -> None:
        await self.stores.automaton.async_save({"circuits": list(self.circuits.values())})

    # --- Engine aufrufen und Ergebnis umsetzen ---------------------------------------------

    def _states(self, circuits: list[dict[str, Any]]) -> dict[str, Any]:
        ids = (
            set().union(*(_referenced_entities(c.get("nodes", [])) for c in circuits)) if circuits else set()
        )
        return {entity_id: _state_json(self.hass.states.get(entity_id)) for entity_id in sorted(ids)}

    @callback
    def _run(self, method: str, *args: Any) -> None:
        try:
            output = json.loads(getattr(self.engine, method)(*args))
        except ValueError as err:
            _LOGGER.error("Automaton %s fehlgeschlagen: %s", method, err)
            return
        self._apply(output)

    @callback
    def _apply(self, output: dict[str, Any]) -> None:
        for change in output.get("changes", []):
            circuit_id, node_id, value = change["circuit"], change["node"], change["value"]
            self.outputs.setdefault(circuit_id, {})[node_id] = value
            self._log(circuit_id, {"kind": "change", "node": node_id, "value": value})
            async_dispatcher_send(self.hass, SIGNAL_OUTPUT, circuit_id, node_id, value)
        for action in output.get("actions", []):
            self.hass.async_create_task(self._async_execute(action), eager_start=True)
        errors: dict[str, list[dict[str, Any]]] = {}
        for error in output.get("errors", []):
            errors.setdefault(error.get("circuit", ""), []).append(error)
            self._log(error.get("circuit", ""), {"kind": "error", **error})
        for circuit_id, circuit_errors in errors.items():
            self._report(circuit_id, circuit_errors)
        for circuit_id in output.get("dirty", []):
            self._notify(circuit_id)
        self._watch()
        self._schedule(output.get("next_wakeup"))
        self._save_state()

    async def _async_execute(self, action: dict[str, Any]) -> None:
        circuit_id = action["circuit"]
        name = self.circuits.get(circuit_id, {}).get("name", circuit_id)
        context = Context()
        # Das Ereignis im selben Kontext lässt das Logbuch „ausgelöst durch Automaton: <Name>“ zeigen
        self.hass.bus.async_fire(
            EVENT_AUTOMATON, {"circuit": circuit_id, "name": name, "node": action["node"]}, context=context
        )
        domain, service = action["service"].split(".", 1)
        target = {k: v for k, v in (action.get("target") or {}).items() if v}
        if action.get("exclude"):
            target["exclude"] = {"entity_id": action["exclude"]}
        try:
            await self.hass.services.async_call(
                domain,
                service,
                action.get("data") or {},
                blocking=True,
                context=context,
                target=target or None,
            )
        except (HomeAssistantError, ValueError) as err:
            _LOGGER.warning("Automaton %s: %s fehlgeschlagen: %s", name, action["service"], err)
            self._log(
                circuit_id,
                {"kind": "error", "node": action["node"], "code": "action_failed", "message": str(err)},
            )
            self._report(circuit_id, [{"code": "action_failed", "message": f"{action['service']}: {err}"}])
            return
        self._log(
            circuit_id,
            {
                "kind": "action",
                "node": action["node"],
                "service": action["service"],
                "value": action["value"],
            },
        )

    @callback
    def _report(self, circuit_id: str, errors: list[dict[str, Any]]) -> None:
        name = self.circuits.get(circuit_id, {}).get("name", circuit_id)
        ir.async_create_issue(
            self.hass,
            DOMAIN,
            f"automaton_{circuit_id}",
            is_fixable=False,
            severity=ir.IssueSeverity.WARNING,
            translation_key="automaton_error",
            translation_placeholders={
                "name": name,
                "errors": "\n".join(f"- {e.get('message', '')}" for e in errors),
            },
        )

    @callback
    def _log(self, circuit_id: str, entry: dict[str, Any]) -> None:
        entry = {"t": now_ms(), **entry}
        self.logs.setdefault(circuit_id, deque(maxlen=LOG_SIZE)).append(entry)
        for listener in list(self.listeners.get(circuit_id, ())):
            listener({"log": [entry]})

    @callback
    def _notify(self, circuit_id: str) -> None:
        if self.listeners.get(circuit_id):
            values = self.values(circuit_id)
            for listener in list(self.listeners[circuit_id]):
                listener({"values": values})

    @callback
    def _watch(self) -> None:
        """Beobachtet genau die Entitäten, die die Engine braucht (neu abonnieren, wenn sich das ändert)."""
        watched = json.loads(self.engine.entities())
        if watched == self._watched:
            return
        self._watched = watched
        if self._unsub_states:
            self._unsub_states()
            self._unsub_states = None
        if watched:
            self._unsub_states = async_track_state_change_event(self.hass, watched, self._state_changed)

    @callback
    def _state_changed(self, event: Event[EventStateChangedData]) -> None:
        state = _state_json(event.data["new_state"])
        self._run("state_changed", event.data["entity_id"], json_dumps(state) if state else None, now_ms())

    @callback
    def _schedule(self, wakeup: int | None) -> None:
        if self._unsub_timer:
            self._unsub_timer()
            self._unsub_timer = None
        if wakeup is None:
            return

        @callback
        def fire(now: datetime) -> None:
            self._unsub_timer = None
            # Nie vor dem geplanten Zeitpunkt rechnen, auch wenn der Rückruf minimal früher kommt
            self._run("advance", max(int(now.timestamp() * 1000), wakeup))

        self._unsub_timer = async_track_point_in_utc_time(
            self.hass, fire, dt_util.utc_from_timestamp(wakeup / 1000)
        )

    @callback
    def _save_state(self) -> None:
        # Ein geplantes Schreiben nicht weiter hinausschieben, sonst veraltet die Datei bei vielen Änderungen
        if self.engine is None or self._save_pending:
            return
        self._save_pending = True
        self.stores.automaton_state.async_delay_save(self._state_data, 10)

    async def async_persist_state(self) -> None:
        if self.engine is not None:
            await self.stores.automaton_state.async_save(self._state_data())

    def _state_data(self) -> dict[str, Any]:
        self._save_pending = False
        return {
            "snapshot": json.loads(self.engine.snapshot()),
            "logs": {cid: list(entries)[-LOG_PERSIST:] for cid, entries in self.logs.items()},
        }
