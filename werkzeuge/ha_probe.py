"""Startet das fertige Paket im echten HA-Container, prüft Start und Übernahme aus 0.4 (in GitHub Actions).

Aufruf: python werkzeuge/ha_probe.py <entpacktes Paket> <HA-Image>
"""

import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
from urllib.request import urlopen

ROOT = Path(__file__).parents[1]
URL = "http://localhost:8123/multisite_panel/dist/"
# www, demo und input_boolean braucht ha_browser.py
NAVBAR = "https://github.com/joseluis9595/lovelace-navbar-card/releases/download/v1.8.0/navbar-card.js"
YAML = """
frontend:
config:
demo:
input_boolean:
  probe:
logger:
  default: warning
  logs:
    custom_components.multisite_panel: debug
"""
STAMP = "2026-01-01T00:00:00+00:00"
ENTRY = {
    "created_at": STAMP,
    "modified_at": STAMP,
    "data": {},
    "options": {},
    "discovery_keys": {},
    "disabled_by": None,
    "domain": "multisite_panel",
    "entry_id": "probe",
    "minor_version": 1,
    "version": 1,
    "pref_disable_new_entities": False,
    "pref_disable_polling": False,
    "source": "user",
    "subentries": [],
    "title": "Multi-Site Panel",
    "unique_id": None,
}


def store(config: Path, key: str, minor: int, data: object) -> None:
    content = {"version": 1, "minor_version": minor, "key": key, "data": data}
    (config / ".storage" / key).write_text(json.dumps(content), encoding="utf-8")


def reachable(name: str) -> bool:
    try:
        with urlopen(URL + name, timeout=5) as response:
            return response.status == 200
    except OSError:
        return False


def docker(*args: str) -> str:
    result = subprocess.run(["docker", *args], check=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    return result.stdout.decode()


def main(package: str, image: str) -> None:
    config = Path(tempfile.mkdtemp())
    (config / ".storage").mkdir()
    (config / "www").mkdir()
    with urlopen(NAVBAR, timeout=60) as response:
        (config / "www" / "navbar-card.js").write_bytes(response.read())
    shutil.copytree(package, config / "custom_components" / "multisite_panel")
    (config / "configuration.yaml").write_text(YAML, encoding="utf-8")
    store(config, "core.config_entries", 5, {"entries": [ENTRY]})
    old = json.loads((ROOT / "rust/sites/tests/fixtures/v04_beispiel.json").read_text(encoding="utf-8"))
    store(config, "multisite_panel.config", 1, {"config": old})

    docker("run", "-d", "--name", "ha", "-p", "8123:8123", "-v", f"{config}:/config", image)
    try:
        for start in ("erster Start mit Übernahme", "Neustart"):
            deadline = time.monotonic() + 180
            while not reachable("multisite.js") and time.monotonic() < deadline:
                time.sleep(2)
            time.sleep(10)  # Rest des Starts abwarten, damit späte Fehler im Protokoll stehen
            missing = [n for n in ("multisite.js", "setup.js", "automaton.js") if not reachable(n)]
            assert not missing, f"{start}: nicht ausgeliefert: {missing}"
            print("OK:", start)
            if start != "Neustart":
                docker("restart", "ha")
        # Dateien gehören root, darum im Container lesen
        sites = json.loads(docker("exec", "ha", "cat", "/config/.storage/multisite_panel.sites"))
        names = [s["name"] for s in sites["data"]["sites"]]
        assert names == [s["name"] for s in old["standorte"]], names
        print("OK: übernommen", names)
    finally:
        print(docker("exec", "ha", "ls", "-la", "/config", "/config/.storage"))
        log = docker("logs", "ha")
        print(log)
    bad = [line for line in log.splitlines() if "ERROR" in line and "multisite" in line.lower()]
    assert "Traceback" not in log and not bad, "Fehler im Protokoll"


if __name__ == "__main__":
    main(*sys.argv[1:])
