"""Logbuch: Aktionen des Automaton erscheinen als „ausgelöst durch <Schaltplan>“."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from homeassistant.components.logbook import (
    LOGBOOK_ENTRY_ENTITY_ID,
    LOGBOOK_ENTRY_MESSAGE,
    LOGBOOK_ENTRY_NAME,
    LazyEventPartialState,
)
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import entity_registry as er

from .automaton import EVENT_AUTOMATON
from .const import DOMAIN


@callback
def async_describe_events(
    hass: HomeAssistant,
    async_describe_event: Callable[[str, str, Callable[[LazyEventPartialState], dict[str, Any]]], None],
) -> None:
    @callback
    def describe(event: LazyEventPartialState) -> dict[str, Any]:
        data = event.data
        entity_id = er.async_get(hass).async_get_entity_id("switch", DOMAIN, f"automaton_{data['circuit']}")
        return {
            LOGBOOK_ENTRY_NAME: f"Automaton {data.get('name') or data['circuit']}",
            LOGBOOK_ENTRY_MESSAGE: "triggered",
            LOGBOOK_ENTRY_ENTITY_ID: entity_id,
        }

    async_describe_event(DOMAIN, EVENT_AUTOMATON, describe)
