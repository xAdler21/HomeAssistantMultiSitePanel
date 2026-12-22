"""Automaton in Home Assistant: Schaltplan speichern, Entitäten, Aktionen, Dienste, Fehler (Plan 8.4/8.5)."""

from datetime import timedelta
from typing import Any

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
from homeassistant.helpers import issue_registry as ir
from pytest_homeassistant.common import (
    MockConfigEntry,
    async_capture_events,
    async_fire_time_changed,
    async_mock_service,
)
from pytest_homeassistant.typing import WebSocketGenerator

from custom_components.multisite_panel.automaton import EVENT_AUTOMATON
from custom_components.multisite_panel.const import DOMAIN


def _node(node_id: str, kind: str, config: dict[str, Any]) -> dict[str, Any]:
    return {"id": node_id, "type": kind, "position": [0, 0], "config": config}


def _wire(source: str, target: str) -> dict[str, Any]:
    return {
        "id": f"{source}-{target}",
        "source": source,
        "source_port": "out",
        "target": target,
        "target_port": "in",
    }


HOF: dict[str, Any] = {
    "id": "hof",
    "name": "Hoflicht",
    "category": "light",
    "nodes": [
        _node("tor", "entity", {"entity_id": "binary_sensor.tor", "mode": "on_like"}),
        _node("licht", "switch_out", {"target": {"entity_id": ["light.hof"]}}),
    ],
    "edges": [_wire("tor", "licht")],
}


async def _setup(hass: HomeAssistant) -> MockConfigEntry:
    entry = MockConfigEntry(domain=DOMAIN)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def _save(client: Any, circuit: dict[str, Any]) -> dict[str, Any]:
    await client.send_json_auto_id({"type": "multisite_panel/automaton/save", "circuit": circuit})
    result: dict[str, Any] = await client.receive_json()
    return result


async def test_circuit_switches_light(hass: HomeAssistant, hass_ws_client: WebSocketGenerator) -> None:
    hass.states.async_set("binary_sensor.tor", "off")
    turn_on = async_mock_service(hass, "homeassistant", "turn_on")
    turn_off = async_mock_service(hass, "homeassistant", "turn_off")
    events = async_capture_events(hass, EVENT_AUTOMATON)
    await _setup(hass)
    client = await hass_ws_client(hass)
    result = await _save(client, HOF)
    assert result["success"], result
    await hass.async_block_till_done()

    assert hass.states.get("switch.automaton_hof").state == "on"
    assert hass.states.get("switch.automaton_hof").name == "Hoflicht"
    assert hass.states.get("binary_sensor.automaton_hof_licht").state == "off"
    # on_start none: beim Laden keine Aktion
    assert not turn_on and not turn_off

    hass.states.async_set("binary_sensor.tor", "on")
    await hass.async_block_till_done()
    assert len(turn_on) == 1
    assert turn_on[0].data["entity_id"] == ["light.hof"]
    assert turn_on[0].context.id == events[0].context.id  # Logbuch: „ausgelöst durch Automaton“
    assert events[0].data == {"circuit": "hof", "name": "Hoflicht", "node": "licht"}
    assert hass.states.get("binary_sensor.automaton_hof_licht").state == "on"

    # Gleicher Zustand nochmal: kein Wechsel, keine Aktion
    hass.states.async_set("binary_sensor.tor", "on", {"neu": 1})
    await hass.async_block_till_done()
    assert len(turn_on) == 1

    # Deaktiviert: Werte laufen weiter, aber keine Aktionen
    await hass.services.async_call("switch", "turn_off", {"entity_id": "switch.automaton_hof"}, blocking=True)
    hass.states.async_set("binary_sensor.tor", "off")
    await hass.async_block_till_done()
    assert not turn_off
    assert hass.states.get("binary_sensor.automaton_hof_licht").state == "off"


async def test_subscribe_values_and_log(hass: HomeAssistant, hass_ws_client: WebSocketGenerator) -> None:
    hass.states.async_set("binary_sensor.tor", "off")
    async_mock_service(hass, "homeassistant", "turn_on")
    await _setup(hass)
    client = await hass_ws_client(hass)
    assert (await _save(client, HOF))["success"]

    await client.send_json_auto_id({"type": "multisite_panel/automaton/subscribe", "circuit_id": "hof"})
    assert (await client.receive_json())["success"]
    first = (await client.receive_json())["event"]
    assert first["values"]["nodes"]["tor"] is False

    hass.states.async_set("binary_sensor.tor", "on")
    await hass.async_block_till_done()
    # Reihenfolge: Log „change“, Log „action“ (Dienst läuft sofort), dann die Live-Werte
    updates = [(await client.receive_json())["event"] for _ in range(3)]
    assert any(u.get("values", {}).get("nodes", {}).get("tor") is True for u in updates)
    kinds = [e.get("kind") for u in updates for e in u.get("log", [])]
    assert kinds == ["change", "action"]


async def test_list_get_delete(hass: HomeAssistant, hass_ws_client: WebSocketGenerator) -> None:
    await _setup(hass)
    client = await hass_ws_client(hass)
    assert (await _save(client, HOF))["success"]
    await client.send_json_auto_id({"type": "multisite_panel/automaton/list"})
    listed = (await client.receive_json())["result"]
    assert [c["id"] for c in listed["circuits"]] == ["hof"]
    assert any(b["type"] == "time_window" for b in listed["catalog"])

    await client.send_json_auto_id({"type": "multisite_panel/automaton/get", "circuit_id": "hof"})
    assert (await client.receive_json())["result"]["circuit"]["name"] == "Hoflicht"

    await client.send_json_auto_id({"type": "multisite_panel/automaton/delete", "circuit_id": "hof"})
    assert (await client.receive_json())["success"]
    await hass.async_block_till_done()
    assert hass.states.get("switch.automaton_hof") is None
    assert hass.states.get("binary_sensor.automaton_hof_licht") is None


async def test_set_enabled(hass: HomeAssistant, hass_ws_client: WebSocketGenerator) -> None:
    await _setup(hass)
    client = await hass_ws_client(hass)
    assert (await _save(client, HOF))["success"]
    await hass.async_block_till_done()
    await client.send_json_auto_id({"type": "multisite_panel/automaton/subscribe", "circuit_id": "hof"})
    assert (await client.receive_json())["success"]
    assert (await client.receive_json())["event"]["values"]["enabled"] is True

    command = {"type": "multisite_panel/automaton/set_enabled", "circuit_id": "hof"}
    await client.send_json_auto_id({**command, "enabled": False})
    assert (await client.receive_json())["event"]["values"]["enabled"] is False
    log = (await client.receive_json())["event"]["log"]
    assert [(e["kind"], e["value"]) for e in log] == [("enabled", False)]
    assert (await client.receive_json())["success"]
    # Schalter-Entität und Store ziehen mit
    assert hass.states.get("switch.automaton_hof").state == "off"
    await client.send_json_auto_id({"type": "multisite_panel/automaton/get", "circuit_id": "hof"})
    assert (await client.receive_json())["result"]["circuit"]["enabled"] is False

    await client.send_json_auto_id({**command, "circuit_id": "gibt_es_nicht", "enabled": True})
    result = await client.receive_json()
    assert not result["success"]
    assert result["error"]["code"] == "not_found"


async def test_set_enabled_requires_admin(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator, hass_read_only_access_token: str
) -> None:
    await _setup(hass)
    assert (await _save(await hass_ws_client(hass), HOF))["success"]
    client = await hass_ws_client(hass, hass_read_only_access_token)
    await client.send_json_auto_id(
        {"type": "multisite_panel/automaton/set_enabled", "circuit_id": "hof", "enabled": False}
    )
    result = await client.receive_json()
    assert not result["success"]
    assert result["error"]["code"] == "unauthorized"
    assert hass.states.get("switch.automaton_hof").state == "on"


async def test_invalid_circuit_rejected(hass: HomeAssistant, hass_ws_client: WebSocketGenerator) -> None:
    await _setup(hass)
    client = await hass_ws_client(hass)
    broken = {**HOF, "edges": [_wire("tor", "licht"), _wire("licht", "tor")]}
    result = await _save(client, broken)
    assert not result["success"]
    assert result["error"]["code"] == "invalid"


async def test_button_service_pulse(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator, freezer: FrozenDateTimeFactory
) -> None:
    turn_on = async_mock_service(hass, "homeassistant", "turn_on")
    turn_off = async_mock_service(hass, "homeassistant", "turn_off")
    await _setup(hass)
    client = await hass_ws_client(hass)
    circuit = {
        "id": "klingel",
        "name": "Klingel",
        "nodes": [
            _node("taster", "button", {"entity_id": "event.klingel", "duration_s": 2}),
            _node("licht", "switch_out", {"target": {"entity_id": ["light.hof"]}}),
        ],
        "edges": [_wire("taster", "licht")],
    }
    assert (await _save(client, circuit))["success"]
    await hass.services.async_call(
        DOMAIN, "automaton_trigger_button", {"circuit": "klingel", "node": "taster"}, blocking=True
    )
    await hass.async_block_till_done()
    assert len(turn_on) == 1
    freezer.tick(timedelta(seconds=3))
    async_fire_time_changed(hass)
    await hass.async_block_till_done()
    assert len(turn_off) == 1


async def test_failed_action_creates_repair(hass: HomeAssistant, hass_ws_client: WebSocketGenerator) -> None:
    hass.states.async_set("binary_sensor.tor", "off")
    await _setup(hass)  # homeassistant.turn_on gibt es hier nicht
    client = await hass_ws_client(hass)
    assert (await _save(client, HOF))["success"]
    hass.states.async_set("binary_sensor.tor", "on")
    await hass.async_block_till_done()
    issue = ir.async_get(hass).async_get_issue(DOMAIN, "automaton_hof")
    assert issue is not None
    assert issue.translation_placeholders["name"] == "Hoflicht"


async def test_restart_keeps_circuits(hass: HomeAssistant, hass_ws_client: WebSocketGenerator) -> None:
    hass.states.async_set("binary_sensor.tor", "on")
    entry = await _setup(hass)
    client = await hass_ws_client(hass)
    assert (await _save(client, HOF))["success"]
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert hass.states.get("binary_sensor.automaton_hof_licht").state == "on"
    assert hass.states.get("switch.automaton_hof").state == "on"


async def test_reload_service_keeps_watching(hass: HomeAssistant, hass_ws_client: WebSocketGenerator) -> None:
    hass.states.async_set("binary_sensor.tor", "off")
    turn_on = async_mock_service(hass, "homeassistant", "turn_on")
    await _setup(hass)
    client = await hass_ws_client(hass)
    assert (await _save(client, HOF))["success"]
    await hass.services.async_call(DOMAIN, "automaton_reload", blocking=True)
    hass.states.async_set("binary_sensor.tor", "on")
    await hass.async_block_till_done()
    assert len(turn_on) == 1


async def test_repair_cleared_on_save(hass: HomeAssistant, hass_ws_client: WebSocketGenerator) -> None:
    hass.states.async_set("binary_sensor.tor", "off")
    await _setup(hass)
    client = await hass_ws_client(hass)
    assert (await _save(client, HOF))["success"]
    hass.states.async_set("binary_sensor.tor", "on")
    await hass.async_block_till_done()
    assert ir.async_get(hass).async_get_issue(DOMAIN, "automaton_hof") is not None
    assert (await _save(client, {**HOF, "name": "Hoflicht neu"}))["success"]
    assert ir.async_get(hass).async_get_issue(DOMAIN, "automaton_hof") is None


async def _next_values(client: Any) -> dict[str, Any]:
    """Nächste Live-Werte; Einträge fürs Log dazwischen überspringen."""
    while "values" not in (event := (await client.receive_json(timeout=10))["event"]):
        pass
    values: dict[str, Any] = event["values"]
    return values


async def test_reload_saves_state_and_keeps_live_values(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator, hass_storage: dict[str, Any]
) -> None:
    """„Neu laden“ schreibt den Zustand sofort; eine offene Seite bekommt weiter Live-Werte."""
    hass.states.async_set("binary_sensor.tor", "off")
    async_mock_service(hass, "homeassistant", "turn_on")
    async_mock_service(hass, "homeassistant", "turn_off")
    entry = await _setup(hass)
    client = await hass_ws_client(hass)
    assert (await _save(client, HOF))["success"]
    await client.send_json_auto_id({"type": "multisite_panel/automaton/subscribe", "circuit_id": "hof"})
    assert (await client.receive_json())["success"]
    assert "values" in (await client.receive_json())["event"]

    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert hass_storage[f"{DOMAIN}.automaton_state"]["data"]["snapshot"]
    assert (await _next_values(client))["nodes"]["licht"] is False
    hass.states.async_set("binary_sensor.tor", "on")
    await hass.async_block_till_done()
    assert (await _next_values(client))["nodes"]["licht"] is True
