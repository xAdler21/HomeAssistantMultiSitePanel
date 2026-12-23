//! Vorschläge für die Seite „Räume zuordnen“: Geräte und Entitäten ohne Raum, deren Name einen Raum nennt.

use std::collections::BTreeSet;

use serde::Serialize;

use crate::model::SitesConfig;
use crate::registry::{EntityEntry, Registry};
use crate::resolve::resolve;

/// `device` oder `entity` ist gesetzt. `also`: Räume, die genauso gut passen („Wohnzimmer“ in zwei Häusern).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Suggestion {
    pub device: Option<String>,
    pub entity: Option<String>,
    pub area: String,
    pub also: Vec<String>,
}

struct Room<'a> {
    id: &'a str,
    name: Vec<String>,
    /// Etage und Standort: entscheiden nur zwischen gleich gut passenden Räumen
    place: Vec<String>,
}

/// Was ein Gerät mit mehreren Kanälen einzeln schaltet
const CHANNELS: [&str; 7] = [
    "climate", "cover", "fan", "light", "lock", "switch", "valve",
];

/// Ein Gerät bekommt den Vorschlag als Ganzes, wenn sein Name passt oder alle seine Entitäten in denselben Raum
/// zeigen (Messwerte ohne Treffer zählen nicht, ein Kanal ohne Treffer schon, außer die passende Entität kann ihren
/// Raum nur über das Gerät bekommen); sonst einzeln die Entitäten mit eigenem
/// Namen (nur ihnen erlaubt HA einen eigenen Raum: `own`).
pub fn suggest(
    config: &SitesConfig,
    registry: &Registry,
    own: &BTreeSet<String>,
) -> Vec<Suggestion> {
    let resolved = resolve(config, registry);
    let rooms: Vec<Room> = (registry.areas.iter())
        .map(|a| {
            let floor = (registry.floors.iter()).find(|f| Some(&f.floor_id) == a.floor_id.as_ref());
            let sites = (config.sites.iter())
                .filter(|s| (resolved.get(&s.id)).is_some_and(|r| r.areas.contains(&a.area_id)));
            Room {
                id: &a.area_id,
                name: words(&a.name),
                place: (floor.map(|f| f.name.as_str()).into_iter())
                    .chain(sites.map(|s| s.name.as_str()))
                    .flat_map(words)
                    .collect(),
            }
        })
        .collect();
    let open = |e: &&EntityEntry| {
        !e.hidden && !e.disabled && e.entity_category.is_none() && registry.entity_area(e).is_none()
    };
    let find = |e: &EntityEntry, device: &str| {
        let id = e.entity_id.split_once('.').map_or("", |(_, id)| id);
        best(
            &rooms,
            &[e.name.as_deref().unwrap_or(""), id, device]
                .map(words)
                .concat(),
        )
    };
    let suggestion =
        |device: Option<&str>, entity: Option<&str>, mut found: Vec<&str>| Suggestion {
            device: device.map(Into::into),
            entity: entity.map(Into::into),
            area: found.remove(0).into(),
            also: found.into_iter().map(Into::into).collect(),
        };

    let mut out = Vec::new();
    for d in &registry.devices {
        let entities: Vec<&EntityEntry> = (registry.entities.iter())
            .filter(|e| e.device_id.as_ref() == Some(&d.id))
            .filter(open)
            .collect();
        if entities.is_empty() {
            continue;
        }
        let name = d.name.as_deref().unwrap_or("");
        let whole = best(&rooms, &words(name));
        if !whole.is_empty() {
            out.push(suggestion(Some(&d.id), None, whole));
            continue;
        }
        let mut found: Vec<(&EntityEntry, Vec<&str>)> =
            (entities.iter()).map(|e| (*e, find(e, name))).collect();
        let split = found.iter().any(|(e, rooms)| {
            let domain = e.entity_id.split('.').next().unwrap_or("");
            rooms.is_empty() && own.contains(&e.entity_id) && CHANNELS.contains(&domain)
        });
        found.retain(|(_, rooms)| !rooms.is_empty());
        let split = split && found.iter().all(|(e, _)| own.contains(&e.entity_id));
        let Some((_, first)) = found.first() else {
            continue;
        };
        if !split && found.iter().all(|(_, rooms)| rooms == first) {
            out.push(suggestion(Some(&d.id), None, first.clone()));
        } else {
            out.extend(
                (found.into_iter())
                    .filter(|(e, _)| own.contains(&e.entity_id))
                    .map(|(e, rooms)| suggestion(None, Some(&e.entity_id), rooms)),
            );
        }
    }
    for e in (registry.entities.iter())
        .filter(|e| e.device_id.is_none())
        .filter(open)
    {
        let found = find(e, "");
        if !found.is_empty() {
            out.push(suggestion(None, Some(&e.entity_id), found));
        }
    }
    out
}

/// Räume, deren Name ganz in `text` vorkommt: der mit der längsten Übereinstimmung, bei Gleichstand der, dessen
/// Etage oder Standort auch genannt ist. Danach noch Gleiche stehen alle da.
fn best<'a>(rooms: &[Room<'a>], text: &[String]) -> Vec<&'a str> {
    let hits = |list: &[String]| -> Vec<usize> {
        (list.iter())
            .filter(|w| text.iter().any(|t| fits(w, t)))
            .map(String::len)
            .collect()
    };
    let scored: Vec<((usize, usize), &str)> = (rooms.iter())
        .filter_map(|r| {
            let name = hits(&r.name);
            (!name.is_empty() && name.len() == r.name.len())
                .then(|| ((name.iter().sum(), hits(&r.place).iter().sum()), r.id))
        })
        .collect();
    let top = scored.iter().map(|(s, _)| *s).max();
    (scored.into_iter())
        .filter(|(s, _)| Some(*s) == top)
        .map(|(_, id)| id)
        .collect()
}

/// Passt das Wort eines Raums auf ein Wort des Gerätenamens? „kuche“ auf „kuchenlicht“, „rechts“ auf „rechte“;
/// kurze Wörter und Zahlen nur ganz.
fn fits(room: &str, word: &str) -> bool {
    if room == word {
        return true;
    }
    if room.chars().count() < 3 || room.bytes().any(|b| b.is_ascii_digit()) {
        return false;
    }
    let same = (room.chars().zip(word.chars()))
        .take_while(|(a, b)| a == b)
        .count();
    let len = room.chars().count();
    same == len || same >= 4.max(len - 1)
}

/// Kleingeschriebene Wörter; ä und ae, ö und oe, ü und ue, ß und ss sind gleich (Entitäts-IDs schreiben sie aus).
fn words(s: &str) -> Vec<String> {
    let lower = s.to_lowercase().replace('ß', "ss");
    (lower.split(|c: char| !c.is_alphanumeric()))
        .filter(|w| !w.is_empty())
        .map(|w| {
            w.replace(['ä'], "a")
                .replace(['ö'], "o")
                .replace(['ü'], "u")
                .replace("ae", "a")
                .replace("oe", "o")
                .replace("ue", "u")
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn run(devices: serde_json::Value, entities: serde_json::Value, own: &[&str]) -> Vec<String> {
        let config = json!({"sites": [
            {"id": "a", "name": "Lindenstraße 4", "floors": ["eg"], "areas": ["hof"]},
            {"id": "b", "name": "Birkenweg 7", "floors": ["bw"]}
        ]});
        let registry = json!({
            "floors": [{"floor_id": "eg", "name": "EG"}, {"floor_id": "bw", "name": "Haus Birke"}],
            "areas": [
                {"area_id": "kueche", "name": "Küche", "floor_id": "eg"},
                {"area_id": "bad", "name": "Bad", "floor_id": "eg"},
                {"area_id": "wz", "name": "Wohnzimmer", "floor_id": "eg"},
                {"area_id": "bw_wz", "name": "Wohnzimmer", "floor_id": "bw"},
                {"area_id": "bl", "name": "Büro links", "floor_id": "eg"},
                {"area_id": "br", "name": "Büro rechts", "floor_id": "eg"},
                {"area_id": "h2", "name": "Halle 2"},
                {"area_id": "hof", "name": "Hof"}, {"area_id": "garten", "name": "Garten"},
                {"area_id": "gh", "name": "Gartenhaus"}, {"area_id": "wc", "name": "WC"}
            ],
            "devices": devices, "entities": entities
        });
        let own = own.iter().map(|s| (*s).to_string()).collect();
        suggest(
            &serde_json::from_value(config).unwrap(),
            &serde_json::from_value(registry).unwrap(),
            &own,
        )
        .into_iter()
        .map(|s| {
            let id = s.device.or(s.entity).unwrap();
            [vec![id, s.area], s.also].concat().join(" ")
        })
        .collect()
    }

    /// Ein Vorschlag je Entität ohne Gerät mit diesem Namen
    fn named(names: &[&str]) -> Vec<String> {
        let list: Vec<_> = (names.iter().enumerate())
            .map(|(i, n)| json!({"entity_id": format!("light.x{i}"), "name": n}))
            .collect();
        run(json!([]), json!(list), &[])
    }

    #[test]
    fn names_of_rooms() {
        assert_eq!(
            named(&[
                "Küchenlicht",
                "Kueche Decke",
                "Badlüfter",
                "Büro rechte Lampe",
                "Gartenhaus Licht",
                "Gartenlicht",
                "Halle 2 Tor",
                "Halle 21",
                "Büro Lampe",
                "WC",
                "WCs",
                "Lampe",
                "Hoftor",
            ]),
            [
                "light.x0 kueche",
                "light.x1 kueche",
                "light.x2 bad",
                "light.x3 br",
                "light.x4 gh",
                "light.x5 garten",
                "light.x6 h2",
                "light.x9 wc",
                "light.x12 hof",
            ]
        );
    }

    #[test]
    fn same_room_in_two_houses() {
        assert_eq!(
            named(&["Wohnzimmer Licht", "Birkenweg Wohnzimmer Licht"]),
            ["light.x0 wz bw_wz", "light.x1 bw_wz"]
        );
    }

    #[test]
    fn devices_before_entities() {
        let devices = json!([
            {"id": "d1", "name": "Lampe Küche"},
            {"id": "d2", "name": "Shelly"},
            {"id": "d3", "name": "Relais"},
            {"id": "d4", "name": "Bad Heizung", "area_id": "wz"},
            {"id": "d5", "name": "Bad leer"},
            {"id": "d6", "name": "Kind im Bad", "parent_device_id": "d4"},
            {"id": "d7", "name": "Aktor"},
            {"id": "d8", "name": "eTRV"}
        ]);
        let entities = json!([
            {"entity_id": "light.a", "device_id": "d1"},
            {"entity_id": "sensor.bad_temperatur", "device_id": "d2", "name": "Temperatur"},
            {"entity_id": "sensor.bad_feuchte", "device_id": "d2", "name": "Feuchte"},
            {"entity_id": "sensor.shelly_wlan", "device_id": "d2", "name": "WLAN"},
            {"entity_id": "switch.k1", "device_id": "d3", "name": "Küche"},
            {"entity_id": "switch.k2", "device_id": "d3", "name": "Hof"},
            {"entity_id": "switch.k3", "device_id": "d3", "name": "Bad"},
            {"entity_id": "climate.bad", "device_id": "d4"},
            {"entity_id": "sensor.bad_signal", "device_id": "d5", "entity_category": "diagnostic"},
            {"entity_id": "light.kind", "device_id": "d6"},
            {"entity_id": "switch.a1", "device_id": "d7", "name": "Küche Decke"},
            {"entity_id": "switch.a2", "device_id": "d7", "name": "Kanal 3"},
            {"entity_id": "climate.bad_heizung", "device_id": "d8"},
            {"entity_id": "switch.sperre", "device_id": "d8", "name": "Kindersicherung"},
            {"entity_id": "light.bad", "area_id": "kueche"},
            {"entity_id": "light.bad_alt", "hidden": true}
        ]);
        assert_eq!(
            run(
                devices,
                entities,
                &[
                    "switch.k1",
                    "switch.k2",
                    "switch.a1",
                    "switch.a2",
                    "switch.sperre"
                ]
            ),
            [
                "d1 kueche",
                "d2 bad",
                "switch.k1 kueche",
                "switch.k2 hof",
                "switch.a1 kueche",
                "d8 bad"
            ]
        );
    }
}
