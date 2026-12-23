"""Einrichten, Panels und Entladen."""

from homeassistant.components.frontend import DATA_EXTRA_MODULE_URL, DATA_PANELS
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant
from pytest_homeassistant.common import MockConfigEntry

from custom_components.multisite_panel.const import DOMAIN


async def test_setup_and_unload(hass: HomeAssistant) -> None:
    entry = MockConfigEntry(domain=DOMAIN)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.LOADED
    assert entry.runtime_data.core.__version__ == "1.1.0"
    panels = hass.data[DATA_PANELS]
    assert panels["multisite"].require_admin
    assert panels["automaton"].require_admin
    assert any(
        "/multisite_panel/dist/multisite.js?v=" in url for url in hass.data[DATA_EXTRA_MODULE_URL].urls
    )

    assert await hass.config_entries.async_unload(entry.entry_id)
    assert entry.state is ConfigEntryState.NOT_LOADED
    assert "multisite" not in hass.data[DATA_PANELS]
    assert not any("multisite" in url for url in hass.data[DATA_EXTRA_MODULE_URL].urls)
