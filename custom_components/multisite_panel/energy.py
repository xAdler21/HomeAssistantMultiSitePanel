"""Energiebilanz aus den Langzeitstatistiken des Recorders (Plan 7.3). Rechnen tut der Rust-Kern."""

from __future__ import annotations

from datetime import datetime, timedelta
from functools import partial
from typing import Any, Literal

from homeassistant.components.recorder import get_instance
from homeassistant.components.recorder.statistics import (
    get_metadata,
    statistic_during_period,
)
from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.util import dt as dt_util

from .corecall import call
from .data import MultisiteData

type Period = Literal["day", "week", "month", "year"]
# Einheiten, in die der Recorder umrechnet (Klassen aus homeassistant.util.unit_conversion)
UNITS = {"energy": "kWh", "volume": "m³"}


def period_range(period: Period, offset: int, now: datetime) -> tuple[datetime, datetime]:
    """Kalenderzeitraum in Ortszeit; offset 0 = laufender, -1 = vorheriger Zeitraum."""
    day = dt_util.start_of_local_day(now)
    if period == "day":
        start = day + timedelta(days=offset)
        return start, start + timedelta(days=1)
    if period == "week":
        start = day - timedelta(days=day.weekday()) + timedelta(weeks=offset)
        return start, start + timedelta(weeks=1)
    if period == "month":
        months = day.year * 12 + day.month - 1 + offset
        start = day.replace(year=months // 12, month=months % 12 + 1, day=1)
        nxt = months + 1
        return start, start.replace(year=nxt // 12, month=nxt % 12 + 1)
    start = day.replace(year=day.year + offset, month=1, day=1)
    return start, start.replace(year=start.year + 1)


def _sensors(energy: dict[str, Any]) -> dict[str, dict[str, str]]:
    """{node_id: {"in": statistic_id, "out": statistic_id}} aller Knoten mit Energiesensoren."""
    result: dict[str, dict[str, str]] = {}
    for node in energy.get("nodes", []):
        sensors = node.get("sensors") or {}
        ids = {k: sensors[f"energy_{k}"] for k in ("in", "out") if sensors.get(f"energy_{k}")}
        if ids:
            result[node["id"]] = ids
    return result


def _changes(
    hass: HomeAssistant, start: datetime, end: datetime, sensors: dict[str, dict[str, str]]
) -> dict[str, dict[str, float | None]]:
    """Läuft im Recorder-Thread: Änderung jedes Zählers im Zeitraum (None ohne Statistik)."""
    sums: dict[str, dict[str, float | None]] = {}
    for node_id, ids in sensors.items():
        sums[node_id] = {"in": None, "out": None}
        for key, statistic_id in ids.items():
            value = statistic_during_period(hass, start, end, statistic_id, {"change"}, UNITS).get("change")
            sums[node_id][key] = None if value is None else float(value)
    return sums


async def async_balance(
    hass: HomeAssistant,
    data: MultisiteData,
    medium: str,
    period: Period,
    *,
    offset: int = 0,
    site: str | None = None,
) -> dict[str, Any]:
    start, end = period_range(period, offset, dt_util.now())
    prev_start, prev_end = period_range(period, offset - 1, dt_util.now())
    sensors = _sensors(data.energy)
    recorder = get_instance(hass)
    sums = await recorder.async_add_executor_job(_changes, hass, start, end, sensors)
    previous = await recorder.async_add_executor_job(_changes, hass, prev_start, prev_end, sensors)
    flt: dict[str, Any] = {"medium": medium}
    if site:
        flt["site"] = site
    balance: dict[str, Any] = call(data.core.energy_balance, data.energy, sums, previous, flt)
    return {"start": start.isoformat(), "end": end.isoformat(), "balance": balance}


async def async_missing_statistics(hass: HomeAssistant, data: MultisiteData) -> list[str]:
    """Energiesensoren ohne Langzeitstatistik (fehlende state_class) für die Diagnose."""
    ids = {sid for node in _sensors(data.energy).values() for sid in node.values()}
    if not ids:
        return []
    found = await get_instance(hass).async_add_executor_job(partial(get_metadata, hass, statistic_ids=ids))
    return sorted(ids - set(found))


def ems_entities(hass: HomeAssistant) -> list[dict[str, Any]]:
    """Kandidaten für ems_suggest: Entitäten der Domains, die EMS-ESP anlegt."""
    entities = er.async_get(hass)
    devices = dr.async_get(hass)
    domains = ("sensor", "binary_sensor", "switch", "number", "select", "climate", "water_heater")
    result = []
    for entry in entities.entities.values():
        if entry.domain not in domains or entry.disabled:
            continue
        device = devices.async_get(entry.device_id) if entry.device_id else None
        result.append(
            {
                "entity_id": entry.entity_id,
                "name": entry.name or entry.original_name,
                "device_name": (device.name_by_user or device.name) if device else None,
                "unit": entry.unit_of_measurement,
            }
        )
    return result
