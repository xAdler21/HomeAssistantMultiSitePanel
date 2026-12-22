"""Standorte speichern und die Labels standort_<id> an den Bereichen abgleichen."""

from __future__ import annotations

import logging
from typing import Any

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import area_registry as ar
from homeassistant.helpers import label_registry as lr
from homeassistant.helpers.dispatcher import async_dispatcher_send

from .const import SIGNAL_CONFIG_UPDATED, SITE_LABEL_PREFIX
from .corecall import call
from .data import MultisiteData
from .registry import registry_snapshot

_LOGGER = logging.getLogger(__name__)

# Daran erkennt die Integration ihre Labels; „Standort Nord“ von Hand angelegt hat auch die ID standort_nord
MANAGED = "Vom Multi-Site Panel verwaltet"


async def async_save_sites(
    hass: HomeAssistant, data: MultisiteData, config: dict[str, Any]
) -> dict[str, Any]:
    """Prüft (Rust), speichert, gleicht Labels ab und meldet die Änderung. CoreError bei Fehlern."""
    normalized: dict[str, Any] = call(data.core.sites_normalize, config)
    await data.stores.sites.async_save(normalized)
    data.sites = normalized
    async_sync_site_labels(hass, data)
    async_dispatcher_send(hass, SIGNAL_CONFIG_UPDATED, data)
    return normalized


@callback
def async_sync_site_labels(hass: HomeAssistant, data: MultisiteData) -> None:
    """Setzt standort_<id> an alle Bereiche jedes Standorts und entfernt veraltete.

    Selbst angelegte Labels mit dem Präfix standort_ bleiben unberührt. Ändert nur, was abweicht;
    dadurch endet auch der Kreislauf über das Ereignis „Bereich geändert“.
    """
    resolved: dict[str, Any] = call(data.core.sites_resolve, data.sites, registry_snapshot(hass))
    labels = lr.async_get(hass)
    areas = ar.async_get(hass)
    wanted: dict[str, set[str]] = {}
    ours = {
        label.label_id
        for label in labels.async_list_labels()
        if label.label_id.startswith(SITE_LABEL_PREFIX) and label.description == MANAGED
    }
    current_sites: set[str] = set()
    for site in data.sites.get("sites", []):
        label_id = f"{SITE_LABEL_PREFIX}{site['id']}"
        ours.add(label_id)
        current_sites.add(label_id)
        _ensure_label(labels, label_id, site)
        for area_id in resolved.get(site["id"], {}).get("areas", []):
            wanted.setdefault(area_id, set()).add(label_id)
    for area in areas.async_list_areas():
        current = area.labels & ours
        target = wanted.get(area.id, set())
        if current != target:
            areas.async_update(area.id, labels=(set(area.labels) - current) | target)
    for label_id in ours - current_sites:
        # Das Ändern eines Bereichs startet den Abgleich über das Ereignis sofort noch einmal, der löscht mit
        if labels.async_get_label(label_id):
            labels.async_delete(label_id)


def _ensure_label(labels: lr.LabelRegistry, label_id: str, site: dict[str, Any]) -> None:
    if labels.async_get_label(label_id) is None:
        # Die ID entsteht aus dem Namen; standort_<id> bleibt dabei unverändert
        created = labels.async_create(label_id, description=MANAGED)
        if created.label_id != label_id:
            _LOGGER.warning("Label %s angelegt als %s", label_id, created.label_id)
            return
    label = labels.async_get_label(label_id)
    name = f"Standort {site['name']}"
    icon = site.get("icon")
    if label is not None and (label.name, label.icon) != (name, icon):
        try:
            labels.async_update(label_id, name=name, icon=icon)
        except ValueError:
            _LOGGER.warning("Label-Name %s ist schon vergeben", name)
