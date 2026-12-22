"""Lagepläne: Bilder hochladen und ausliefern, Pläne speichern, ungenutzte Bilder aufräumen, Diagnose."""

from __future__ import annotations

import hashlib
from http import HTTPStatus
import os
from pathlib import Path
import re
from tempfile import NamedTemporaryFile
import time
from typing import Any

from aiohttp import web
from homeassistant.components.http import HomeAssistantView, require_admin
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.http import KEY_HASS

from .const import (
    IMAGE_DIR,
    IMAGE_KEEP_SECONDS,
    IMAGE_MAX_BYTES,
    IMAGE_TYPES,
    IMAGE_URL,
    SIGNAL_CONFIG_UPDATED,
)
from .data import MultisiteData
from .store import async_v04_images, normalize_plans

# wie `is_image_name` im Rust-Kern; schließt Pfade aus
IMAGE_NAME = re.compile(r"plan-[0-9a-f]{16}\.(jpg|png|webp)")
CHUNK = 1 << 16


def image_dir(hass: HomeAssistant) -> Path:
    return Path(hass.config.path(IMAGE_DIR))


@callback
def async_register_image_views(hass: HomeAssistant) -> None:
    """Einmal pro HA-Start (Routen lassen sich nicht doppelt anmelden)."""
    hass.http.register_view(ImageUploadView())
    hass.http.register_view(ImageView())


class ImageUploadView(HomeAssistantView):
    """Bild für einen Lageplan, roh im Body (nur Admins). Antwort `{"file", "bytes"}`."""

    url = IMAGE_URL
    name = "api:multisite_panel:image:upload"

    @require_admin
    async def post(self, request: web.Request) -> web.Response:
        ext = IMAGE_TYPES.get(request.content_type)
        if ext is None:
            return self.json_message(
                "Nur JPG, PNG oder WebP.", HTTPStatus.UNSUPPORTED_MEDIA_TYPE, "unsupported_type"
            )
        too_large = self.json_message(
            "Das Bild ist größer als 40 MB.", HTTPStatus.REQUEST_ENTITY_TOO_LARGE, "too_large"
        )
        if (request.content_length or 0) > IMAGE_MAX_BYTES:
            return too_large
        # gestreamt und schon beim Lesen begrenzt; die Grenze des Servers (16 MB) gilt nur für read()
        content = bytearray()
        async for chunk in request.content.iter_chunked(CHUNK):
            content.extend(chunk)
            if len(content) > IMAGE_MAX_BYTES:
                return too_large
        if not content:
            return self.json_message("Leere Datei.", HTTPStatus.BAD_REQUEST, "empty")
        file = f"plan-{hashlib.sha256(content).hexdigest()[:16]}.{ext}"
        hass = request.app[KEY_HASS]
        await hass.async_add_executor_job(_write, image_dir(hass) / file, bytes(content))
        return self.json({"file": file, "bytes": len(content)})


class ImageView(HomeAssistantView):
    """Liefert ein Bild an angemeldete Benutzer (die Karte holt es mit Anmeldung, nicht über sign_path)."""

    url = IMAGE_URL + "/{file}"
    name = "api:multisite_panel:image"

    async def get(self, request: web.Request, file: str) -> web.StreamResponse:
        hass = request.app[KEY_HASS]
        path = image_dir(hass) / file
        if not IMAGE_NAME.fullmatch(file) or not await hass.async_add_executor_job(path.is_file):
            return web.Response(status=HTTPStatus.NOT_FOUND)
        # Der Name enthält den Inhalt als Prüfsumme, die Datei ändert sich also nie
        return web.FileResponse(path, headers={"Cache-Control": "private, max-age=31536000, immutable"})


def _write(path: Path, content: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    # Erst vollständig daneben schreiben: der Browser merkt sich ein halb gelesenes Bild sonst ein Jahr lang
    with NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        try:
            tmp.write(content)
            tmp.close()
            os.replace(tmp.name, path)
        except OSError:
            tmp.close()
            Path(tmp.name).unlink(missing_ok=True)
            raise


async def async_save_plans(hass: HomeAssistant, data: MultisiteData, plans: Any) -> list[Any]:
    """Prüft (Rust), speichert, meldet die Änderung und räumt Bilder auf. CoreError bei Fehlern."""
    normalized = normalize_plans(data.core, plans, data.sites)
    before = {p["image"] for p in data.plans if p.get("image")}
    await data.stores.plans.async_save({"plans": normalized})
    data.plans = normalized
    async_dispatcher_send(hass, SIGNAL_CONFIG_UPDATED, data)
    used = {p["image"] for p in normalized if p.get("image")}
    used |= {s["image"] for s in data.sites.get("sites", []) if s.get("image")}
    used |= await async_v04_images(hass)
    await hass.async_add_executor_job(_cleanup_images, image_dir(hass), used, before - used)
    return normalized


def _cleanup_images(folder: Path, used: set[str], released: set[str]) -> None:
    """Löscht Bilder, die seit IMAGE_KEEP_SECONDS nichts nutzt; für gerade entfernte beginnt die Frist."""
    if not folder.is_dir():
        return
    for name in released:
        if (folder / name).is_file():
            os.utime(folder / name)
    limit = time.time() - IMAGE_KEEP_SECONDS
    for path in folder.iterdir():
        if IMAGE_NAME.fullmatch(path.name) and path.name not in used and path.stat().st_mtime < limit:
            path.unlink(missing_ok=True)


async def async_plan_issues(hass: HomeAssistant, data: MultisiteData) -> list[dict[str, Any]]:
    """Hinweise, die nur HA kennt: fehlende Bilddatei, Punkt mit unbekannter Entität."""
    folder = image_dir(hass)
    images = {p["image"] for p in data.plans if p.get("image")}
    missing = await hass.async_add_executor_job(lambda: {i for i in images if not (folder / i).is_file()})
    known = set(hass.states.async_entity_ids())
    issues: list[dict[str, Any]] = []
    for i, plan in enumerate(data.plans):
        if plan.get("image") in missing:
            issues.append(
                _warning("missing_image", f"plans[{i}].image", f"Bilddatei {plan['image']} fehlt", plan["id"])
            )
        for k, marker in enumerate(plan.get("markers", [])):
            if marker["entity_id"] not in known:
                path = f"plans[{i}].markers[{k}].entity_id"
                message = f"Entität {marker['entity_id']} gibt es nicht"
                issues.append(_warning("unknown_entity", path, message, plan["id"]))
    return issues


def _warning(code: str, path: str, message: str, node: str) -> dict[str, Any]:
    return {"level": "warning", "code": code, "path": path, "message": message, "node": node}
