"""Lagepläne: Bilder hochladen und ausliefern, plans/save, Aufräumen, Diagnose, alte Inhalte im Store."""

from collections.abc import AsyncIterator
import os
from pathlib import Path
import time
from typing import Any
from unittest.mock import patch

from homeassistant.core import HomeAssistant
import pytest
from pytest_homeassistant.common import MockConfigEntry
from pytest_homeassistant.typing import ClientSessionGenerator, WebSocketGenerator

from custom_components.multisite_panel.const import DOMAIN, STORE_PLANS, STORE_V04

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 100
UPLOAD = "/api/multisite_panel/image"


@pytest.fixture
def hass_config_dir(hass_tmp_config_dir: str) -> str:
    """Bilder landen im Konfigurationsordner: für jeden Test ein eigener."""
    return hass_tmp_config_dir


async def _setup(hass: HomeAssistant) -> MockConfigEntry:
    entry = MockConfigEntry(domain=DOMAIN)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


def _folder(hass: HomeAssistant) -> Path:
    return Path(hass.config.path("multisite_panel"))


def _image(hass: HomeAssistant, name: str, age_hours: float = 0) -> Path:
    path = _folder(hass) / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(PNG)
    stamp = time.time() - age_hours * 3600
    os.utime(path, (stamp, stamp))
    return path


async def test_upload_and_serve(
    hass: HomeAssistant, hass_client: ClientSessionGenerator, hass_client_no_auth: ClientSessionGenerator
) -> None:
    await _setup(hass)
    client = await hass_client()
    resp = await client.post(UPLOAD, data=PNG, headers={"Content-Type": "image/png"})
    assert resp.status == 200, await resp.text()
    body = await resp.json()
    assert body["bytes"] == len(PNG)
    assert body["file"].startswith("plan-") and body["file"].endswith(".png")
    assert (_folder(hass) / body["file"]).read_bytes() == PNG

    resp = await client.get(f"{UPLOAD}/{body['file']}")
    assert resp.status == 200
    assert await resp.read() == PNG
    assert "immutable" in resp.headers["Cache-Control"]
    # ungültige Namen und Pfade: nicht gefunden, auch wenn es die Datei gibt
    (_folder(hass) / "geheim.png").write_bytes(PNG)
    for name in ("geheim.png", "plan-0123456789abcdef.png", "plan-0123456789ABCDEF.png"):
        assert (await client.get(f"{UPLOAD}/{name}")).status == 404, name
    # Pfad-Traversal weist schon HAs Sicherheitsfilter ab (400), sonst die Namensprüfung (404)
    assert (await client.get(f"{UPLOAD}/..%2Fsecrets.yaml")).status in (400, 404)
    # ohne Anmeldung nichts
    anonymous = await hass_client_no_auth()
    assert (await anonymous.get(f"{UPLOAD}/{body['file']}")).status == 401
    assert (await anonymous.post(UPLOAD, data=PNG, headers={"Content-Type": "image/png"})).status == 401


async def test_upload_requires_admin(
    hass: HomeAssistant, hass_client: ClientSessionGenerator, hass_read_only_access_token: str
) -> None:
    await _setup(hass)
    client = await hass_client(hass_read_only_access_token)
    resp = await client.post(UPLOAD, data=PNG, headers={"Content-Type": "image/png"})
    assert resp.status == 401
    assert not _folder(hass).exists()


async def test_upload_rejected(hass: HomeAssistant, hass_client: ClientSessionGenerator) -> None:
    await _setup(hass)
    client = await hass_client()
    resp = await client.post(UPLOAD, data=b"GIF89a", headers={"Content-Type": "image/gif"})
    assert resp.status == 415
    assert (await resp.json())["code"] == "unsupported_type"
    resp = await client.post(UPLOAD, data=b"", headers={"Content-Type": "image/jpeg"})
    assert resp.status == 400

    async def chunks() -> AsyncIterator[bytes]:
        for _ in range(4):
            yield b"x" * 100

    with patch("custom_components.multisite_panel.plans.IMAGE_MAX_BYTES", 250):
        # mit Content-Length: sofort; ohne (chunked): beim Lesen
        resp = await client.post(UPLOAD, data=b"x" * 300, headers={"Content-Type": "image/jpeg"})
        assert resp.status == 413
        resp = await client.post(UPLOAD, data=chunks(), headers={"Content-Type": "image/jpeg"})
        assert resp.status == 413
        assert (await resp.json())["code"] == "too_large"
    assert not _folder(hass).exists()


async def test_plans_save_and_cleanup(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator, hass_storage: dict[str, Any]
) -> None:
    entry = await _setup(hass)
    used = _image(hass, "plan-00000000000000aa.png", age_hours=48)
    site_image = _image(hass, "plan-00000000000000bb.jpg", age_hours=48)
    old_unused = _image(hass, "plan-00000000000000cc.webp", age_hours=31 * 24)
    fresh_unused = _image(hass, "plan-00000000000000dd.png", age_hours=29 * 24)
    other = _image(hass, "notiz.png", age_hours=48)
    client = await hass_ws_client(hass)
    await client.send_json_auto_id(
        {
            "type": "multisite_panel/sites/save",
            "config": {"sites": [{"id": "birkenweg", "name": "Birkenweg 7", "image": site_image.name}]},
        }
    )
    assert (await client.receive_json())["success"]
    await client.send_json_auto_id({"type": "multisite_panel/config/subscribe"})
    assert (await client.receive_json())["success"]
    assert (await client.receive_json())["event"]["plans"] == []

    plan = {
        "name": "Hof",
        "site": "birkenweg",
        "image": used.name,
        "width": 800,
        "height": 600,
        "markers": [{"entity_id": "light.hof", "x": 50, "y": 25}],
    }
    await client.send_json_auto_id({"type": "multisite_panel/plans/save", "config": {"plans": [plan]}})
    event = (await client.receive_json())["event"]
    result = await client.receive_json()
    assert result["success"], result
    saved = result["result"]["config"]["plans"]
    assert saved[0]["id"] == "hof"
    assert saved[0]["markers"][0] == {
        "entity_id": "light.hof",
        "x": 50.0,
        "y": 25.0,
        "name": None,
        "icon": None,
    }
    assert event["plans"] == saved
    assert entry.runtime_data.plans == saved
    assert hass_storage[STORE_PLANS]["data"] == {"plans": saved}
    # nur das alte, von nichts genutzte Bild ist weg
    assert used.exists() and site_image.exists() and fresh_unused.exists() and other.exists()
    assert not old_unused.exists()

    await client.send_json_auto_id(
        {"type": "multisite_panel/plans/save", "config": {"plans": [{**plan, "image": "../x.png"}]}}
    )
    result = await client.receive_json()
    assert not result["success"]
    assert result["error"]["code"] == "invalid"
    assert entry.runtime_data.plans == saved


async def test_removed_image_is_kept_for_undo(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator, hass_storage: dict[str, Any]
) -> None:
    """Die Frist läuft ab dem Entfernen, nicht ab dem Hochladen; Bilder der 0.4-Sicherung bleiben immer."""
    hass_storage[f"{DOMAIN}.sites"] = {"version": 1, "key": f"{DOMAIN}.sites", "data": {"sites": []}}
    backup = {"config": {"plaene": [{"id": "alt", "bild": "plan-00000000000000ee.jpg"}, None]}}
    hass_storage[STORE_V04] = {"version": 1, "minor_version": 1, "key": STORE_V04, "data": backup}
    await _setup(hass)
    image = _image(hass, "plan-00000000000000aa.png", age_hours=365 * 24)
    v04 = _image(hass, "plan-00000000000000ee.jpg", age_hours=365 * 24)
    client = await hass_ws_client(hass)

    async def save(plans: list[Any]) -> None:
        await client.send_json_auto_id({"type": "multisite_panel/plans/save", "config": {"plans": plans}})
        assert (await client.receive_json())["success"]

    await save([{"name": "Hof", "image": image.name}])
    await save([])
    assert image.exists() and v04.exists()
    await save([])  # auch die nächste Speicherung löscht es noch nicht
    assert image.exists()


async def test_plans_save_requires_admin(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator, hass_read_only_access_token: str
) -> None:
    await _setup(hass)
    client = await hass_ws_client(hass, hass_read_only_access_token)
    await client.send_json_auto_id({"type": "multisite_panel/plans/save", "config": {"plans": []}})
    result = await client.receive_json()
    assert result["error"]["code"] == "unauthorized"


async def test_diagnose_plans(hass: HomeAssistant, hass_ws_client: WebSocketGenerator) -> None:
    await _setup(hass)
    _image(hass, "plan-00000000000000aa.png")
    hass.states.async_set("light.hof", "on")
    client = await hass_ws_client(hass)
    plans = [
        {
            "id": "hof",
            "name": "Hof",
            "image": "plan-00000000000000aa.png",
            "markers": [
                {"entity_id": "light.hof", "x": 1, "y": 1},
                {"entity_id": "light.weg", "x": 120, "y": 1},
            ],
        },
        {"id": "keller", "name": "Keller", "site": "fehlt", "image": "plan-00000000000000ff.png"},
    ]
    await client.send_json_auto_id({"type": "multisite_panel/plans/save", "config": {"plans": plans}})
    assert (await client.receive_json())["success"]
    await client.send_json_auto_id({"type": "multisite_panel/diagnose"})
    issues = (await client.receive_json())["result"]["issues"]
    found = {(i["code"], i["path"]) for i in issues if i["path"].startswith("plans")}
    assert found == {
        ("marker_outside", "plans.plans[0].markers[1]"),
        ("plan_without_site", "plans.plans[0].site"),
        ("unknown_site", "plans.plans[1].site"),
        ("missing_image", "plans.plans[1].image"),
        ("unknown_entity", "plans.plans[0].markers[1].entity_id"),
    }


async def test_old_store_content_is_translated(hass: HomeAssistant, hass_storage: dict[str, Any]) -> None:
    """Frühere 1.0-Stände haben `plaene` aus 0.4 unverändert in den Store gelegt."""
    hass_storage[f"{DOMAIN}.sites"] = {
        "version": 1,
        "key": f"{DOMAIN}.sites",
        "data": {"sites": [{"id": "birkenweg", "name": "Birkenweg 7"}]},
    }
    old = [
        {
            "id": "areal",
            "name": "Areal",
            "standort": "birkenweg",
            "bild": "plan-0123456789abcdef.jpg",
            "breite": 1600,
            "hoehe": 900,
            "punkte": [{"entity": "light.hof", "x": 48.5, "y": 61.2}],
        }
    ]
    new = {
        "id": "neu",
        "name": "Neu",
        "site": "birkenweg",
        "image": "plan-0123456789abcdee.jpg",
        "markers": [],
    }
    hass_storage[STORE_PLANS] = {"version": 1, "key": STORE_PLANS, "data": {"plans": [*old, new]}}
    entry = await _setup(hass)
    kept, *translated = entry.runtime_data.plans  # Einträge im neuen Format bleiben unverändert
    assert kept == {**new, "floor": None, "width": None, "height": None}
    assert translated == [
        {
            "id": "areal",
            "name": "Areal",
            "site": "birkenweg",
            "floor": None,
            "image": "plan-0123456789abcdef.jpg",
            "width": 1600,
            "height": 900,
            "markers": [{"entity_id": "light.hof", "x": 48.5, "y": 61.2, "name": None, "icon": None}],
        }
    ]


async def test_export_import_plans(hass: HomeAssistant, hass_ws_client: WebSocketGenerator) -> None:
    entry = await _setup(hass)
    client = await hass_ws_client(hass)
    await client.send_json_auto_id(
        {"type": "multisite_panel/plans/save", "config": {"plans": [{"name": "Hof", "markers": []}]}}
    )
    assert (await client.receive_json())["success"]
    await client.send_json_auto_id({"type": "multisite_panel/export", "format": "json"})
    text = (await client.receive_json())["result"]["text"]
    await client.send_json_auto_id({"type": "multisite_panel/plans/save", "config": {"plans": []}})
    assert (await client.receive_json())["success"]
    await client.send_json_auto_id({"type": "multisite_panel/import", "text": text})
    assert (await client.receive_json())["success"]
    assert [p["id"] for p in entry.runtime_data.plans] == ["hof"]
