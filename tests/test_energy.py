"""Energie: Zeiträume, Bilanz-Befehl, Diagnose fehlender Statistiken (Plan 7.3)."""

from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

from homeassistant.core import HomeAssistant
from pytest_homeassistant.common import MockConfigEntry
from pytest_homeassistant.typing import WebSocketGenerator

from custom_components.multisite_panel.const import DOMAIN
from custom_components.multisite_panel.energy import period_range

TZ = ZoneInfo("Europe/Berlin")

ENERGY: dict[str, Any] = {
    "nodes": [
        {
            "id": "zaehler_birkenweg",
            "medium": "electricity",
            "kind": "meter",
            "name": "Zähler Birkenweg",
            "measurement": "full",
            "sensors": {"power": "sensor.zaehler_leistung", "energy_in": "sensor.zaehler_bezug"},
        },
        {
            "id": "gaestehaus",
            "medium": "electricity",
            "kind": "building",
            "name": "Gästehaus",
            "measurement": "none",
            "sensors": {},
        },
    ],
    "edges": [{"from": "zaehler_birkenweg", "to": "gaestehaus"}],
}


async def test_period_range(hass: HomeAssistant) -> None:
    await hass.config.async_set_time_zone("Europe/Berlin")
    now = datetime(2026, 12, 16, 18, 30, tzinfo=TZ)  # Mittwoch
    assert period_range("day", 0, now) == (
        datetime(2026, 12, 16, tzinfo=TZ),
        datetime(2026, 12, 17, tzinfo=TZ),
    )
    assert period_range("week", 0, now)[0] == datetime(2026, 12, 14, tzinfo=TZ)
    assert period_range("month", 0, now) == (
        datetime(2026, 12, 1, tzinfo=TZ),
        datetime(2027, 1, 1, tzinfo=TZ),
    )
    assert period_range("month", -12, now)[0] == datetime(2025, 12, 1, tzinfo=TZ)
    assert period_range("year", -1, now) == (datetime(2025, 1, 1, tzinfo=TZ), datetime(2026, 1, 1, tzinfo=TZ))
    # Sommerzeit-Umstellung: der Tag hat 23 Stunden, Anfang bleibt Mitternacht
    start, end = period_range("day", 0, datetime(2026, 3, 29, 12, tzinfo=TZ))
    assert (start.hour, end.hour, end.timestamp() - start.timestamp()) == (0, 0, 23 * 3600)


async def _setup(hass: HomeAssistant, hass_ws_client: WebSocketGenerator) -> Any:
    entry = MockConfigEntry(domain=DOMAIN)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": "multisite_panel/energy/save", "config": ENERGY})
    result = await client.receive_json()
    assert result["success"], result
    return client


async def test_balance_without_statistics(hass: HomeAssistant, hass_ws_client: WebSocketGenerator) -> None:
    client = await _setup(hass, hass_ws_client)
    await client.send_json_auto_id(
        {"type": "multisite_panel/energy/balance", "medium": "electricity", "period": "month"}
    )
    result = await client.receive_json()
    assert result["success"], result
    assert result["result"]["start"] < result["result"]["end"]
    assert "balance" in result["result"]


async def test_diagnose_reports_missing_statistics(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator
) -> None:
    hass.states.async_set("sensor.zaehler_bezug", "1234.5", {"unit_of_measurement": "kWh"})
    client = await _setup(hass, hass_ws_client)
    await client.send_json_auto_id({"type": "multisite_panel/diagnose"})
    result = await client.receive_json()
    assert result["success"], result
    codes = {(i["code"], i["path"]) for i in result["result"]["issues"]}
    assert ("no_statistics", "energy") in codes
    assert ("unknown_entity", "energy.nodes.zaehler_birkenweg.sensors.power") in codes
