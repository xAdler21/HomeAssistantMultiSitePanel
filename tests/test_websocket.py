"""Websocket: Konfiguration abonnieren, Standorte speichern (mit Labels), Rechte, Export/Import."""

import json
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers import area_registry as ar
from homeassistant.helpers import floor_registry as fr
from homeassistant.helpers import label_registry as lr
from pytest_homeassistant.common import MockConfigEntry
from pytest_homeassistant.typing import WebSocketGenerator

from custom_components.multisite_panel.const import DOMAIN
from custom_components.multisite_panel.sites import async_save_sites

SITES: dict[str, Any] = {
    "sites": [{"id": "lindenstrasse", "name": "Lindenstraße 4", "floors": ["eg"], "areas": ["hof"]}],
    "general": {},
}


async def _setup(hass: HomeAssistant) -> MockConfigEntry:
    floors = fr.async_get(hass)
    areas = ar.async_get(hass)
    floors.async_create("EG")
    areas.async_create("Küche", floor_id="eg")
    areas.async_create("Hof")
    areas.async_create("Garage")
    entry = MockConfigEntry(domain=DOMAIN)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def test_subscribe_and_save(hass: HomeAssistant, hass_ws_client: WebSocketGenerator) -> None:
    await _setup(hass)
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": "multisite_panel/config/subscribe"})
    assert (await client.receive_json())["success"]
    first = (await client.receive_json())["event"]
    assert first["sites"]["sites"] == []
    assert first["version"] == "1.2.0"

    await client.send_json_auto_id({"type": "multisite_panel/sites/save", "config": SITES})
    updated = (await client.receive_json())["event"]
    saved = await client.receive_json()
    assert saved["success"], saved
    assert updated["sites"]["sites"][0]["id"] == "lindenstrasse"
    assert updated["sites"]["general"]["hide_label"] == "ausblenden"

    # Label standort_<id> an den Bereichen des Standorts, nicht an anderen
    areas = ar.async_get(hass)
    assert "standort_lindenstrasse" in areas.async_get_area("kuche").labels
    assert "standort_lindenstrasse" in areas.async_get_area("hof").labels
    assert not areas.async_get_area("garage").labels
    assert lr.async_get(hass).async_get_label("standort_lindenstrasse").name == "Standort Lindenstraße 4"

    # Standort wieder weg → Label weg
    await client.send_json_auto_id({"type": "multisite_panel/sites/save", "config": {"sites": []}})
    await client.receive_json()
    assert (await client.receive_json())["success"]
    assert not areas.async_get_area("kuche").labels
    assert lr.async_get(hass).async_get_label("standort_lindenstrasse") is None


async def test_invalid_sites_rejected(hass: HomeAssistant, hass_ws_client: WebSocketGenerator) -> None:
    await _setup(hass)
    client = await hass_ws_client(hass)
    await client.send_json_auto_id(
        {"type": "multisite_panel/sites/save", "config": {"sites": [{"id": "Nicht gültig", "name": ""}]}}
    )
    result = await client.receive_json()
    assert not result["success"]
    assert result["error"]["code"] == "invalid"


async def test_save_requires_admin(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator, hass_read_only_access_token: str
) -> None:
    await _setup(hass)
    client = await hass_ws_client(hass, hass_read_only_access_token)
    await client.send_json_auto_id({"type": "multisite_panel/sites/save", "config": SITES})
    result = await client.receive_json()
    assert not result["success"]
    assert result["error"]["code"] == "unauthorized"


async def test_export_import_roundtrip(hass: HomeAssistant, hass_ws_client: WebSocketGenerator) -> None:
    await _setup(hass)
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": "multisite_panel/sites/save", "config": SITES})
    assert (await client.receive_json())["success"]
    await client.send_json_auto_id({"type": "multisite_panel/export"})
    text = (await client.receive_json())["result"]["text"]
    assert "lindenstrasse" in text

    await client.send_json_auto_id({"type": "multisite_panel/sites/save", "config": {"sites": []}})
    assert (await client.receive_json())["success"]
    await client.send_json_auto_id({"type": "multisite_panel/import", "text": text})
    assert (await client.receive_json())["success"]
    assert (
        hass.config_entries.async_loaded_entries(DOMAIN)[0].runtime_data.sites["sites"][0]["id"]
        == "lindenstrasse"
    )


async def test_import_keeps_dashboards(hass: HomeAssistant, hass_ws_client: WebSocketGenerator) -> None:
    """0.4 und Exporte vor 1.1 kennen keine Dashboards: die vorhandenen bleiben."""
    await _setup(hass)
    client = await hass_ws_client(hass)

    async def dashboards(source: str, content: dict[str, Any]) -> list[str]:
        text = json.dumps(content)
        await client.send_json_auto_id({"type": "multisite_panel/import", "text": text, "source": source})
        assert (await client.receive_json())["success"]
        data = hass.config_entries.async_loaded_entries(DOMAIN)[0].runtime_data
        return [d["id"] for d in data.sites["dashboards"]]

    config = {"sites": [], "dashboards": [{"id": "a", "name": "A"}, {"id": "b", "name": "B"}]}
    assert await dashboards("export", {"sites": config}) == ["a", "b"]
    assert await dashboards("export", {"sites": {"sites": []}}) == ["a", "b"]
    assert await dashboards("v04", {"standorte": [{"id": "nord", "name": "Nord"}]}) == ["a", "b"]


async def test_import_v04_storage_file(hass: HomeAssistant, hass_ws_client: WebSocketGenerator) -> None:
    """Die .storage-Datei von 0.4 hat HAs Hülle {version, key, data: {config}}."""
    await _setup(hass)
    client = await hass_ws_client(hass)
    old = {"standorte": [{"id": "birkenweg", "name": "Birkenweg 7"}]}
    text = json.dumps(
        {"version": 1, "minor_version": 1, "key": "multisite_panel.config", "data": {"config": old}}
    )
    await client.send_json_auto_id({"type": "multisite_panel/import", "text": text, "source": "v04"})
    assert (await client.receive_json())["success"]
    sites = hass.config_entries.async_loaded_entries(DOMAIN)[0].runtime_data.sites["sites"]
    assert [s["id"] for s in sites] == ["birkenweg"]


async def test_import_export_without_sites_is_rejected(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator
) -> None:
    await _setup(hass)
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": "multisite_panel/sites/save", "config": SITES})
    assert (await client.receive_json())["success"]
    await client.send_json_auto_id({"type": "multisite_panel/import", "text": "standorte: []"})
    result = await client.receive_json()
    assert not result["success"]
    assert result["error"]["code"] == "invalid_format"
    assert hass.config_entries.async_loaded_entries(DOMAIN)[0].runtime_data.sites["sites"]


async def test_reload_keeps_open_pages(hass: HomeAssistant, hass_ws_client: WebSocketGenerator) -> None:
    """Nach „Neu laden“ der Integration bekommen offene Seiten den neuen Stand, nicht den alten."""
    entry = MockConfigEntry(domain=DOMAIN)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": "multisite_panel/config/subscribe"})
    assert (await client.receive_json())["success"]
    assert (await client.receive_json())["event"]["sites"]["sites"] == []

    assert await hass.config_entries.async_reload(entry.entry_id)
    assert (await client.receive_json())["event"]["sites"]["sites"] == []
    await async_save_sites(hass, entry.runtime_data, {"sites": [{"id": "nord", "name": "Nord"}]})
    assert [s["id"] for s in (await client.receive_json())["event"]["sites"]["sites"]] == ["nord"]


async def test_own_labels_stay(hass: HomeAssistant) -> None:
    """Ein selbst angelegtes Label „Standort …“ gehört nicht der Integration."""
    labels = lr.async_get(hass)
    own = labels.async_create("Standort Nord")
    assert own.label_id == "standort_nord"
    areas = ar.async_get(hass)
    area = areas.async_create("Hof", labels={own.label_id})
    entry = MockConfigEntry(domain=DOMAIN)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    site = {"id": "sued", "name": "Süd", "areas": [area.id]}
    await async_save_sites(hass, entry.runtime_data, {"sites": [site]})
    assert areas.async_get_area(area.id).labels == {"standort_nord", "standort_sued"}
    await async_save_sites(hass, entry.runtime_data, {"sites": []})
    assert areas.async_get_area(area.id).labels == {"standort_nord"}
    assert labels.async_get_label("standort_nord") is not None
    assert labels.async_get_label("standort_sued") is None
