"""Auszug aus den HA-Registern im Format `Registry` des Rust-Kerns (docs/architektur.md 2.1)."""

from __future__ import annotations

from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers import area_registry as ar
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers import floor_registry as fr
from homeassistant.helpers import label_registry as lr


def registry_snapshot(hass: HomeAssistant) -> dict[str, Any]:
    devices = dr.async_get(hass)
    return {
        "entities": [
            {
                "entity_id": e.entity_id,
                "device_id": e.device_id,
                "area_id": e.area_id,
                "labels": sorted(e.labels),
                "hidden": e.hidden,
                "disabled": e.disabled,
                "entity_category": e.entity_category.value if e.entity_category else None,
                "name": e.name or e.original_name,
            }
            for e in er.async_get(hass).entities.values()
        ],
        "devices": [
            {
                "id": d.id,
                "area_id": d.area_id,
                "via_device_id": d.via_device_id,
                "parent_device_id": getattr(d, "parent_device_id", None),
                "name": d.name_by_user or d.name,
            }
            # Child Devices (ab 2026.11) stehen in einem eigenen Register
            for d in [*devices.devices, *getattr(devices, "child_devices", ())]
        ],
        "areas": [
            {
                "area_id": a.id,
                "name": a.name,
                "floor_id": a.floor_id,
                "labels": sorted(a.labels),
                "icon": a.icon,
            }
            for a in ar.async_get(hass).async_list_areas()
        ],
        "floors": [
            {"floor_id": f.floor_id, "name": f.name, "level": f.level, "icon": f.icon}
            for f in fr.async_get(hass).async_list_floors()
        ],
        "labels": [
            {"label_id": label.label_id, "name": label.name}
            for label in lr.async_get(hass).async_list_labels()
        ],
    }


async def async_registry_with_users(hass: HomeAssistant) -> dict[str, Any]:
    """Register plus aktive, echte Benutzer; nur `migrate_v04` braucht `users` (Benutzerfilter aus 0.4)."""
    users = [
        {"id": u.id, "name": u.name}
        for u in await hass.auth.async_get_users()
        if u.is_active and not u.system_generated
    ]
    return {**registry_snapshot(hass), "users": users}
