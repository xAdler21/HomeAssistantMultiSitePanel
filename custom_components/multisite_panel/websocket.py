"""Websocket-Befehle (Präfix multisite_panel/). Lesen: alle angemeldeten Benutzer, Schreiben: Admins."""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from functools import wraps
import json
from typing import Any

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect, async_dispatcher_send
from homeassistant.util.yaml import dump as yaml_dump
import probatio
import yaml

from .const import SIGNAL_CONFIG_UPDATED
from .corecall import CoreError, call
from .data import MultisiteData, loaded_data
from .diagnostics import async_diagnose
from .energy import async_balance, ems_entities
from .plans import async_save_plans
from .registry import async_registry_with_users, registry_snapshot
from .sites import async_save_sites
from .store import normalize_plans

type Handler = Callable[[HomeAssistant, websocket_api.ActiveConnection, dict[str, Any], MultisiteData], Any]


def _with_data(func: Handler) -> Callable[..., Any]:
    """Sucht die Laufzeitdaten und wandelt Fehler des Kerns in Websocket-Fehler um (message = JSON)."""

    @wraps(func)
    async def wrapper(
        hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
    ) -> None:
        data = loaded_data(hass)
        if data is None:
            connection.send_error(msg["id"], "not_loaded", "Das Multi-Site Panel ist nicht eingerichtet.")
            return
        try:
            result = func(hass, connection, msg, data)
            if isinstance(result, Awaitable):
                await result
        except CoreError as err:
            connection.send_error(msg["id"], err.code, err.as_json())

    return wrapper


def _config_payload(data: MultisiteData) -> dict[str, Any]:
    return {"sites": data.sites, "energy": data.energy, "plans": data.plans, "version": data.core.__version__}


@websocket_api.websocket_command({probatio.Required("type"): "multisite_panel/config/subscribe"})
@websocket_api.async_response
@_with_data
async def ws_config_subscribe(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any], data: MultisiteData
) -> None:
    """Gesamtkonfiguration sofort und nach jedem Speichern."""

    @callback
    def forward(current: MultisiteData) -> None:
        connection.send_message(websocket_api.event_message(msg["id"], _config_payload(current)))

    connection.subscriptions[msg["id"]] = async_dispatcher_connect(hass, SIGNAL_CONFIG_UPDATED, forward)
    connection.send_result(msg["id"])
    forward(data)


@websocket_api.require_admin
@websocket_api.websocket_command(
    {probatio.Required("type"): "multisite_panel/sites/save", probatio.Required("config"): dict}
)
@websocket_api.async_response
@_with_data
async def ws_sites_save(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any], data: MultisiteData
) -> None:
    connection.send_result(msg["id"], {"config": await async_save_sites(hass, data, msg["config"])})


@websocket_api.require_admin
@websocket_api.websocket_command(
    {probatio.Required("type"): "multisite_panel/energy/save", probatio.Required("config"): dict}
)
@websocket_api.async_response
@_with_data
async def ws_energy_save(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any], data: MultisiteData
) -> None:
    normalized: dict[str, Any] = call(data.core.energy_normalize, msg["config"])
    await data.stores.energy.async_save(normalized)
    data.energy = normalized
    async_dispatcher_send(hass, SIGNAL_CONFIG_UPDATED, data)
    connection.send_result(msg["id"], {"config": normalized})


@websocket_api.require_admin
@websocket_api.websocket_command(
    {probatio.Required("type"): "multisite_panel/plans/save", probatio.Required("config"): dict}
)
@websocket_api.async_response
@_with_data
async def ws_plans_save(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any], data: MultisiteData
) -> None:
    plans = await async_save_plans(hass, data, msg["config"].get("plans", []))
    connection.send_result(msg["id"], {"config": {"plans": plans}})


@websocket_api.websocket_command({probatio.Required("type"): "multisite_panel/sites/diagnose"})
@websocket_api.async_response
@_with_data
async def ws_sites_diagnose(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any], data: MultisiteData
) -> None:
    issues = call(data.core.sites_diagnose, data.sites, registry_snapshot(hass))
    connection.send_result(msg["id"], {"issues": issues})


@websocket_api.require_admin
@websocket_api.websocket_command({probatio.Required("type"): "multisite_panel/diagnose"})
@websocket_api.async_response
@_with_data
async def ws_diagnose(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any], data: MultisiteData
) -> None:
    """Alle Hinweise für die Diagnose im Einrichtungs-Panel (Plan 6.7)."""
    connection.send_result(msg["id"], {"issues": await async_diagnose(hass, data)})


@websocket_api.require_admin
@websocket_api.websocket_command(
    {
        probatio.Required("type"): "multisite_panel/export",
        probatio.Optional("format", default="yaml"): probatio.In(["yaml", "json"]),
    }
)
@websocket_api.async_response
@_with_data
async def ws_export(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any], data: MultisiteData
) -> None:
    content = {
        "version": data.core.__version__,
        "sites": data.sites,
        "energy": data.energy,
        "automaton": list(data.automaton.circuits.values()),
        "plans": data.plans,
    }
    if msg["format"] == "json":
        text = json.dumps(content, ensure_ascii=False, indent=2)
    else:
        text = await hass.async_add_executor_job(yaml_dump, content)
    connection.send_result(msg["id"], {"text": text})


@websocket_api.require_admin
@websocket_api.websocket_command(
    {
        probatio.Required("type"): "multisite_panel/import",
        probatio.Required("text"): str,
        probatio.Optional("source", default="export"): probatio.In(["export", "v04"]),
    }
)
@websocket_api.async_response
@_with_data
async def ws_import(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any], data: MultisiteData
) -> None:
    """Export oder 0.x-Konfiguration (YAML/JSON) einspielen; ersetzt Standorte, Energie und Lagepläne."""
    try:
        content = await hass.async_add_executor_job(yaml.safe_load, msg["text"])
    except yaml.YAMLError as err:
        connection.send_error(msg["id"], "invalid_format", str(err))
        return
    if not isinstance(content, dict):
        connection.send_error(msg["id"], "invalid_format", "Erwartet wird ein Objekt mit Schlüsseln.")
        return
    issues: list[Any] = []
    if msg["source"] == "v04":
        # ganze .storage-Datei (HA-Hülle {version, key, data: {config}}) oder nur ihr config-Teil
        if isinstance(content.get("data"), dict):
            content = content["data"]
        content = content.get("config", content)
        result = call(data.core.migrate_v04, content, await async_registry_with_users(hass))
        issues = result.get("issues", [])
        content = {**result, "automaton": []}
    elif "sites" not in content:
        # sonst würden die Standorte durch eine leere Liste ersetzt
        connection.send_error(
            msg["id"],
            "invalid_format",
            "Kein Export von Multi-Site 1.0 (Schlüssel „sites“ fehlt). "
            "Für 0.4 die Quelle „Version 0.4“ wählen.",
        )
        return
    energy: dict[str, Any] = call(data.core.energy_normalize, content.get("energy") or {})
    plans = content.get("plans")
    if isinstance(plans, list):
        # vor dem Speichern prüfen, damit ein Fehler nichts halb einspielt
        normalize_plans(data.core, plans, content.get("sites"))
    sites = content.get("sites") or {}
    # 0.4 und Exporte vor 1.1 kennen keine Dashboards: die vorhandenen behalten
    if isinstance(sites, dict) and (msg["source"] == "v04" or "dashboards" not in sites):
        sites = {**sites, "dashboards": data.sites.get("dashboards", [])}
    await async_save_sites(hass, data, sites)
    await data.stores.energy.async_save(energy)
    data.energy = energy
    if isinstance(plans, list):
        await async_save_plans(hass, data, plans)
    for circuit in content.get("automaton") or []:
        try:
            await data.automaton.async_save_circuit(circuit)
        except CoreError as err:
            issues.extend(err.issues)
    async_dispatcher_send(hass, SIGNAL_CONFIG_UPDATED, data)
    connection.send_result(msg["id"], {"issues": issues})


# --- Energie (Plan 7.3/7.4) --------------------------------------------------------------------


@websocket_api.websocket_command(
    {
        probatio.Required("type"): "multisite_panel/energy/balance",
        probatio.Required("medium"): str,
        probatio.Required("period"): probatio.In(["day", "week", "month", "year"]),
        probatio.Optional("offset", default=0): probatio.All(int, probatio.Range(min=-1000, max=0)),
        probatio.Optional("site"): probatio.Any(str, None),
    }
)
@websocket_api.async_response
@_with_data
async def ws_energy_balance(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any], data: MultisiteData
) -> None:
    result = await async_balance(
        hass, data, msg["medium"], msg["period"], offset=msg["offset"], site=msg.get("site")
    )
    connection.send_result(msg["id"], result)


@websocket_api.require_admin
@websocket_api.websocket_command({probatio.Required("type"): "multisite_panel/energy/ems_suggest"})
@websocket_api.async_response
@_with_data
async def ws_energy_ems_suggest(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any], data: MultisiteData
) -> None:
    connection.send_result(
        msg["id"],
        {
            "suggestions": call(data.core.ems_suggest, ems_entities(hass)),
            "templates": call(data.core.heating_templates),
        },
    )


# --- Automaton (Plan 8, nur Admins) ------------------------------------------------------------


def _circuit_summary(circuit: dict[str, Any]) -> dict[str, Any]:
    keys = ("id", "name", "site", "category", "enabled")
    return {k: circuit.get(k) for k in keys} | {"nodes": len(circuit.get("nodes", []))}


@websocket_api.require_admin
@websocket_api.websocket_command({probatio.Required("type"): "multisite_panel/automaton/list"})
@websocket_api.async_response
@_with_data
async def ws_automaton_list(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any], data: MultisiteData
) -> None:
    circuits = [_circuit_summary(c) for c in data.automaton.circuits.values()]
    connection.send_result(msg["id"], {"circuits": circuits, "catalog": call(data.core.automaton_catalog)})


@websocket_api.require_admin
@websocket_api.websocket_command(
    {probatio.Required("type"): "multisite_panel/automaton/get", probatio.Required("circuit_id"): str}
)
@websocket_api.async_response
@_with_data
async def ws_automaton_get(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any], data: MultisiteData
) -> None:
    if (circuit := data.automaton.circuits.get(msg["circuit_id"])) is None:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_FOUND, "Schaltplan nicht gefunden")
        return
    connection.send_result(
        msg["id"], {"circuit": circuit, "issues": call(data.core.automaton_validate, circuit)}
    )


@websocket_api.require_admin
@websocket_api.websocket_command(
    {probatio.Required("type"): "multisite_panel/automaton/save", probatio.Required("circuit"): dict}
)
@websocket_api.async_response
@_with_data
async def ws_automaton_save(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any], data: MultisiteData
) -> None:
    circuit = await data.automaton.async_save_circuit(msg["circuit"])
    connection.send_result(
        msg["id"], {"circuit": circuit, "issues": call(data.core.automaton_validate, circuit)}
    )


@websocket_api.require_admin
@websocket_api.websocket_command(
    {
        probatio.Required("type"): "multisite_panel/automaton/set_enabled",
        probatio.Required("circuit_id"): str,
        probatio.Required("enabled"): bool,
    }
)
@websocket_api.async_response
@_with_data
async def ws_automaton_set_enabled(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any], data: MultisiteData
) -> None:
    if msg["circuit_id"] not in data.automaton.circuits:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_FOUND, "Schaltplan nicht gefunden")
        return
    await data.automaton.async_set_enabled(msg["circuit_id"], msg["enabled"])
    connection.send_result(msg["id"])


@websocket_api.require_admin
@websocket_api.websocket_command(
    {probatio.Required("type"): "multisite_panel/automaton/delete", probatio.Required("circuit_id"): str}
)
@websocket_api.async_response
@_with_data
async def ws_automaton_delete(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any], data: MultisiteData
) -> None:
    await data.automaton.async_delete_circuit(msg["circuit_id"])
    connection.send_result(msg["id"])


@websocket_api.require_admin
@websocket_api.websocket_command(
    {probatio.Required("type"): "multisite_panel/automaton/subscribe", probatio.Required("circuit_id"): str}
)
@websocket_api.async_response
@_with_data
async def ws_automaton_subscribe(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any], data: MultisiteData
) -> None:
    """Live-Werte und Log eines Schaltplans: zuerst alles, dann nur Änderungen."""
    runtime, circuit_id, msg_id = data.automaton, msg["circuit_id"], msg["id"]

    @callback
    def send(update: dict[str, Any]) -> None:
        connection.send_message(websocket_api.event_message(msg_id, update))

    listeners = runtime.listeners.setdefault(circuit_id, set())
    listeners.add(send)
    connection.subscriptions[msg_id] = lambda: listeners.discard(send)
    connection.send_result(msg_id)
    send({"values": runtime.values(circuit_id), "log": runtime.log(circuit_id)})


@callback
def async_register_websocket(hass: HomeAssistant) -> None:
    for command in (
        ws_config_subscribe,
        ws_sites_save,
        ws_sites_diagnose,
        ws_diagnose,
        ws_energy_save,
        ws_plans_save,
        ws_energy_balance,
        ws_energy_ems_suggest,
        ws_export,
        ws_import,
        ws_automaton_list,
        ws_automaton_get,
        ws_automaton_save,
        ws_automaton_set_enabled,
        ws_automaton_delete,
        ws_automaton_subscribe,
    ):
        websocket_api.async_register_command(hass, command)
