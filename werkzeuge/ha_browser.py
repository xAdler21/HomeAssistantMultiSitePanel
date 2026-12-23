# ruff: noqa: E501 (JavaScript in Texten)
"""Öffnet das per ha_probe.py gestartete HA im Browser (iPhone-Größe) und ruft alle Seiten auf (in GitHub Actions).

Meldet sich über das Onboarding an, legt erfundene Etagen, Bereiche, Lageplan, Schaltplan und Dashboard an.
Fehler: JS-Fehler der eigenen Dateien, Fehlerkarten, nicht geladene Karten, ein Schaltplan, der nicht schaltet.
Aufruf: python werkzeuge/ha_browser.py <Ordner für Bildschirmfotos>
"""

import json
from pathlib import Path
import secrets
import sys
from typing import Any
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from playwright.sync_api import Page, TimeoutError, sync_playwright

ROOT = Path(__file__).parents[1]
HA = "http://localhost:8123"
CLIENT = f"{HA}/"
DASHBOARD = "msp-probe"
HOME_BAR = 34  # Rand unten am iPhone

# In der Seite: Etagen, Bereiche und Entitäten anlegen, 0.4 importieren, Plan, Schaltplan und Dashboard speichern
PREPARE = """
async ([v04, dashboard]) => {
  const root = document.querySelector("home-assistant");
  const ws = (msg) =>
    root.hass.callWS(msg).catch((e) => {
      throw new Error(`${msg.type} ${JSON.stringify(msg).slice(0, 300)}: ${JSON.stringify(e)}`);
    });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const old = JSON.parse(v04);
  const areas = [];
  const area = async (name, floor_id) => {
    const known = Object.values(root.hass.areas).find((a) => a.name === name);
    const a = known ?? (await ws({ type: "config/area_registry/create", name }));
    if (floor_id) await ws({ type: "config/area_registry/update", area_id: a.area_id, floor_id });
    areas.push(a.area_id);
  };
  for (const site of old.standorte) {
    for (const floor of site.etagen ?? []) {
      const name = floor.id ?? floor;
      const f = await ws({ type: "config/floor_registry/create", name });
      await area(`${name} vorne`, f.floor_id);
      await area(`${name} hinten`, f.floor_id);
    }
    for (const name of site.bereiche ?? []) await area(name);
  }
  const entities = await ws({ type: "config/entity_registry/list" });
  const usable = entities.filter((e) => e.platform === "demo" && !e.disabled_by);
  for (const [i, e] of usable.entries()) {
    const area_id = areas[i % areas.length];
    // Entitäten ohne eigenen Namen bekommen ihren Bereich über das Gerät
    if (e.device_id) await ws({ type: "config/device_registry/update", device_id: e.device_id, area_id });
    else await ws({ type: "config/entity_registry/update", entity_id: e.entity_id, area_id });
  }
  const imported = await ws({ type: "multisite_panel/import", text: v04, source: "v04" });

  const canvas = Object.assign(document.createElement("canvas"), { width: 1200, height: 800 });
  const g = canvas.getContext("2d");
  g.fillStyle = "#8a8";
  g.fillRect(0, 0, 1200, 800);
  const blob = await new Promise((r) => canvas.toBlob(r, "image/png"));
  const upload = await root.hass.fetchWithAuth("/api/multisite_panel/image", {
    method: "POST", body: blob, headers: { "Content-Type": "image/png" },
  });
  const { file } = await upload.json();
  const light = usable.find((e) => e.entity_id.startsWith("light.")).entity_id;
  const marker = { entity_id: light, x: 40, y: 40, name: null, icon: null };
  const plan = { id: "hof", name: "Hof", site: old.standorte[0].id, floor: null, image: file, width: 1200, height: 800 };
  await ws({ type: "multisite_panel/plans/save", config: { plans: [{ ...plan, markers: [marker] }] } });

  await root.hass.callService("light", "turn_off", { entity_id: light });
  const node = (id, type, x, config) => ({ id, type, position: [x, 0], config });
  await ws({
    type: "multisite_panel/automaton/save",
    circuit: {
      id: "probe", name: "Probe", category: "light",
      nodes: [
        node("ein", "entity", 0, { entity_id: "input_boolean.probe", mode: "on_like" }),
        node("licht", "switch_out", 300, { target: { entity_id: [light] } }),
      ],
      edges: [{ id: "a", source: "ein", source_port: "out", target: "licht", target_port: "in" }],
    },
  });
  await root.hass.callService("input_boolean", "turn_on", { entity_id: "input_boolean.probe" });
  await sleep(2000);
  const switched = root.hass.states[light].state;

  await ws({ type: "lovelace/dashboards/create", url_path: dashboard, title: "Zuhause", mode: "storage" });
  await ws({ type: "lovelace/config/save", url_path: dashboard, config: { strategy: { type: "custom:multisite" } } });
  return { light, switched, entities: usable.length, issues: imported.issues };
}
"""

# Im Einrichtungs-Panel: einen Raum wählen und eine Lampe ohne eigenen Namen dorthin holen; Ergebnis: neuer Raum des Geräts
ASSIGN = """
async (panel) => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  panel.goto("assign");
  await wait(1000);
  const { hass } = panel;
  const light = Object.values(hass.entities).find((e) => e.entity_id.startsWith("light.") && e.device_id && !e.name && !e.hidden);
  if (!light) return "keine Lampe ohne eigenen Namen gefunden";
  const device = hass.devices[light.device_id];
  const target = Object.values(hass.areas).find((a) => a.area_id !== device.area_id);
  const room = [...panel.renderRoot.querySelectorAll(".choice")].find((b) => b.textContent.trim().startsWith(target.name));
  if (!room) return `${target.name} steht nicht zur Auswahl`;
  room.click();
  Object.assign(panel.assign, { open: false, q: light.entity_id });
  await wait(500);
  const name = device.name_by_user || device.name;
  const row = [...panel.renderRoot.querySelectorAll(".card.edit .row.entity")].find((r) => r.textContent.includes(name) && r.querySelector(".btn"));
  if (!row) return `${name} lässt sich nicht hinzufügen`;
  row.querySelector(".btn").click();
  await wait(2000);
  const now = panel.hass.devices[light.device_id].area_id;
  return now === target.area_id ? "" : `Raum ist ${now} statt ${target.area_id}`;
}
"""

# Zahl der brennenden Lampen
LIGHTS = """
() => Object.values(document.querySelector("home-assistant").hass.states)
  .filter((s) => s.entity_id.startsWith("light.") && s.state === "on").length
"""

# In der Seite: Standort umbenennen, wie von einem anderen Gerät aus; die offenen Karten müssen es mitbekommen
RENAME = """
async (name) => {
  const { hass } = document.querySelector("home-assistant");
  const { sites } = await new Promise((resolve) => {
    const unsub = hass.connection.subscribeMessage((payload) => {
      resolve(payload);
      unsub.then((u) => u());
    }, { type: "multisite_panel/config/subscribe" });
  });
  sites.sites[0].name = name;
  await hass.callWS({ type: "multisite_panel/sites/save", config: sites });
  await new Promise((r) => setTimeout(r, 1500));
}
"""

# Mit navbar-card in iPhone-Größe: Unterkante der Knöpfe, sichtbare Höhe der Kopfleiste, scrollbare Breite
LAYOUT = """
() => {
  const root = ["home-assistant-main", "ha-panel-lovelace", "hui-root"].reduce(
    (el, tag) => el.shadowRoot.querySelector(tag), document.querySelector("home-assistant"));
  const bottoms = [];
  let bar = 0;
  let energy = 0;
  const walk = (node) => {
    for (const el of node.querySelectorAll("*")) {
      if (el.localName.startsWith("multisite-energy-")) energy += el.getBoundingClientRect().height;
      if (el.localName === "navbar-card" && el.shadowRoot) {
        bar = Math.max(bar, el.shadowRoot.querySelector(".navbar-card")?.getBoundingClientRect().height ?? 0);
        for (const icon of el.shadowRoot.querySelectorAll("ha-icon")) bottoms.push(icon.getBoundingClientRect().bottom);
      }
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  };
  walk(document);
  const wide = root.shadowRoot.querySelector("hui-view-container");
  return {
    navbar: Math.max(0, ...bottoms),
    bar,
    energy,
    header: root.shadowRoot.querySelector(".header").getBoundingClientRect().height,
    toolbar: root.shadowRoot.querySelector(".toolbar").getBoundingClientRect().height,
    overflow: Math.max(wide.scrollWidth, document.documentElement.scrollWidth) - innerWidth,
  };
}
"""

# In der Seite: alle Elemente samt Shadow-DOM durchsehen
SCAN = """
() => {
  const bad = [];
  let own = 0;
  const views = [];
  const walk = (root) => {
    for (const el of root.querySelectorAll("*")) {
      const tag = el.localName;
      if (tag === "hui-error-card" || tag === "hui-error-badge" || tag === "hui-error-section")
        bad.push(`${tag}: ${JSON.stringify(el._config ?? {}).slice(0, 300)}`);
      if (tag.startsWith("multisite-")) {
        own++;
        if (!customElements.get(tag)) bad.push(`${tag}: nicht geladen`);
        const error = el.shadowRoot?.querySelector("ha-alert[alert-type=error], .msg.error");
        if (error) bad.push(`${tag}: ${error.textContent.trim().slice(0, 200)}`);
      }
      if (tag === "hui-root") views.push(...(el.lovelace?.config?.views ?? []).map((v) => v.path));
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  };
  walk(document);
  return { bad, own, views, width: document.documentElement.scrollWidth };
}
"""


def post(path: str, data: bytes, content_type: str, token: str = "") -> dict[str, Any]:
    headers = {"Content-Type": content_type}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    with urlopen(Request(HA + path, data, headers), timeout=30) as response:
        result: dict[str, Any] = json.load(response)
    return result


def login() -> dict[str, Any]:
    """Legt den ersten Benutzer an und beendet das Onboarding."""

    def step(name: str, data: dict[str, Any], token: str = "") -> dict[str, Any]:
        return post(f"/api/onboarding/{name}", json.dumps(data).encode(), "application/json", token)

    user = {"name": "Probe", "username": "probe", "password": secrets.token_urlsafe(), "language": "de"}
    code = step("users", {**user, "client_id": CLIENT})["auth_code"]
    form = {"grant_type": "authorization_code", "code": code, "client_id": CLIENT}
    tokens = post("/auth/token", urlencode(form).encode(), "application/x-www-form-urlencoded")
    access = tokens["access_token"]
    step("core_config", {}, access)
    step("analytics", {}, access)
    step("integration", {"client_id": CLIENT, "redirect_uri": CLIENT}, access)
    return {**tokens, "hassUrl": HA, "clientId": CLIENT, "expires": 4102444800000}


def check_navbar(page: Page, views: list[str], look: Any) -> list[str]:
    """navbar-card (liegt durch ha_probe.py in www) eintragen; alle Ansichten mit den Rändern eines iPhones ansehen."""
    problems: list[str] = []
    create = {"type": "lovelace/resources/create", "res_type": "module", "url": "/local/navbar-card.js"}
    page.evaluate("(msg) => document.querySelector('home-assistant').hass.callWS(msg)", create)
    cdp = page.context.new_cdp_session(page)
    cdp.send("Emulation.setSafeAreaInsetsOverride", {"insets": {"top": 59, "bottom": HOME_BAR}})
    height = page.viewport_size["height"]
    for view in views:
        page.goto(f"{HA}/{DASHBOARD}/{view}")
        page.wait_for_timeout(6000)
        look(f"navbar-{view}", False)
        found = page.evaluate(LAYOUT)
        print("  ", found)
        subview = page.locator("hui-root ha-icon-button-arrow-prev").count() > 0
        if not 0 < found["navbar"] <= height - HOME_BAR:
            problems.append(
                f"navbar-{view}: Navigationsleiste fehlt oder liegt unter dem Home-Strich: {found}"
            )
        if found["bar"] > 70:
            problems.append(f"navbar-{view}: Navigationsleiste zu hoch: {found}")
        if (found["toolbar"] > 0) != subview:
            problems.append(f"navbar-{view}: Kopfleiste falsch (Unteransicht: {subview}): {found}")
        if found["overflow"] > 0:
            problems.append(f"navbar-{view}: seitlich verschiebbar: {found}")
    return problems


def check_back(page: Page, look: Any) -> list[str]:
    """Am Handy vom Start in Standort und Etage und mit dem Pfeil der Kopfleiste denselben Weg zurück."""
    page.goto(f"{HA}/{DASHBOARD}/start")
    page.wait_for_timeout(6000)
    way = ["start"]
    try:
        for card in ("multisite-site-card", "multisite-floor-card"):
            page.locator(card).first.click(timeout=5000)
            page.wait_for_timeout(2500)
            way.append(page.url.rsplit("/", 1)[-1])
        look("zurueck-etage", False)
        while len(way) > 1:
            way.pop()
            page.locator("hui-root ha-icon-button-arrow-prev").click(timeout=5000)
            page.wait_for_timeout(2500)
            if not page.url.endswith(f"/{way[-1]}"):
                return [f"Zurück führt zu {page.url} statt {way[-1]}"]
    except TimeoutError as err:
        return [f"Zurück am Handy ({page.url}): {err}"[:400]]
    return []


def check_phone(page: Page, look: Any) -> list[str]:
    """Handy-Vorschau am PC (neben der Seitenleiste bleiben 1024 px): Dashboard samt ungespeichertem Namen."""
    small = page.viewport_size
    page.set_viewport_size({"width": 1280, "height": 720})
    page.goto(f"{HA}/multisite")
    frame = page.frame_locator("multisite-phone iframe")
    problems = []
    try:
        frame.locator("hui-root").first.wait_for(state="attached", timeout=30000)
        page.wait_for_timeout(5000)
        page.locator("multisite-setup-panel").evaluate(
            "(p) => p.edit({ ...p.draft, sites: p.draft.sites.map((s, k) => (k ? s : { ...s, name: 'Nur Entwurf' })) })"
        )
        # der Standort steht nicht in der Leiste: Unteransicht, sein Name in der Kopfleiste
        frame.locator("hui-root .main-title", has_text="Nur Entwurf").first.wait_for(timeout=10000)
        # neuer, noch nicht gespeicherter Standort: das Handy muss zu ihm wechseln
        page.locator("multisite-setup-panel").evaluate(
            """(p) => {
              const { sites } = p.draft;
              p.edit({ ...p.draft, sites: [...sites, { ...sites[0], id: "neu", name: "Ganz neu", floors: [], areas: [] }] });
              p.site = sites.length;
            }"""
        )
        page.wait_for_timeout(4000)
        shown = frame.locator("hui-root").evaluate(
            "(r) => r.lovelace.config.views[r.shadowRoot.querySelector('hui-view').index].path"
        )
        if shown != "neu":
            problems.append(f"Handy-Vorschau zeigt {shown} statt des neuen Standorts")
    except TimeoutError as err:
        problems.append(f"Handy-Vorschau: {err}"[:400])
    page.wait_for_timeout(1000)
    look("einrichtung-handy")
    icon = page.locator("multisite-icon-picker input").first
    icon.click()
    page.wait_for_timeout(1000)
    before = icon.input_value()
    icon.press("Enter")
    if icon.input_value() != before:
        problems.append(f"Symbolauswahl: Enter ohne Eingabe ändert {before} in {icon.input_value()}")
    icon.fill("garage")
    if not page.locator("multisite-icon-picker").get_by_text("mdi:garage-open", exact=True).count():
        page.wait_for_timeout(3000)
    if not page.locator("multisite-icon-picker").get_by_text("mdi:garage-open", exact=True).count():
        problems.append("Symbolauswahl findet mdi:garage-open nicht")
    look("einrichtung-symbol")
    # schmales Fenster: das Handy klappt über den Knopf auf
    page.set_viewport_size({"width": 1000, "height": 720})
    page.wait_for_timeout(1000)
    try:
        page.locator("multisite-setup-panel").get_by_role("button", name="Handy-Vorschau").click(timeout=5000)
        frame.locator("hui-root").first.wait_for(state="attached", timeout=30000)
        page.wait_for_timeout(5000)
    except TimeoutError as err:
        problems.append(f"Handy-Vorschau im schmalen Fenster: {err}"[:400])
    look("einrichtung-handy-schmal")
    page.on("dialog", lambda d: d.accept())  # „Ungespeicherte Änderungen“ beim Verlassen
    page.set_viewport_size(small)
    return problems


def check_dashboards(page: Page, look: Any) -> list[str]:
    """Zweites Dashboard in der Einrichtung anlegen: HA bekommt den Eintrag, Handy und PC zeigen Verschiedenes."""
    small = page.viewport_size
    problems = []
    page.set_viewport_size({"width": 1280, "height": 800})
    page.goto(f"{HA}/multisite")
    panel = page.locator("multisite-setup-panel")
    panel.get_by_role("button", name="Dashboards").click()
    row = panel.locator(".create").first
    row.locator("input").fill("Zweites Haus")
    row.get_by_role("button").click()
    panel.evaluate("""(p) => {
      const [first, d] = p.draft.dashboards;
      const phone = { ...d.phone, pages: ["alle-lichter", "strom"] };
      const start = ["greeting", "outdoor", "panic", "all_off", "sites"];
      const desktop = { ...d.desktop, pages: ["orte", "start"], start, bar: false };
      p.edit({ ...p.draft, dashboards: [first, { ...d, phone, desktop }] });
    }""")
    look("einrichtung-dashboards-neu")
    panel.get_by_role("button", name="Speichern").click()
    try:
        panel.get_by_text("/multisite-zweites-haus", exact=True).wait_for(timeout=15000)
    except TimeoutError as err:
        problems.append(f"Dashboard nicht in Home Assistant angelegt: {err}"[:400])
    look("einrichtung-dashboards")
    # Vorschau auf der Energie-Seite: schiebt den Inhalt zur Seite, statt ihn zu überdecken
    panel.get_by_role("button", name="Energie").click()
    panel.get_by_role("button", name="Handy-Vorschau").click()
    page.wait_for_timeout(1500)
    gap = panel.evaluate("""(p) => {
      const box = (tag) => p.renderRoot.querySelector(tag).getBoundingClientRect();
      return [box("aside").width, box("aside").left - box("main").right];
    }""")
    if gap[0] < 200 or gap[1] < -1:
        problems.append(f"Handy-Vorschau überdeckt die Energie-Seite: {gap}")
    rail = panel.evaluate("""(p) => {
      const nav = p.renderRoot.querySelector("nav");
      return [nav.scrollLeft, nav.querySelector(".active").offsetWidth - nav.clientWidth];
    }""")
    if rail != [0, 0]:
        problems.append(f"Schmales Menü der Einrichtung ist verschoben oder abgeschnitten: {rail}")
    look("einrichtung-energie-handy")
    page.goto(f"{HA}/multisite-zweites-haus")
    page.wait_for_timeout(6000)
    look("zweites-pc")
    if not page.url.endswith("/orte"):
        problems.append(f"PC-Version öffnet {page.url} statt orte")
    # Knöpfe der Startseite: „Panik“ (halten) macht Licht an, „Alles aus“ wieder aus
    page.goto(f"{HA}/multisite-zweites-haus/start")
    page.wait_for_timeout(6000)
    buttons = page.locator("multisite-action-card")
    lit = []
    for button, held in ((buttons.last, 0), (buttons.first, 100), (buttons.first, 2500), (buttons.last, 0)):
        button.click(delay=held)
        page.wait_for_timeout(2500)
        lit.append(page.evaluate(LIGHTS))
        look(f"knoepfe-{len(lit)}")
    if not lit[0] == lit[1] < lit[2] > lit[3]:
        problems.append(
            f"Knöpfe der Startseite: Lampen an nach Alles aus, Antippen, Halten, Alles aus: {lit}"
        )
    page.goto(f"{HA}/multisite-zweites-haus")
    page.wait_for_timeout(6000)
    # schmaler ziehen: ohne Neuladen kommt die Handy-Version
    page.set_viewport_size(small)
    page.wait_for_timeout(5000)
    if not page.evaluate(LAYOUT)["bar"]:
        problems.append("Nach dem Verkleinern fehlt die Leiste der Handy-Version")
    # HA behält beim Neuerzeugen die Nummer des Views; gezeigt werden muss trotzdem die Seite aus der Adresse
    view = page.evaluate("""() => {
      let node = document.querySelector("home-assistant");
      for (const tag of ["home-assistant-main", "ha-panel-lovelace", "hui-root"]) node = node.shadowRoot.querySelector(tag);
      return node.lovelace.config.views[node.shadowRoot.querySelector("hui-view").index].path;
    }""")
    if view != "orte":
        problems.append(f"Nach dem Verkleinern steht {view} statt orte da")
    page.goto(f"{HA}/multisite-zweites-haus")
    page.wait_for_timeout(6000)
    look("zweites-handy")
    if not page.url.endswith("/alle-lichter"):
        problems.append(f"Handy-Version öffnet {page.url} statt alle-lichter")
    return problems


def run(page: Page, shots: Path) -> list[str]:
    problems: list[str] = []
    page.on("pageerror", lambda e: problems.append(f"JS-Fehler auf {page.url}: {e} {e.stack or ''}"[:900]))

    def console(message: Any) -> None:
        if message.type == "error":
            print("Konsole:", page.url, message.text[:400], message.location.get("url"))
            # HA antwortet nach dem Neustart schon, die Integration lädt noch; die Seite erholt sich (unten geprüft)
            starting = "unknown_command" in message.text or "not_loaded" in message.text
            ours = "multisite" in message.text + str(message.location.get("url"))
            if ours and not starting:
                problems.append(f"Konsole auf {page.url}: {message.text[:400]}")

    page.on("console", console)
    # Abgelehnte Promises mit einfachem Objekt meldet pageerror nur als „Object“: Inhalt in die Konsole schreiben
    page.add_init_script("""addEventListener("unhandledrejection", ({ reason }) => {
      if (!(reason instanceof Error)) console.error("Abgelehnt:", JSON.stringify(reason));
    })""")

    def visit(path: str, name: str, own: bool = True) -> dict[str, Any]:
        page.goto(HA + path)
        page.wait_for_timeout(5000)
        return look(name, own)

    def look(name: str, own: bool = True) -> dict[str, Any]:
        page.screenshot(path=shots / f"{name}.png")
        found: dict[str, Any] = page.evaluate(SCAN)
        print(name, "eigene Elemente:", found["own"], "Breite:", found["width"])
        problems.extend(f"{name}: {b}" for b in found["bad"])
        if own and not found["own"]:
            problems.append(f"{name}: keine eigenen Elemente")
        if found["width"] > page.viewport_size["width"]:
            problems.append(f"{name}: Seite ist {found['width']} px breit")
        return found

    page.goto(HA)
    page.wait_for_function("document.querySelector('home-assistant')?.hass?.states", timeout=60000)
    v04 = (ROOT / "rust/sites/tests/fixtures/v04_beispiel.json").read_text(encoding="utf-8")
    prepared = page.evaluate(PREPARE, [v04, DASHBOARD])
    print("Vorbereitet:", json.dumps(prepared, ensure_ascii=False))
    if prepared["switched"] != "on":
        problems.append(f"Schaltplan hat {prepared['light']} nicht eingeschaltet")

    views = visit(f"/{DASHBOARD}/start", "dashboard-start")["views"]
    print("Ansichten:", views)
    if len(views) < 5:
        problems.append(f"Dashboard hat nur die Ansichten {views}")
    for view in views[1:]:
        visit(f"/{DASHBOARD}/{view}", f"dashboard-{view}", own=False)

    visit("/multisite", "einrichtung")
    sections = page.locator('multisite-setup-panel select[aria-label="Bereich"]')
    for section in sections.locator("option").evaluate_all("(os) => os.map((o) => o.value)"):
        sections.select_option(section)
        page.wait_for_timeout(1500)
        look(f"einrichtung-{section}")
        if section == "energy" and not page.locator("multisite-energy-board .react-flow__node").count():
            problems.append("Energie: Whiteboard zeigt keine Knoten")

    panel = page.locator("multisite-setup-panel")
    if problem := panel.evaluate(ASSIGN):
        problems.append(f"Raum zuordnen: {problem}")
    look("raum-zugeordnet")

    problems += check_navbar(page, views, look)
    problems += check_back(page, look)
    problems += check_dashboards(page, look)
    problems += check_phone(page, look)

    # Offenes Dashboard: Neuladen der Integration und Neustart von HA
    visit(f"/{DASHBOARD}/orte", "vor-neuladen")
    hass = "document.querySelector('home-assistant').hass"
    page.evaluate(f"{hass}.callApi('POST', 'config/config_entries/entry/probe/reload')")
    page.wait_for_timeout(3000)
    page.evaluate(RENAME, "Nach Neuladen")
    look("nach-neuladen")
    if not page.locator("multisite-site-card").get_by_text("Nach Neuladen").count():
        problems.append("Nach dem Neuladen der Integration bleibt das offene Dashboard auf altem Stand")

    page.evaluate(f"void {hass}.callService('homeassistant', 'restart').catch(() => undefined)")
    page.wait_for_function(f"!{hass}.connected", timeout=60000)
    page.wait_for_function(f"{hass}.connected", timeout=180000)
    page.wait_for_timeout(20000)
    page.evaluate(RENAME, "Nach Neustart")
    look("nach-neustart")
    if not page.locator("multisite-site-card").get_by_text("Nach Neustart").count():
        problems.append("Nach dem Neustart von HA bleibt das offene Dashboard auf altem Stand")

    visit("/automaton", "automaton")
    page.locator("multisite-automaton-panel").get_by_text("Probe", exact=True).first.click()
    page.wait_for_timeout(4000)
    look("automaton-schaltplan")
    return problems


def main(folder: str) -> None:
    shots = Path(folder)
    shots.mkdir(parents=True, exist_ok=True)
    tokens = login()
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        context = browser.new_context(
            viewport={"width": 390, "height": 844}, device_scale_factor=2, has_touch=True, locale="de-DE"
        )
        script = f"localStorage.setItem('hassTokens', {json.dumps(json.dumps(tokens))})"
        context.add_init_script(script)
        page = context.new_page()
        try:
            problems = run(page, shots)
        except Exception:
            page.screenshot(path=shots / "abbruch.png")
            raise
        browser.close()
    print("\n".join(problems) or "OK: keine Fehler im Browser")
    sys.exit(bool(problems))


if __name__ == "__main__":
    main(sys.argv[1])
