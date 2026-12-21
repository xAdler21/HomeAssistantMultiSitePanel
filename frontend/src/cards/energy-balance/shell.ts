// Hülle der Bilanzkarte (ohne Lit), Inhalt lazy aus card.ts.
import { LazyEnergyCard, type EnergyCardKind } from "../energy-flow/shell.ts";

export class EnergyBalanceCard extends LazyEnergyCard {
  static kind: EnergyCardKind = "balance";
  static content = "multisite-energy-balance-card-content";
  static load = () => import("./card.ts");
}
