// Aufbereitung der Bilanz (energy/balance) für die Karte: Zeilen, Balken, Zeitraum-Text (Tests in model.test.ts).
// Gerechnet hat der Kern (energy_balance); hier wird nur ausgewählt und sortiert.
import type { EnergyNode } from "../../shared/types.ts";

export const PERIODS = ["day", "week", "month", "year"] as const;
export type Period = (typeof PERIODS)[number];

export interface BalanceNode {
  in: number | null;
  out: number | null;
  untracked: number | null;
  complete: boolean;
  previous_in: number | null;
  change_pct: number | null;
}
export interface BalanceResult {
  start: string;
  end: string;
  balance: { nodes: Record<string, BalanceNode>; total: { in: number | null; out: number | null } };
}

export interface Row extends BalanceNode {
  id: string;
  name: string;
  kind: string;
}

/** Knoten der Bilanz in der Reihenfolge der Konfiguration, mit Namen. */
export function balanceRows(nodes: EnergyNode[], balance: BalanceResult["balance"]): Row[] {
  return nodes.filter((n) => balance.nodes[n.id]).map((n) => ({ id: n.id, name: n.name || n.id, kind: n.kind, ...balance.nodes[n.id] }));
}

/** Zeilen der Tabelle: nur Knoten mit einem Wert. */
export const tableRows = (rows: Row[]): Row[] => rows.filter((r) => r.in !== null || r.out !== null || r.untracked !== null);

const CONSUMERS = new Set(["building", "consumer", "heating_circuit", "dhw", "group"]);
const PRODUCERS = new Set(["pv", "generator", "boiler"]);

export interface Bar {
  id: string;
  name: string;
  value: number;
  type: "in" | "out" | "rest";
}

/** Balken je Gebäude/Verbraucher (Verbrauch), Erzeuger (Erzeugung) und „nicht erfasst“ je Eltern-Knoten, absteigend.
 * Ohne Gebäude und Erzeuger mit Wert: alle Knoten mit Verbrauch. */
export function bars(rows: Row[]): Bar[] {
  const list: Bar[] = [];
  for (const r of rows) {
    if (CONSUMERS.has(r.kind) && (r.in ?? 0) > 0) list.push({ id: r.id, name: r.name, value: r.in!, type: "in" });
    if (PRODUCERS.has(r.kind) && (r.out ?? 0) > 0) list.push({ id: r.id, name: r.name, value: r.out!, type: "out" });
  }
  if (!list.length) for (const r of rows) if ((r.in ?? 0) > 0) list.push({ id: r.id, name: r.name, value: r.in!, type: "in" });
  for (const r of rows) if ((r.untracked ?? 0) > 0) list.push({ id: r.id, name: r.name, value: r.untracked!, type: "rest" });
  return list.sort((a, b) => b.value - a.value);
}

/** Namen der Knoten, bei denen nicht alle Abnehmer einen Wert haben. */
export const incomplete = (rows: Row[]): string[] => rows.filter((r) => !r.complete).map((r) => r.name);

/** Zeitraum als Text in der Zeitzone von HA (wie das Backend rechnet); `end` ist exklusiv. */
export function rangeLabel(period: Period, start: string, end: string, lang: string, timeZone?: string): string {
  const from = new Date(start);
  const to = new Date(new Date(end).getTime() - 1);
  const opts: Record<Period, Intl.DateTimeFormatOptions> = {
    day: { weekday: "short", day: "numeric", month: "short", year: "numeric" },
    week: { day: "numeric", month: "short", year: "numeric" },
    month: { month: "long", year: "numeric" },
    year: { year: "numeric" },
  };
  const format = new Intl.DateTimeFormat(lang, { ...opts[period], timeZone });
  return period === "week" ? format.formatRange(from, to) : format.format(from);
}

/** Änderung zum Vorzeitraum: +12 %, −5 % (ganze Prozent). */
export function changeText(pct: number, lang: string): string {
  const rounded = Math.round(pct);
  return `${rounded > 0 ? "+" : rounded < 0 ? "−" : "±"}${new Intl.NumberFormat(lang).format(Math.abs(rounded))} %`;
}
