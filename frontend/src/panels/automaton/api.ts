// Websocket-Befehle und Dienst des Automaton (docs/architektur.md 3); shared/ws.ts bleibt unverändert.
import type { HomeAssistant, Issue } from "../../shared/types.ts";
import type { BlockDef, Circuit, LogEntry, Summary, Values } from "./logic.ts";

const P = "multisite_panel/automaton/";

export const listCircuits = (hass: HomeAssistant) => hass.callWS<{ circuits: Summary[]; catalog: BlockDef[] }>({ type: `${P}list` });

export const getCircuit = (hass: HomeAssistant, id: string) => hass.callWS<{ circuit: Circuit; issues: Issue[] }>({ type: `${P}get`, circuit_id: id });

export const saveCircuit = (hass: HomeAssistant, circuit: Circuit) => hass.callWS<{ circuit: Circuit; issues: Issue[] }>({ type: `${P}save`, circuit });

export const setCircuitEnabled = (hass: HomeAssistant, id: string, enabled: boolean) => hass.callWS<null>({ type: `${P}set_enabled`, circuit_id: id, enabled });

export const deleteCircuit = (hass: HomeAssistant, id: string) => hass.callWS<null>({ type: `${P}delete`, circuit_id: id });

/** Live-Werte und Log: zuerst vollständig, dann nur Änderungen */
export const subscribeCircuit = (hass: HomeAssistant, id: string, onEvent: (event: { values?: Values; log?: LogEntry[] }) => void) =>
  hass.connection.subscribeMessage(onEvent, { type: `${P}subscribe`, circuit_id: id });

/** Virtueller Tastendruck im laufenden Schaltplan */
export const pressButton = (hass: HomeAssistant, circuit: string, node: string) => hass.callService("multisite_panel", "automaton_trigger_button", { circuit, node });

export const listLabels = (hass: HomeAssistant) => hass.callWS<{ label_id: string; name: string }[]>({ type: "config/label_registry/list" });
