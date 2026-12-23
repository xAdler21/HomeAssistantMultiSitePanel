// Erfundene Demodaten für die lokale Vorschau (Adressen, Namen und Geräte sind ausgedacht).
import type { EnergyConfig, Site, SitesConfig } from "../src/shared/types.ts";
import type { Plan, PlanMarker } from "../src/shared/ws.ts";

export interface FloorEntry { floor_id: string; name: string; level: number | null; icon: string | null; aliases: string[] }
export interface AreaEntry { area_id: string; name: string; floor_id: string | null; icon: string | null; labels: string[]; aliases: string[] }
export interface LabelEntry { label_id: string; name: string; icon: string | null; color: string | null; description: string | null }
export interface DeviceEntry {
  id: string;
  name: string;
  name_by_user: string | null;
  area_id: string | null;
  via_device_id: string | null;
  parent_device_id: string | null;
  manufacturer: string | null;
  model: string | null;
  labels: string[];
}
/** Eintrag im Entitätsregister (mit disabled; hass.entities enthält wie in HA nur aktive). */
export interface EntityEntry {
  entity_id: string;
  name: string | null;
  device_id: string | null;
  area_id: string | null;
  labels: string[];
  hidden: boolean;
  disabled: boolean;
  entity_category: "config" | "diagnostic" | null;
  platform: string;
}
/** Registry im Format des Rust-Kerns (docs/architektur.md 2.1), erweitert um die Felder aus HA. */
export interface Registry {
  floors: FloorEntry[];
  areas: AreaEntry[];
  labels: LabelEntry[];
  devices: DeviceEntry[];
  entities: EntityEntry[];
}

const floor = (floor_id: string, name: string, level: number, icon: string | null = null): FloorEntry => ({ floor_id, name, level, icon, aliases: [] });
const area = (area_id: string, name: string, floor_id: string | null, icon: string | null = null): AreaEntry => ({ area_id, name, floor_id, icon, labels: [], aliases: [] });
const device = (id: string, name: string, area_id: string | null, more: Partial<DeviceEntry> = {}): DeviceEntry => ({
  id, name, name_by_user: null, area_id, via_device_id: null, parent_device_id: null, manufacturer: "Demo", model: null, labels: [], ...more,
});

export const floors: FloorEntry[] = [
  floor("werkstatt", "Werkstatt", 0, "mdi:hammer-wrench"),
  floor("buero", "Büro", 0, "mdi:desk"),
  floor("halle", "Neue Halle", 0, "mdi:warehouse"),
  floor("keller", "Keller", -1),
  floor("eg", "Erdgeschoss", 0),
  floor("og", "1. Stock", 1),
  floor("birkenweg", "Birkenweg", 0),
  floor("feld_wohnhaus", "Feld Wohnhaus", 0),
  floor("feld_halle", "Feld Halle", 0),
  floor("dachboden", "Dachboden", 2), // keinem Standort zugeordnet (Diagnose)
];

export const areas: AreaEntry[] = [
  area("werkstatt", "Werkstatt", "werkstatt"),
  area("lager", "Lager", "werkstatt"),
  area("buero_links", "Büro links", "buero"),
  area("buero_rechts", "Büro rechts", "buero"),
  area("halle", "Halle", "halle"),
  area("hof", "Hof", null, "mdi:road-variant"),
  area("heizung", "Heizung", "keller", "mdi:fire"),
  area("waschkueche", "Waschküche", "keller"),
  area("wohnzimmer", "Wohnzimmer", "eg", "mdi:sofa"),
  area("kueche", "Küche", "eg", "mdi:stove"),
  area("schlafzimmer", "Schlafzimmer", "og", "mdi:bed"),
  area("bad", "Bad", "og", "mdi:shower"),
  area("garten", "Garten", null, "mdi:flower"),
  area("bw_wohnzimmer", "Wohnzimmer", "birkenweg"),
  area("bw_heizraum", "Heizraum", "birkenweg"),
  area("fe_wohnzimmer", "Wohnzimmer", "feld_wohnhaus"),
  area("fe_halle", "Halle", "feld_halle"),
  area("gewaechshaus", "Gewächshaus", null, "mdi:greenhouse"),
  area("schuppen", "Schuppen", null),
  area("unnamed_room", "Unnamed Room", null), // ohne Etage und Standort (Diagnose)
];

export const labels: LabelEntry[] = [
  { label_id: "favorit", name: "Favorit", icon: "mdi:star", color: "amber", description: null },
  { label_id: "ausblenden", name: "Ausblenden", icon: "mdi:eye-off", color: "grey", description: null },
];

export const devices: DeviceEntry[] = [
  device("dev_stehlampe", "Stehlampe", "wohnzimmer", { model: "Lampe" }),
  device("dev_leiste", "Steckdosenleiste", "werkstatt", { model: "Leiste 4-fach" }),
  // Child Device (ab HA 2026.11): ohne eigenen Bereich, erbt ihn vom übergeordneten Gerät
  device("dev_leiste_dose1", "Steckdose 1", null, { parent_device_id: "dev_leiste" }),
  device("dev_hub", "Funk-Hub", "buero_links", { model: "Hub" }),
  // über den Hub verbunden: via_device_id vererbt keinen Bereich
  device("dev_bewegung", "Bewegungsmelder Hof", null, { via_device_id: "dev_hub" }),
  device("dev_ems", "EMS-ESP", "heizung", { manufacturer: "EMS-ESP" }),
  device("dev_ofen", "Heatsource", "heizung", { manufacturer: "EMS-ESP", model: "AM200", via_device_id: "dev_ems" }),
  device("dev_wasser", "Water", "heizung", { manufacturer: "EMS-ESP", model: "MM100", via_device_id: "dev_ems" }),
  device("dev_boiler", "Boiler", "heizung", { via_device_id: "dev_ems", manufacturer: "EMS-ESP", model: "Gastherme" }),
  device("dev_thermostat", "Thermostat", "wohnzimmer", { via_device_id: "dev_ems", manufacturer: "EMS-ESP", model: "Bedienteil" }),
  device("dev_mixer", "Mischer", "heizung", { via_device_id: "dev_ems", manufacturer: "EMS-ESP", model: "Mischermodul" }),
  device("dev_klima", "Klima Küche", null, { model: "Temperatur und Feuchte" }),
  device("dev_wechselrichter", "Wechselrichter", "halle", { model: "WR 10" }),
];

export interface DemoEntity {
  entity_id: string;
  state: string;
  attributes: Record<string, unknown>;
  area_id?: string | null;
  device_id?: string | null;
  name?: string | null;
  labels?: string[];
  hidden?: boolean;
  disabled?: boolean;
  entity_category?: "config" | "diagnostic" | null;
}

const E: DemoEntity[] = [];
const add = (entity_id: string, state: string, friendly_name: string, attributes: Record<string, unknown> = {}, more: Partial<DemoEntity> = {}) =>
  void E.push({ entity_id, state, attributes: { friendly_name, ...attributes }, ...more });
const fav = { labels: ["favorit"] };
const light = (id: string, name: string, on: boolean, area_id: string | null, more: Partial<DemoEntity> = {}) =>
  add(`light.${id}`, on ? "on" : "off", name, { brightness: on ? 180 : null, color_mode: on ? "brightness" : null, supported_color_modes: ["brightness"] }, { area_id, ...more });
const sensor = (id: string, name: string, value: number | string, unit: string | null, device_class: string | null, more: Partial<DemoEntity> = {}, attrs: Record<string, unknown> = {}) =>
  add(`sensor.${id}`, String(value), name, { unit_of_measurement: unit, device_class, state_class: unit ? "measurement" : null, ...attrs }, more);
const climate = (id: string, name: string, current: number, target: number, area_id: string) =>
  add(`climate.${id}`, "heat", name, { current_temperature: current, temperature: target, hvac_action: current < target ? "heating" : "idle", hvac_modes: ["off", "heat"], min_temp: 5, max_temp: 30, target_temp_step: 0.5 }, { area_id });
const power = (id: string, name: string, value: number, unit: "W" | "kW", area_id: string | null = null) =>
  sensor(id, name, value, unit, "power", { area_id });
const meter = (id: string, name: string, kwh: number) =>
  add(`sensor.${id}`, String(kwh), name, { unit_of_measurement: "kWh", device_class: "energy", state_class: "total_increasing" });

// Lindenstraße 4 (Firma)
light("werkstatt_decke", "Werkstatt Decke", true, "werkstatt", fav);
light("werkstatt_werkbank", "Werkbank", false, "werkstatt");
light("lager", "Lager Licht", false, "lager");
light("buero_links", "Büro links Decke", true, "buero_links", fav);
light("buero_rechts", "Büro rechts Decke", false, "buero_rechts");
light("halle", "Hallenlicht", false, "halle");
light("hof", "Hofbeleuchtung", false, "hof", fav);
light("hof_alt", "Alte Hoflampe", false, "hof", { labels: ["ausblenden"] });
add("switch.kompressor", "off", "Kompressor", { icon: "mdi:air-filter" }, { area_id: "werkstatt", ...fav });
add("switch.leiste_dose_1", "on", "Steckdose 1", {}, { device_id: "dev_leiste_dose1" });
add("switch.leiste_kindersicherung", "off", "Kindersicherung", {}, { device_id: "dev_leiste", entity_category: "config" });
add("sensor.leiste_signal", "-61", "Signalstärke", { unit_of_measurement: "dBm", device_class: "signal_strength" }, { device_id: "dev_leiste", entity_category: "diagnostic" });
add("cover.werkstatt_tor", "open", "Werkstatt-Tor", { device_class: "garage", current_position: 100 }, { area_id: "werkstatt", ...fav });
add("cover.hoftor", "closed", "Hoftor", { device_class: "gate" }, { area_id: "hof" });
add("lock.buero_eingang", "locked", "Büro Eingang", {}, { area_id: "buero_links" });
add("fan.werkstatt_absaugung", "off", "Absaugung", {}, { area_id: "werkstatt" });
add("button.halle_tor_impuls", "unknown", "Hallentor Impuls", {}, { area_id: "halle" });
add("binary_sensor.hof_bewegung", "off", "Bewegung Hof", { device_class: "motion" }, { device_id: "dev_bewegung" });
add("sensor.bewegung_batterie", "87", "Batterie", { unit_of_measurement: "%", device_class: "battery" }, { device_id: "dev_bewegung", entity_category: "diagnostic" });
add("script.feierabend", "off", "Feierabend Firma", { icon: "mdi:lock" });
climate("buero_links", "Büro links Heizkörper", 20.6, 21.5, "buero_links");
sensor("werkstatt_temperatur", "Werkstatt Temperatur", 16.8, "°C", "temperature", { area_id: "werkstatt" });
sensor("halle_temperatur", "Halle Temperatur", 13.9, "°C", "temperature", { area_id: "halle" });

// Lindenstraße 4a (Wohnhaus)
light("wohnzimmer_decke", "Wohnzimmer Decke", true, "wohnzimmer", fav);
light("stehlampe", "Stehlampe", true, null, { device_id: "dev_stehlampe", name: null });
light("kueche", "Küche Decke", false, "kueche");
light("kueche_arbeitsplatte", "Arbeitsplatte", true, "kueche");
light("schlafzimmer", "Schlafzimmer Decke", false, "schlafzimmer");
light("bad_spiegel", "Spiegellicht", false, "bad");
light("garten", "Gartenlicht", false, "garten");
light("flur_nacht", "Nachtlicht Flur", false, "eg", { hidden: true });
add("light.alte_birne", "unavailable", "Alte Birne", {}, { area_id: "kueche", disabled: true });
add("cover.schlafzimmer_rollladen", "open", "Schlafzimmer Rollladen", { device_class: "shutter", current_position: 100 }, { area_id: "schlafzimmer" });
add("cover.wohnzimmer_rollladen", "closed", "Wohnzimmer Rollladen", { device_class: "shutter", current_position: 0 }, { area_id: "wohnzimmer" });
add("lock.haustuer", "locked", "Haustür", {}, { area_id: "garten", ...fav });
add("valve.garten_bewaesserung", "closed", "Bewässerung", {}, { area_id: "garten" });
add("media_player.wohnzimmer_tv", "on", "Fernseher", { device_class: "tv", volume_level: 0.2, source: "TV", supported_features: 384 }, { area_id: "wohnzimmer" });
add("scene.gute_nacht", "2026-12-01T21:00:00+00:00", "Gute Nacht", {}, { area_id: "wohnzimmer" });
add("input_boolean.urlaub", "off", "Urlaubsmodus", { icon: "mdi:airplane" }, { area_id: "wohnzimmer" });
add("switch.waschmaschine", "on", "Waschmaschine", {}, { area_id: "waschkueche" });
add("fan.bad_luefter", "off", "Badlüfter", {}, { area_id: "bad" });
climate("wohnzimmer", "Wohnzimmer Heizkörper", 21.2, 22, "wohnzimmer");
climate("schlafzimmer", "Schlafzimmer Heizkörper", 18.4, 18, "schlafzimmer");
sensor("wohnzimmer_feuchte", "Wohnzimmer Luftfeuchte", 46, "%", "humidity", { area_id: "wohnzimmer" });

// Birkenweg 7, Am Feld 1, Gartenhaus
light("bw_wohnzimmer", "Wohnzimmer Decke", false, "bw_wohnzimmer");
climate("bw_wohnzimmer", "Birkenweg Heizkörper", 19.5, 21, "bw_wohnzimmer");
add("switch.bw_heizstab", "off", "Heizstab", {}, { area_id: "bw_heizraum" });
light("fe_wohnzimmer", "Wohnzimmer Decke", true, "fe_wohnzimmer");
light("fe_halle", "Halle Licht", false, "fe_halle");
add("cover.fe_hallentor", "closed", "Hallentor", { device_class: "garage" }, { area_id: "fe_halle", ...fav });
light("gewaechshaus", "Pflanzenlicht", true, "gewaechshaus");
add("switch.gewaechshaus_pumpe", "off", "Gießpumpe", {}, { area_id: "gewaechshaus" });
add("valve.schuppen_wasser", "open", "Wasserhahn Schuppen", {}, { area_id: "schuppen" });
sensor("gewaechshaus_temperatur", "Gewächshaus Temperatur", 15.1, "°C", "temperature", { area_id: "gewaechshaus" });
// ohne Raum (Räume zuordnen): eindeutig, mehrdeutig und ohne passenden Namen
light("neu_ohne_raum", "Dimmer (neu)", false, null);
light("neu_kuechenzeile", "Küchenzeile", false, null);
sensor("klima_kueche_temperatur", "Klima Küche Temperatur", 20.9, "°C", "temperature", { device_id: "dev_klima", name: "Temperatur" });
sensor("klima_kueche_feuchte", "Klima Küche Luftfeuchte", 51, "%", "humidity", { device_id: "dev_klima", name: "Luftfeuchte" });
sensor("klima_kueche_batterie", "Klima Küche Batterie", 91, "%", "battery", { device_id: "dev_klima", entity_category: "diagnostic" });
light("neu_wohnzimmer", "Wohnzimmer Regal", false, null);
add("siren.hof", "off", "Sirene Hof", { supported_features: 3 }, { area_id: "hof" });
add("script.nachbarn_rufen", "off", "Nachbarn rufen", {});

// Wetter und Außentemperatur
add("weather.zuhause", "partlycloudy", "Zuhause", { temperature: 7.5, humidity: 81, temperature_unit: "°C", wind_speed: 11, wind_speed_unit: "km/h" });
sensor("aussentemperatur", "Außentemperatur", 7.2, "°C", "temperature", { area_id: "hof" });

// Energie: Leistung in W und kW gemischt (schwankt in der Vorschau), Zähler in kWh (total_increasing)
power("zaehler_leistung", "Zähler Leistung", 2350, "W");
power("pv_leistung", "PV Leistung", 4.2, "kW", "halle");
power("werkstatt_leistung", "Werkstatt Leistung", 1180, "W", "werkstatt");
power("halle_leistung", "Halle Leistung", 0.65, "kW", "halle");
power("feld_wohnhaus_leistung", "Feld Wohnhaus Leistung", 310, "W", "fe_wohnzimmer");
power("wohnhaus_4a_leistung", "Wohnhaus 4a Leistung", 520, "W", "eg");
meter("zaehler_bezug", "Zähler Bezug", 18234.6);
meter("zaehler_einspeisung", "Zähler Einspeisung", 9120.3);
meter("pv_ertrag", "PV Ertrag", 21450.8);
meter("werkstatt_energie", "Werkstatt Energie", 6120.4);
meter("halle_energie", "Halle Energie", 2210.9);
meter("feld_wohnhaus_energie", "Feld Wohnhaus Energie", 1874.2);
meter("wohnhaus_4a_energie", "Wohnhaus 4a Energie", 4875.2);
meter("boiler_waerme", "Boiler Wärme", 30412.5);
sensor("pv_tagesertrag", "PV heute", 12.4, "kWh", "energy", { device_id: "dev_wechselrichter" });

// EMS-ESP (Namensschema boiler_*, boiler_dhw_*, thermostat_hc1_*, mixer_hc1_*)
const ems = (domain: string, id: string, name: string, state: string, unit: string | null, device_id: string) =>
  add(`${domain}.${id}`, state, name, { unit_of_measurement: unit, device_class: unit === "°C" ? "temperature" : null }, { device_id, name });
ems("binary_sensor", "boiler_burngas", "Gas", "on", null, "dev_boiler");
ems("sensor", "boiler_curburnpow", "Brennerleistung", "38", "%", "dev_boiler");
ems("sensor", "boiler_curflowtemp", "Vorlauftemperatur", "52.4", "°C", "dev_boiler");
ems("sensor", "boiler_selflowtemp", "Vorlauf soll", "55", "°C", "dev_boiler");
ems("sensor", "boiler_rettemp", "Rücklauftemperatur", "41.8", "°C", "dev_boiler");
ems("binary_sensor", "boiler_heatingpump", "Heizungspumpe", "on", null, "dev_boiler");
ems("sensor", "boiler_syspress", "Systemdruck", "1.6", "bar", "dev_boiler");
ems("sensor", "boiler_heatingpumpmod", "Modulation Heizungspumpe", "62", "%", "dev_boiler");
ems("sensor", "boiler_exhausttemp", "Abgastemperatur", "58.3", "°C", "dev_boiler");
ems("sensor", "boiler_servicecode", "Statusmeldung", "-H", null, "dev_boiler");
ems("sensor", "boiler_burnstarts", "Brennerstarts", "18342", null, "dev_boiler");
ems("sensor", "boiler_nrgtotal", "Gesamtenergie", "30412", "kWh", "dev_boiler");
ems("switch", "boiler_heatingactivated", "Heizbetrieb aktiviert", "on", null, "dev_boiler");
ems("sensor", "water_dhw_temp", "dhw aktuelle Temperatur", "49.6", "°C", "dev_wasser");
ems("number", "water_dhw_seltemp", "dhw gewählte Temperatur", "52", "°C", "dev_wasser");
ems("binary_sensor", "water_dhw_pump", "dhw Pumpe", "off", null, "dev_wasser");
ems("switch", "water_dhw_circ", "dhw Zirkulation aktiv", "on", null, "dev_wasser");
ems("number", "water_dhw_disinfectiontemp", "dhw Desinfektionstemperatur", "65", "°C", "dev_wasser");
ems("sensor", "heatsource_ahs1_altflowtemp", "ahs1 Alternative WE-Vorlauftemperatur", "64.2", "°C", "dev_ofen");
ems("sensor", "heatsource_ahs1_altrettemp", "ahs1 Alternative WE-Rücklauftemperatur", "47.5", "°C", "dev_ofen");
ems("binary_sensor", "heatsource_ahs1_apump", "ahs1 Alternative WE-Pumpe", "on", null, "dev_ofen");
ems("sensor", "heatsource_ahs1_cyltoptemp", "ahs1 Speichertemperatur Oben", "61.8", "°C", "dev_ofen");
ems("sensor", "heatsource_ahs1_cylcentertemp", "ahs1 Speichertemperatur Mitte", "44.1", "°C", "dev_ofen");
ems("sensor", "heatsource_ahs1_cylbottomtemp", "ahs1 Speichertemperatur Unten", "28.6", "°C", "dev_ofen");
ems("switch", "heatsource_ahs1_ahsactivated", "ahs1 Alt. Wärmeerzeuger aktiviert", "on", null, "dev_ofen");
ems("sensor", "heatsource_ahs1_valvereturn", "ahs1 Rückflussventil", "35", "%", "dev_ofen");
ems("sensor", "boiler_outdoortemp", "Außentemperatur", "7.1", "°C", "dev_boiler");
ems("sensor", "thermostat_hc1_currtemp", "HK1 Raumtemperatur", "21.3", "°C", "dev_thermostat");
ems("number", "thermostat_hc1_seltemp", "HK1 Raum soll", "21.5", "°C", "dev_thermostat");
ems("sensor", "mixer_hc1_valvestatus", "HK1 Mischer", "42", "%", "dev_mixer");
ems("sensor", "thermostat_hc1_targetflowtemp", "HK1 Vorlauf soll", "38", "°C", "dev_thermostat");
ems("select", "thermostat_hc1_mode", "HK1 Betriebsart", "auto", null, "dev_thermostat");
ems("sensor", "mixer_hc1_flowtemphc", "HK1 Vorlauf", "36.2", "°C", "dev_mixer");
ems("binary_sensor", "mixer_hc1_pumpstatus", "HK1 Pumpe", "on", null, "dev_mixer");

export const entities: DemoEntity[] = E;

/** Leistungssensoren, die in der Vorschau leicht schwanken. */
export const fluctuating = E.filter((e) => e.attributes.device_class === "power").map((e) => e.entity_id);

export const users = [
  { id: "dev-admin", name: "Admin", is_owner: true, is_active: true, system_generated: false, group_ids: ["system-admin"], username: "admin", credentials: [] },
  { id: "dev-gast", name: "Gast", is_owner: false, is_active: true, system_generated: false, group_ids: ["system-users"], username: "gast", credentials: [] },
  { id: "dev-mitarbeiter", name: "Mitarbeiter", is_owner: false, is_active: true, system_generated: false, group_ids: ["system-users"], username: "mitarbeiter", credentials: [] },
];

const site = (s: Partial<Site> & Pick<Site, "id" | "name">): Site => ({
  icon: "mdi:home", image: null, mode: "floors", floors: [], areas: [], areas_title: "Außen", important_label: "favorit", users: [], energy_node: null, ...s,
});

export const sites: SitesConfig = {
  dashboards: [], // der Kern ergänzt das erste
  sites: [
    site({ id: "lindenstrasse_4", name: "Lindenstraße 4", icon: "mdi:office-building", floors: ["werkstatt", "buero", "halle"], areas: ["hof"], energy_node: "zaehler" }),
    site({ id: "lindenstrasse_4a", name: "Lindenstraße 4a", floors: ["eg", "og", "keller"], areas: ["garten"], energy_node: "haus_4a" }),
    site({ id: "birkenweg_7", name: "Birkenweg 7", icon: "mdi:home-variant", floors: ["birkenweg"], users: ["dev-admin"] }),
    site({ id: "am_feld_1", name: "Am Feld 1", icon: "mdi:warehouse", floors: ["feld_wohnhaus", "feld_halle"], important_label: null }),
    site({ id: "gartenhaus", name: "Gartenhaus", icon: "mdi:flower", mode: "direct", areas: ["gewaechshaus", "schuppen"], areas_title: "" }),
  ],
  general: {
    weather: "weather.zuhause",
    outdoor_temperature: "sensor.aussentemperatur",
    hide_label: "ausblenden",
    favorite_label: "favorit",
    domains: ["light", "switch", "cover", "climate", "fan", "lock", "valve", "media_player", "scene", "script", "button", "input_boolean"],
    panic: ["lights_on", "sirens_on", "script.nachbarn_rufen"],
    all_off: ["lights_off", "media_off", "sirens_off"],
  },
};

type NodeInput = Partial<EnergyConfig["nodes"][number]> & Pick<EnergyConfig["nodes"][number], "id" | "medium" | "kind" | "name">;
const node = (n: NodeInput): EnergyConfig["nodes"][number] => ({ site: null, floor: null, measurement: "none", sensors: {}, position: null, ...n });

export const energy: EnergyConfig = {
  nodes: [
    node({ id: "netz", medium: "electricity", kind: "grid", name: "Netz" }),
    node({ id: "zaehler", medium: "electricity", kind: "meter", name: "Zähler Lindenstraße", site: "lindenstrasse_4", measurement: "full",
      sensors: { power: "sensor.zaehler_leistung", energy_in: "sensor.zaehler_bezug", energy_out: "sensor.zaehler_einspeisung" } }),
    node({ id: "pv", medium: "electricity", kind: "pv", name: "PV Halle", site: "lindenstrasse_4", floor: "halle", measurement: "full",
      sensors: { power: "sensor.pv_leistung", power_invert: true, energy_out: "sensor.pv_ertrag" } }),
    node({ id: "werkstatt", medium: "electricity", kind: "building", name: "Werkstatt", site: "lindenstrasse_4", floor: "werkstatt", measurement: "full",
      sensors: { power: "sensor.werkstatt_leistung", energy_in: "sensor.werkstatt_energie" } }),
    node({ id: "halle", medium: "electricity", kind: "building", name: "Neue Halle", site: "lindenstrasse_4", floor: "halle", measurement: "full",
      sensors: { power: "sensor.halle_leistung", energy_in: "sensor.halle_energie" } }),
    node({ id: "haus_4a", medium: "electricity", kind: "building", name: "Wohnhaus 4a", site: "lindenstrasse_4a", measurement: "full",
      sensors: { power: "sensor.wohnhaus_4a_leistung", energy_in: "sensor.wohnhaus_4a_energie" } }),
    // Gruppe: eine Leitung versorgt beide Gebäude
    node({ id: "feld", medium: "electricity", kind: "group", name: "Am Feld 1", site: "am_feld_1" }),
    node({ id: "feld_wohnhaus", medium: "electricity", kind: "building", name: "Feld Wohnhaus", site: "am_feld_1", floor: "feld_wohnhaus", measurement: "full",
      sensors: { power: "sensor.feld_wohnhaus_leistung", energy_in: "sensor.feld_wohnhaus_energie" } }),
    node({ id: "feld_halle", medium: "electricity", kind: "building", name: "Feld Halle", site: "am_feld_1", floor: "feld_halle" }),
    node({ id: "brunnen", medium: "water", kind: "generator", name: "Brunnen" }),
    node({ id: "wasser_4", medium: "water", kind: "building", name: "Lindenstraße 4", site: "lindenstrasse_4" }),
    node({ id: "gas", medium: "gas", kind: "meter", name: "Gaszähler 4a", site: "lindenstrasse_4a" }),
    node({ id: "kessel", medium: "heat", kind: "boiler", name: "Therme 4a", site: "lindenstrasse_4a", floor: "keller", measurement: "partial",
      sensors: { energy_out: "sensor.boiler_waerme" } }),
    node({ id: "hk1", medium: "heat", kind: "heating_circuit", name: "HK1 Fußboden", site: "lindenstrasse_4a" }),
    node({ id: "warmwasser", medium: "heat", kind: "dhw", name: "Warmwasser", site: "lindenstrasse_4a" }),
  ],
  edges: [
    { from: "netz", to: "zaehler" },
    { from: "zaehler", to: "pv" },
    { from: "zaehler", to: "werkstatt" },
    { from: "zaehler", to: "halle" },
    { from: "zaehler", to: "haus_4a" },
    { from: "zaehler", to: "feld" },
    { from: "feld", to: "feld_wohnhaus" },
    { from: "feld", to: "feld_halle" },
    { from: "brunnen", to: "wasser_4" },
    { from: "gas", to: "kessel" },
    { from: "kessel", to: "hk1" },
    { from: "kessel", to: "warmwasser" },
  ],
  heating_systems: [{
    id: "therme_4a", name: "Therme 4a", node: "kessel", template: "ems_esp", source_name: "Kachelofen",
    mapping: {
      "boiler.burner": "binary_sensor.boiler_burngas", "boiler.modulation": "sensor.boiler_curburnpow",
      "boiler.flow_temp": "sensor.boiler_curflowtemp", "boiler.flow_temp_set": "sensor.boiler_selflowtemp",
      "boiler.return_temp": "sensor.boiler_rettemp", "boiler.pump": "binary_sensor.boiler_heatingpump",
      "boiler.pressure": "sensor.boiler_syspress", "boiler.enabled": "switch.boiler_heatingactivated",
      "dhw.temp": "sensor.water_dhw_temp", "dhw.temp_set": "number.water_dhw_seltemp",
      "dhw.charge_pump": "binary_sensor.water_dhw_pump", "dhw.circulation": "switch.water_dhw_circ",
      "source.flow_temp": "sensor.heatsource_ahs1_altflowtemp", "source.return_temp": "sensor.heatsource_ahs1_altrettemp",
      "source.pump": "binary_sensor.heatsource_ahs1_apump", "source.enabled": "switch.heatsource_ahs1_ahsactivated",
      "source.buffer_top": "sensor.heatsource_ahs1_cyltoptemp", "source.buffer_center": "sensor.heatsource_ahs1_cylcentertemp",
      "source.buffer_bottom": "sensor.heatsource_ahs1_cylbottomtemp", "outdoor.temp": "sensor.boiler_outdoortemp",
    },
    circuits: [{
      name: "HK1 Fußboden",
      mapping: {
        flow_temp: "sensor.mixer_hc1_flowtemphc", flow_temp_set: "sensor.thermostat_hc1_targetflowtemp",
        pump: "binary_sensor.mixer_hc1_pumpstatus", mode: "select.thermostat_hc1_mode", room_temp: "sensor.thermostat_hc1_currtemp",
        room_temp_set: "number.thermostat_hc1_seltemp", valve: "sensor.mixer_hc1_valvestatus",
      },
    }],
  }],
};

const marker = (entity_id: string, x: number | null, y: number | null, more: Partial<PlanMarker> = {}): PlanMarker => ({ entity_id, x, y, name: null, icon: null, ...more });

/** Lagepläne; das Bild liefert server.mjs aus demo-plan.svg. Dabei: nicht platziert, Entwurf, unbekannte Entität. */
export const plans: Plan[] = [
  {
    id: "hof", name: "Gelände Lindenstraße 4", site: "lindenstrasse_4", floor: null, image: "plan-00000000000000d0.png", width: 1600, height: 900,
    markers: [
      marker("light.werkstatt_decke", 17, 32),
      marker("light.werkstatt_werkbank", 12, 55, { name: "Werkbank", icon: "mdi:desk-lamp" }),
      marker("switch.kompressor", 22, 55),
      marker("cover.werkstatt_tor", 26.3, 45),
      marker("light.buero_links", 36, 20),
      marker("lock.buero_eingang", 45, 33),
      marker("light.hof", 45, 58),
      marker("cover.hoftor", 45, 86),
      marker("light.halle", 80, 32),
      marker("sensor.halle_temperatur", 87, 48),
      marker("light.abgebaut", 69, 48, { name: "Abgebaute Lampe" }),
      marker("fan.werkstatt_absaugung", 12, 25, { draft: true }),
      marker("light.lager", null, null),
    ],
  },
  { id: "gartenhaus", name: "Gartenhaus", site: "gartenhaus", floor: null, image: null, width: null, height: null, draft: true, markers: [marker("light.gewaechshaus", null, null)] },
];

const n = (id: string, type: string, x: number, y: number, config: Record<string, unknown>) => ({ id, type, position: [x, y], config });
const wire = (source: string, target: string, target_port = "in") => ({ id: `${source}-${target}`, source, source_port: "out", target, target_port });

/** Automaton: Hoflicht bei Bewegung im Dunkeln mit Nachlauf. */
export const circuits: Record<string, unknown>[] = [{
  id: "hoflicht", name: "Hoflicht", site: "lindenstrasse_4", category: "light", enabled: true, notes: [],
  nodes: [
    n("bewegung", "entity", 0, 0, { entity_id: "binary_sensor.hof_bewegung", mode: "on_like" }),
    n("dunkel", "time_window", 0, 140, { start: { kind: "sun", event: "sunset", offset_min: 0 }, end: { kind: "sun", event: "sunrise", offset_min: 0 } }),
    n("und", "gate", 260, 60, { mode: "and" }),
    n("nachlauf", "timer", 480, 60, { mode: "off_delay", duration_s: 120 }),
    n("licht", "switch_out", 700, 60, { target: { entity_id: ["light.hof"], area_id: [], floor_id: [], label_id: [] } }),
  ],
  edges: [wire("bewegung", "und"), wire("dunkel", "und"), wire("und", "nachlauf"), wire("nachlauf", "licht")],
}];
