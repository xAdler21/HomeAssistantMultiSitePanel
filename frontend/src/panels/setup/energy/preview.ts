// Vorschau rechts: die Flusskarte, wenn sie geladen ist, sonst ein schlichtes Bild aus energy_layout (Rust-Kern).
import { html, nothing, svg } from "lit";
import type { EnergyConfig, Medium } from "../../../shared/types.ts";
import { apiError } from "../../../shared/ws.ts";
import { messages } from "../form.ts";
import type { SetupPanel } from "../index.ts";
import { MEDIA } from "./logic.ts";
import { es } from "./state.ts";
import { te } from "./texts.ts";

interface Layout {
  nodes: Record<string, { x: number; y: number; layer: number }>;
  width: number;
  height: number;
}

type FlowCard = HTMLElement & { hass?: unknown; energy?: EnergyConfig; setConfig?(config: Record<string, unknown>): void };

// Maße aus docs/energie.md (Layout)
const W = 160;
const H = 64;
const short = (text: string, n: number) => (text.length > n ? `${text.slice(0, n - 1)}…` : text);

export function renderFlowPreview(p: SetupPanel) {
  const s = es(p);
  const h = p.hass;
  const cfg = s.hist?.present;
  if (!cfg?.nodes.length || !p.core) return nothing;
  const selected = cfg.nodes[Math.min(s.node, cfg.nodes.length - 1)];
  const medium: Medium = selected?.medium ?? ((s.medium || cfg.nodes[0].medium) as Medium);
  const title = html`<h2>${te(h, "setup.energy.preview", { medium: te(h, `setup.energy.medium.${medium}`) })}</h2>`;
  if (!MEDIA.includes(medium)) return nothing;

  const Card = customElements.get("multisite-energy-flow-card");
  if (Card) {
    const el = (s.flow ??= new Card() as FlowCard) as FlowCard;
    // die Karte füllt im Dashboard ihre Zelle (height: 100%); hier steht sie unter der Überschrift
    el.style.height = "auto";
    el.hass = h;
    el.energy = cfg;
    if (s.flowMedium !== medium) {
      el.setConfig?.({ type: "custom:multisite-energy-flow-card", medium });
      s.flowMedium = medium;
    }
    return html`<section class="card preview">${title}${el}</section>`;
  }

  let layout: Layout;
  try {
    layout = JSON.parse(p.core.energy_layout(JSON.stringify(cfg), JSON.stringify({ medium }))) as Layout;
  } catch (err) {
    const e = apiError(err);
    const errors = e.issues.filter((i) => i.level === "error");
    return html`<section class="card preview">
      ${title}
      <p class="help">${e.code === "invalid" ? te(h, "setup.energy.preview_errors") : e.message}</p>
      ${messages(errors)}
    </section>`;
  }
  const index = new Map(cfg.nodes.map((n, k) => [n.id, k]));
  const pos = (id: string) => layout.nodes[id];
  const link = (a: { x: number; y: number }, b: { x: number; y: number }, cls = "") => {
    const [x1, y1, x2, y2] = [a.x + W, a.y + H / 2, b.x, b.y + H / 2];
    const mx = (x1 + x2) / 2;
    return svg`<path class=${cls} d="M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}"></path>`;
  };
  const choose = (id: string) => {
    s.node = index.get(id) ?? s.node;
    p.confirm = null;
    p.requestUpdate();
  };
  const ids = Object.keys(layout.nodes);
  return html`<section class="card preview">
    ${title}
    <div style="overflow-x: auto"><svg class="flow" style="width: ${layout.width * 0.75}px; min-width: 100%" viewBox="-4 -4 ${layout.width + 8} ${layout.height + 8}" role="img" aria-label=${te(h, "setup.energy.preview_label")}>
      ${cfg.edges.filter((e) => pos(e.from) && pos(e.to)).map((e) => link(pos(e.from), pos(e.to)))}
      ${ids.filter((id) => id.startsWith("rest:") && pos(id.slice(5))).map((id) => link(pos(id.slice(5)), pos(id), "rest"))}
      ${ids.map((id) => {
        const { x, y } = pos(id);
        if (id.startsWith("rest:")) {
          return svg`<g class="rest"><rect x=${x} y=${y} width=${W} height=${H} rx="10"></rect><text class="sub" x=${x + 12} y=${y + 37}>${te(h, "setup.energy.untracked")}</text></g>`;
        }
        const node = cfg.nodes[index.get(id) ?? -1];
        if (!node) return nothing;
        const open = node.measurement === "none" || node.measurement === "planned";
        return svg`<g class="node ${open ? "open" : ""} ${node === selected ? "selected" : ""}" @click=${() => choose(id)}>
          <title>${node.name || id}</title>
          <rect x=${x} y=${y} width=${W} height=${H} rx="10"></rect>
          <text x=${x + 12} y=${y + 27}>${short(node.name || id, 17)}</text>
          <text class="sub" x=${x + 12} y=${y + 47}>${short(te(h, `setup.energy.kind.${node.kind}`), 20)}</text>
        </g>`;
      })}
    </svg></div>
    <p class="help">${te(h, "setup.energy.preview_help")}</p>
  </section>`;
}
