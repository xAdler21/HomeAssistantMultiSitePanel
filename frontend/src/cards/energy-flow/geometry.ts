// Zeichnen des Flussbilds: Kurven, Linienstärke, Tempo der Punkte, Farben (Tests in geometry.test.ts).
// Die Lage der Knoten rechnet der Kern (energy_layout), hier nur die Darstellung.

/** Knotengröße wie msp_energy::layout (NODE_W, NODE_H). */
export const NODE_W = 160;
export const NODE_H = 64;
/** Abstand von Knoten zu Knoten wie msp_energy::layout (NODE + GAP) */
const PITCH_X = 240;
const PITCH_Y = 88;

export interface Point {
  x: number;
  y: number;
}
export interface Picture {
  at: Record<string, Point>;
  /** Knotengröße */
  w: number;
  h: number;
  width: number;
  height: number;
}

/** Handy: dasselbe Bild auf die Kartenbreite gestaucht, niedrigere Knoten, ohne die leeren Reihen oben und unten.
 *  `shown`: wirklich gezeichnete Knoten. Sehr viele Ebenen werden breiter als die Karte, die verkleinert das Bild dann. */
export function compact(at: Record<string, Point>, shown: readonly string[], width: number): Picture {
  const points = shown.map((id) => at[id]);
  const columns = Math.max(...points.map((p) => p.x)) / PITCH_X + 1;
  const top = Math.min(...points.map((p) => p.y));
  const gap = columns > 3 ? 18 : 30;
  const w = columns > 1 ? Math.min(150, Math.max(72, (width - gap * (columns - 1)) / columns)) : width;
  const step = columns > 1 ? Math.max(w + gap, (width - w) / (columns - 1)) : 0;
  const h = 40;
  const placed = Object.fromEntries(shown.map((id) => [id, { x: (at[id].x / PITCH_X) * step, y: ((at[id].y - top) / PITCH_Y) * (h + 6) }]));
  const all = Object.values(placed);
  return { at: placed, w, h, width: Math.max(...all.map((p) => p.x)) + w, height: Math.max(...all.map((p) => p.y)) + h };
}

/** Kurve vom rechten Rand des Quellknotens zum linken Rand des Ziels (x/y = linke obere Ecke). */
export function edgePath(from: Point, to: Point, w = NODE_W, h = NODE_H): string {
  const x1 = from.x + w;
  const y1 = from.y + h / 2;
  const x2 = to.x;
  const y2 = to.y + h / 2;
  // Hand-Positionen können das Ziel links vom Quellknoten setzen: dann weiter ausholen statt einer Schleife nach innen
  const c = Math.max(x2 > x1 ? 0 : 40, Math.abs(x2 - x1) / 2);
  return `M${x1} ${y1}C${x1 + c} ${y1} ${x2 - c} ${y2} ${x2} ${y2}`;
}

/** Linienstärke 1,5–8 px, wächst mit der Wurzel des Anteils an der größten Leistung; unbekannt: dünn. */
export function strokeWidth(power: number | null, max: number): number {
  if (power === null || max <= 0) return 1.5;
  return 1.5 + 6.5 * Math.sqrt(Math.min(1, Math.abs(power) / max));
}

/** Sekunden je Punktabstand: 2,5 s bei kleiner bis 0,5 s bei größter Leistung. */
export function dotSeconds(power: number, max: number): number {
  const share = max > 0 ? Math.min(1, Math.abs(power) / max) : 0;
  return Math.round((2.5 - 2 * Math.sqrt(share)) * 100) / 100;
}

/** Text auf n Zeichen kürzen (SVG kennt kein text-overflow). */
export const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** Farbe je Medium: HA-Energiefarben (color.globals.ts), Öl und Holz ohne HA-Variable. */
export const MEDIUM_COLOR: Record<string, string> = {
  electricity: "var(--energy-grid-consumption-color, #488fc2)",
  heat: "var(--energy-heat-color, #e65100)",
  gas: "var(--energy-gas-color, #8e021b)",
  oil: "var(--msp-energy-oil-color, #6d4c41)",
  wood: "var(--msp-energy-wood-color, #8d6e63)",
  water: "var(--energy-water-color, #00bcd4)",
};
