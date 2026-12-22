"""Konstanten des Multi-Site Panels."""

DOMAIN = "multisite_panel"

# Stores in .storage (alle Version 1; Änderungen am Schema → Version erhöhen + Migration in store.py)
STORE_VERSION = 1
STORE_SITES = f"{DOMAIN}.sites"
STORE_ENERGY = f"{DOMAIN}.energy"
STORE_AUTOMATON = f"{DOMAIN}.automaton"
STORE_AUTOMATON_STATE = f"{DOMAIN}.automaton_state"
STORE_PLANS = f"{DOMAIN}.plans"
# Konfiguration der Version 0.4 (wird beim ersten Start übernommen und bleibt als Sicherung liegen)
STORE_V04 = f"{DOMAIN}.config"

# Frontend: gebaute Dateien unter frontend/dist, ausgeliefert unter dieser Adresse
STATIC_URL = "/multisite_panel/dist"
SETUP_PANEL_URL = "multisite"
SETUP_PANEL_ELEMENT = "multisite-setup-panel"
SETUP_PANEL_TITLE = "Multi-Site"
SETUP_PANEL_ICON = "mdi:map-marker-multiple"
AUTOMATON_PANEL_URL = "automaton"
AUTOMATON_PANEL_ELEMENT = "multisite-automaton-panel"
AUTOMATON_PANEL_TITLE = "Automaton"
AUTOMATON_PANEL_ICON = "mdi:gate-and"

# Labels, die die Integration an die Bereiche eines Standorts setzt: standort_<id>
SITE_LABEL_PREFIX = "standort_"

SIGNAL_CONFIG_UPDATED = f"{DOMAIN}_config_updated"

# Lagepläne: Bilder (roh hochgeladen, Name aus sha256) in <config>/multisite_panel
IMAGE_DIR = DOMAIN
IMAGE_URL = "/api/multisite_panel/image"
IMAGE_TYPES = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}
IMAGE_MAX_BYTES = 40 * 1024 * 1024
# Ungenutzte Bilder bleiben so lange liegen (Entwurf im Browser, Rückgängig nach dem Speichern, alter Export)
IMAGE_KEEP_SECONDS = 30 * 24 * 3600
