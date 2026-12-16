"""Gemeinsame Fixtures: die Integration hängt vom Recorder ab, also immer mit Test-Recorder."""

import pytest


@pytest.fixture(autouse=True)
def _recorder(recorder_mock: object) -> None:
    """Startet den Recorder (SQLite im Speicher) vor jeder Integration."""
