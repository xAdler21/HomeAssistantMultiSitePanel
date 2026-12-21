// Hülle der Heizungskarte (ohne Lit), Inhalt lazy aus card.ts.
import { LazyEnergyCard, type EnergyCardKind } from "../energy-flow/shell.ts";

export class HeatingCard extends LazyEnergyCard {
  static kind: EnergyCardKind = "heating";
  static content = "multisite-heating-card-content";
  static load = () => import("./card.ts");

  getCardSize(): number {
    return 8;
  }
}
