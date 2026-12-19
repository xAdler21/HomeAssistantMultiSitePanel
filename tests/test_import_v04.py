"""Übernahme der Konfiguration aus Version 0.4 beim ersten Start (Plan Phase 1)."""

from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers import area_registry as ar
from homeassistant.helpers import floor_registry as fr
from homeassistant.helpers import issue_registry as ir
from pytest_homeassistant.common import MockConfigEntry

from custom_components.multisite_panel.const import DOMAIN, STORE_V04

# Erfundene 0.4-Konfiguration im alten Format (deutsche Schlüssel)
OLD: dict[str, Any] = {
    "standorte": [
        {"id": "lindenstrasse", "name": "Lindenstraße 4", "icon": "mdi:home", "etagen": ["Erdgeschoss"]},
        {"id": "birkenweg", "name": "Birkenweg 7", "icon": "mdi:warehouse", "etagen": []},
    ],
    "versorgung": [
        {
            "id": "strom1",
            "name": "Zähler Lindenstraße",
            "art": "strom",
            "standorte": ["lindenstrasse", "birkenweg"],
            "messung": "teilweise",
            "versorgt": [
                {"name": "Wohnhaus", "standort": "lindenstrasse"},
                {"name": "Lager", "standort": "birkenweg"},
            ],
        },
        {"id": "netz", "art": "internet", "name": "Internet", "standorte": ["lindenstrasse"]},
    ],
}


async def test_import_on_first_start(hass: HomeAssistant, hass_storage: dict[str, Any]) -> None:
    hass_storage[STORE_V04] = {"version": 1, "minor_version": 1, "key": STORE_V04, "data": {"config": OLD}}
    fr.async_get(hass).async_create("Erdgeschoss")
    ar.async_get(hass).async_create("Wohnzimmer", floor_id="erdgeschoss")
    entry = MockConfigEntry(domain=DOMAIN)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()

    data = entry.runtime_data
    assert [s["id"] for s in data.sites["sites"]] == ["lindenstrasse", "birkenweg"]
    assert data.sites["sites"][0]["floors"] == ["erdgeschoss"]
    nodes = {n["id"]: n for n in data.energy["nodes"]}
    assert any(n["medium"] == "electricity" and n["kind"] == "meter" for n in nodes.values())
    assert all(n["review"] for n in nodes.values())
    buildings = [n for n in nodes.values() if n["kind"] == "building"]
    assert {n["site"] for n in buildings} == {"lindenstrasse", "birkenweg"}
    assert len(data.energy["edges"]) == len(buildings)
    assert not any(n["name"] == "Internet" for n in nodes.values())
    assert ir.async_get(hass).async_get_issue(DOMAIN, "import_v04") is not None
    # Alte Datei bleibt liegen, neue Stores sind geschrieben
    assert STORE_V04 in hass_storage
    assert hass_storage[f"{DOMAIN}.sites"]["data"]["sites"][0]["id"] == "lindenstrasse"


async def test_no_import_without_old_config(hass: HomeAssistant) -> None:
    entry = MockConfigEntry(domain=DOMAIN)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.runtime_data.sites["sites"] == []
    assert ir.async_get(hass).async_get_issue(DOMAIN, "import_v04") is None


async def test_import_maps_user_rules(
    hass: HomeAssistant, hass_storage: dict[str, Any], hass_admin_user: Any
) -> None:
    gast = await hass.auth.async_create_user("Gast")
    old = {**OLD, "benutzer": [{"id": gast.id, "standorte": ["birkenweg"]}]}
    hass_storage[STORE_V04] = {"version": 1, "minor_version": 1, "key": STORE_V04, "data": {"config": old}}
    entry = MockConfigEntry(domain=DOMAIN)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()

    sites = {s["id"]: s for s in entry.runtime_data.sites["sites"]}
    # Gast sieht nur den Birkenweg, alle anderen Benutzer alles
    assert hass_admin_user.id in sites["lindenstrasse"]["users"]
    assert gast.id not in sites["lindenstrasse"]["users"]
    assert sites["birkenweg"]["users"] == []
