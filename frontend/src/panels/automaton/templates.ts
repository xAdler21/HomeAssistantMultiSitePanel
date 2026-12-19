// Vorlagen (Plan 8.6): Entitätsfelder und Ziele bleiben leer, der Nutzer füllt sie im Inspektor.
// Standardwerte ergänzt automaton_normalize beim Anlegen.
import type { Category, CircuitEdge, CircuitNode } from "./logic.ts";

export interface Template {
  key: "evening" | "evening_morning" | "staircase" | "motion_night" | "heating";
  icon: string;
  category: Category;
  nodes: CircuitNode[];
  edges: CircuitEdge[];
}

const n = (id: string, type: string, x: number, y: number, config: Record<string, unknown> = {}): CircuitNode => ({ id, type, position: [x, y], config });
const wire = (source: string, target: string): CircuitEdge => ({ id: `${source}_${target}`, source, source_port: "out", target, target_port: "in" });
const sun = (event: string, offset_min = 0) => ({ kind: "sun", event, offset_min });
const time = (value: string) => ({ kind: "time", time: value });
const empty = () => ({ entity_id: [], area_id: [], floor_id: [], label_id: [] });

export const TEMPLATES: Template[] = [
  {
    key: "evening",
    icon: "mdi:weather-night",
    category: "light",
    nodes: [n("abend", "time_window", 0, 0, { start: sun("sunset"), end: time("23:00") }), n("licht", "switch_out", 200, 0, { target: empty() })],
    edges: [wire("abend", "licht")],
  },
  {
    key: "evening_morning",
    icon: "mdi:weather-sunset",
    category: "light",
    nodes: [
      n("abend", "time_window", 0, 0, { start: sun("sunset"), end: time("23:00") }),
      n("morgen", "time_window", 0, 140, { start: time("06:00"), end: sun("sunrise") }),
      n("oder", "gate", 200, 60, { mode: "or" }),
      n("licht", "switch_out", 400, 60, { target: empty() }),
    ],
    edges: [wire("abend", "oder"), wire("morgen", "oder"), wire("oder", "licht")],
  },
  {
    key: "staircase",
    icon: "mdi:stairs",
    category: "light",
    nodes: [
      n("taster", "button", 0, 0, { entity_id: null, duration_s: 1 }),
      n("nachlauf", "timer", 200, 0, { mode: "off_delay", duration_s: 180 }),
      n("licht", "switch_out", 400, 0, { target: empty() }),
    ],
    edges: [wire("taster", "nachlauf"), wire("nachlauf", "licht")],
  },
  {
    key: "motion_night",
    icon: "mdi:motion-sensor",
    category: "light",
    nodes: [
      n("bewegung", "entity", 0, 0, { entity_id: null, mode: "on_like" }),
      n("nacht", "sun", 0, 140, { elevation: 0, above: false }),
      n("und", "gate", 200, 60, { mode: "and" }),
      n("nachlauf", "timer", 400, 60, { mode: "off_delay", duration_s: 120 }),
      n("licht", "switch_out", 600, 60, { target: empty() }),
    ],
    edges: [wire("bewegung", "und"), wire("nacht", "und"), wire("und", "nachlauf"), wire("nachlauf", "licht")],
  },
  {
    key: "heating",
    icon: "mdi:radiator",
    category: "heating",
    nodes: [
      n("zeit", "time_window", 0, 0, { start: time("06:00"), end: time("22:00") }),
      n("urlaub", "entity", 0, 140, { entity_id: null, mode: "on_like" }),
      n("nicht_urlaub", "not", 200, 140),
      n("und", "gate", 400, 60, { mode: "and" }),
      n("heizung", "climate_out", 600, 60, { target: empty(), on: { hvac_mode: "heat", temperature: 21 }, off: { hvac_mode: "heat", temperature: 17 } }),
    ],
    edges: [wire("zeit", "und"), wire("urlaub", "nicht_urlaub"), wire("nicht_urlaub", "und"), wire("und", "heizung")],
  },
];
