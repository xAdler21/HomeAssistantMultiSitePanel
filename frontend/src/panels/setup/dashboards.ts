// Bereich „Dashboards“: beliebig viele, jedes mit Handy- und PC-Version. Liegt im Entwurf der Standorte; nach dem
// Speichern bekommt jedes seinen Eintrag in der Seitenleiste von HA (shared/ha-dashboards.ts).
import { html, nothing } from "lit";
import { createHaDashboard, deleteHaDashboard, haDashboards, orphans, showing, syncHaDashboards, UrlTaken, type HaDashboard } from "../../shared/ha-dashboards.ts";
import type { Dashboard, Device, HomeAssistant, Profile, SitesConfig } from "../../shared/types.ts";
import { apiError } from "../../shared/ws.ts";
import { checkbox } from "./energy/ui.ts";
import { choices, createRow, editHead, field, group, issueBadge, pickList, textInput, type PickItem } from "./form.ts";
import { iconInput } from "./icon-picker.ts";
import type { SetupPanel } from "./index.ts";
import { suggestId } from "./logic.ts";
import { tx, type SetupKey } from "./texts.ts";

const DEVICES = { phone: "mdi:cellphone", desktop: "mdi:monitor" } as const satisfies Record<Device, string>;
// wie PAGES und START_BLOCKS in rust/sites/src/model.rs
const PAGES: readonly (readonly [id: string, icon: string, text: SetupKey])[] = [
  ["start", "mdi:home", "setup.dash.page.start"],
  ["orte", "mdi:map-marker-multiple", "setup.dash.page.places"],
  ["alle-lichter", "mdi:lightbulb", "setup.dash.page.lights"],
  ["alle-zugaenge", "mdi:door-closed-lock", "setup.dash.page.access"],
  ["strom", "mdi:flash", "setup.dash.page.electricity"],
  ["waerme", "mdi:fire", "setup.dash.page.heat"],
];
const BLOCKS: readonly (readonly [id: string, icon: string, text: SetupKey, note?: SetupKey])[] = [
  ["greeting", "mdi:hand-wave-outline", "setup.dash.block.greeting"],
  ["weather", "mdi:weather-partly-cloudy", "setup.dash.block.weather"],
  ["sites", "mdi:home-group", "setup.dash.block.sites"],
  ["favorites", "mdi:star-outline", "setup.dash.block.favorites"],
  ["alerts", "mdi:alert-outline", "setup.dash.block.alerts"],
  ["outdoor", "mdi:thermometer", "setup.dash.block.outdoor", "setup.dash.block.outdoor_note"],
  ["panic", "mdi:alarm-light", "setup.dash.block.panic", "setup.dash.block.panic_note"],
  ["all_off", "mdi:power", "setup.dash.block.all_off", "setup.dash.block.all_off_note"],
  ["electricity", "mdi:flash", "setup.dash.block.electricity"],
  ["heat", "mdi:fire", "setup.dash.block.heat"],
  ["plans", "mdi:floor-plan", "setup.dash.block.plans"],
];

/** Seiten, Standorte und Abschnitte gibt es nur in Multi-Site, nicht in HA */
const GONE: SetupKey = "setup.dash.gone";

export const currentDashboard = (p: SetupPanel): Dashboard => p.draft.dashboards[Math.min(p.dash, p.draft.dashboards.length - 1)];

export const loadLinks = async (p: SetupPanel): Promise<void> => {
  p.links = await haDashboards(p.hass).catch(() => undefined);
};

const linksOf = (p: SetupPanel, id: string): HaDashboard[] => showing(p.links ?? [], id, p.saved?.dashboards[0]?.id);
const failed = (h: HomeAssistant, err: unknown) =>
  err instanceof UrlTaken ? tx(h, "setup.dash.url_taken", { url: err.message }) : tx(h, "setup.dash.sync_failed", { message: apiError(err).message });

let last = Promise.resolve();
/** Nach Speichern und Import: Seitenleiste von HA nachziehen, einer nach dem anderen (zweimal schnell gespeichert). */
export const syncAfterSave = (p: SetupPanel, old: SitesConfig, saved: SitesConfig): Promise<void> => (last = last.then(() => sync(p, old, saved)));

async function sync(p: SetupPanel, old: SitesConfig, saved: SitesConfig): Promise<void> {
  p.links = undefined; // solange bietet die Seite kein Anlegen an
  const errors = await syncHaDashboards(p.hass, old.dashboards, saved.dashboards).catch((err: unknown) => [err]);
  if (errors?.length) p.toast(errors.map((err) => failed(p.hass, err)).join(" "), true);
  await loadLinks(p);
  if (errors) p.reloadPhone();
}

export function renderDashboards(p: SetupPanel) {
  const h = p.hass;
  const list = p.draft.dashboards;
  const i = Math.min(p.dash, list.length - 1);
  const choose = (k: number) => {
    p.dash = k;
    p.confirm = null;
  };
  const add = (name: string) => {
    const id = suggestId(name, list.map((d) => d.id), "dashboard");
    p.edit({ ...p.draft, dashboards: [...list, { ...p.defaults!.dashboards[0], id, name, icon: "mdi:view-dashboard" }] });
    choose(list.length);
  };
  const drop = async (x: HaDashboard) => {
    await deleteHaDashboard(h, x).catch((err: unknown) => p.toast(tx(h, "setup.dash.orphan_failed", { message: apiError(err).message }), true));
    await loadLinks(p);
  };
  return html`
    <section class="card">
      <h2>${tx(h, "setup.nav.dashboards")}</h2>
      <p class="help">${tx(h, "setup.dash.intro")}</p>
      ${choices(
        list.map((d, k) => ({
          id: String(k),
          label: d.name || tx(h, "setup.sites.unnamed"),
          icon: d.icon,
          note: linksOf(p, d.id).map((x) => `/${x.url_path ?? "lovelace"}`).join(" · ") || (p.links ? tx(h, "setup.dash.not_linked") : ""),
          badge: issueBadge(p, p.issues.filter((x) => x.path.startsWith(`dashboards[${k}]`))),
        })),
        String(i),
        (id) => choose(Number(id)),
      )}
      ${orphans(p.links ?? [], p.saved?.dashboards ?? []).map(
        (x) => html`<div class="toolbar">
          <span class="msg warning grow">${tx(h, "setup.dash.orphan", { name: x.title, url: `/${x.url_path}` })}</span>
          <button class="btn" @click=${() => void drop(x)}><ha-icon icon="mdi:delete-outline"></ha-icon>${tx(h, "setup.dash.orphan_remove")}</button>
        </div>`,
      )}
      ${createRow(p, tx(h, "setup.dash.new"), add)}
    </section>
    ${dashboardForm(p, i)}
  `;
}

function dashboardForm(p: SetupPanel, i: number) {
  const h = p.hass;
  const dashboard = p.draft.dashboards[i];
  const path = `dashboards[${i}]`;
  const set = (patch: Partial<Dashboard>, key?: string) =>
    p.edit({ ...p.draft, dashboards: p.draft.dashboards.map((d, k) => (k === i ? { ...d, ...patch } : d)) }, key);
  const isSaved = !!p.saved?.dashboards.some((d) => d.id === dashboard.id);
  const links = isSaved ? linksOf(p, dashboard.id) : [];
  const remove = () => {
    p.edit({ ...p.draft, dashboards: p.draft.dashboards.filter((_, k) => k !== i) });
    p.dash = Math.max(0, i - 1);
    p.confirm = null;
  };
  const link = async () => {
    p.links = undefined; // Knopf weg: sonst legt ein Doppelklick zweimal an
    try {
      await createHaDashboard(h, dashboard);
      p.toast(tx(h, "setup.created", { name: dashboard.name }));
    } catch (err) {
      p.toast(failed(h, err), true);
    }
    await loadLinks(p);
    p.reloadPhone();
  };
  const asking = p.confirm === `dash:${i}`;
  const gone = links.filter((x) => x.id).map((x) => `„${x.title}“`);
  return html`<section class="card edit">
    ${editHead(
      p,
      dashboard.icon || "mdi:home",
      dashboard.name || tx(h, "setup.sites.unnamed"),
      "",
      asking || p.draft.dashboards.length < 2
        ? nothing
        : html`<button class="btn danger" @click=${() => (p.confirm = `dash:${i}`)}><ha-icon icon="mdi:delete-outline"></ha-icon>${tx(h, "setup.delete")}</button>`,
    )}
    ${asking
      ? html`<div class="confirm" role="alert">
          <span class="grow"
            >${tx(h, "setup.dash.delete_confirm", { name: dashboard.name || dashboard.id })}${gone.length ? ` ${tx(h, "setup.dash.delete_linked", { names: gone.join(", ") })}` : ""}</span
          >
          <button class="btn danger" @click=${remove}>${tx(h, "setup.delete")}</button>
          <button class="btn" @click=${() => (p.confirm = null)}>${tx(h, "common.cancel")}</button>
        </div>`
      : nothing}
    <div class="grid2">
      ${field(p, `${path}.name`, tx(h, "setup.sites.name"), textInput(dashboard.name, (name) => set({ name }, `${path}.name`)))}
      ${field(p, `${path}.icon`, tx(h, "setup.sites.icon"), iconInput(h, dashboard.icon, "mdi:home", (icon) => set({ icon })))}
    </div>
    ${!isSaved
      ? html`<p class="help">${tx(h, "setup.dash.on_save")}</p>`
      : links.length
        ? html`<div class="toolbar">${links.map((x) => html`<a class="btn" href="/${x.url_path ?? "lovelace"}"><ha-icon icon="mdi:open-in-app"></ha-icon>${tx(h, "setup.dash.open", { url: `/${x.url_path ?? "lovelace"}` })}</a>`)}</div>`
        : p.links
          ? html`<div class="toolbar"><span class="help grow">${tx(h, "setup.dash.not_linked_help")}</span><button class="btn" @click=${link}><ha-icon icon="mdi:plus"></ha-icon>${tx(h, "setup.dash.link")}</button></div>`
          : nothing}
    <div class="tabs" role="tablist">
      ${(Object.keys(DEVICES) as Device[]).map(
        (d) => html`<button role="tab" aria-selected=${d === p.device ? "true" : "false"} @click=${() => (p.device = d)}>
          <ha-icon .icon=${DEVICES[d]}></ha-icon>${tx(h, `setup.dash.${d}`)}${issueBadge(p, p.issues.filter((x) => x.path.startsWith(`${path}.${d}.`)))}
        </button>`,
      )}
    </div>
    ${profileForm(p, `${path}.${p.device}`, dashboard[p.device], (patch) => set({ [p.device]: { ...dashboard[p.device], ...patch } }))}
  </section>`;
}

function profileForm(p: SetupPanel, path: string, profile: Profile, set: (patch: Partial<Profile>) => void) {
  const h = p.hass;
  const sites = p.draft.sites.map((s): PickItem => ({ id: s.id, label: s.name || s.id, icon: s.icon }));
  const items = (list: typeof BLOCKS): PickItem[] => list.map(([id, icon, text, note]) => ({ id, icon, label: tx(h, text), note: note && tx(h, note) }));
  const setPages = (pages: string[]) => {
    if (pages.length) set({ pages });
    else p.toast(tx(h, "setup.dash.one_page"), true); // Auswahl bleibt, wie sie war
  };
  return html`
    <p class="help">${tx(h, `setup.dash.${p.device}_help`)}</p>
    ${group(p, `${path}.pages`, tx(h, "setup.dash.pages"), pickList(p, [...items(PAGES), ...sites], profile.pages, setPages, true, GONE), tx(h, "setup.dash.pages_help"))}
    ${checkbox(profile.bar, (bar) => set({ bar }), tx(h, "setup.dash.bar"), tx(h, "setup.dash.bar_help"))}
    ${profile.bar ? checkbox(profile.labels, (labels) => set({ labels }), tx(h, "setup.dash.labels")) : nothing}
    ${group(p, `${path}.sites`, tx(h, "setup.nav.sites"), pickList(p, sites, profile.sites, (v) => set({ sites: v }), false, GONE), tx(h, "setup.dash.sites_help"))}
    ${group(p, `${path}.start`, tx(h, "setup.dash.start"), pickList(p, items(BLOCKS), profile.start, (start) => set({ start }), true, GONE), tx(h, "setup.dash.start_help"))}
    <button class="btn" @click=${() => p.goto("general")}><ha-icon icon="mdi:tune-variant"></ha-icon>${tx(h, "setup.dash.block.settings")}</button>
  `;
}
