// Suche in der Symbolliste von HA (/static/mdi/iconList.json, dieselbe wie in ha-icon-picker).
export interface Icon {
  name: string;
  keywords?: string[];
}

/** Jedes Wort muss in Name oder Stichwort vorkommen; der genaue Name und ganze Wörter im Namen zuerst, dann kurze Namen. */
export function searchIcons(icons: readonly Icon[], text: string): string[] {
  const query = text.trim().toLowerCase().replace(/^mdi:/, "");
  const words = query.split(/[\s-]+/).filter(Boolean);
  const rank = (icon: Icon, word: string): number => {
    if (icon.name.split("-").includes(word)) return 1;
    if (icon.keywords?.includes(word)) return 2;
    if (icon.name.includes(word)) return 3;
    return icon.keywords?.some((k) => k.includes(word)) ? 4 : 0;
  };
  return icons
    .map((icon) => ({ name: icon.name, ranks: words.map((w) => rank(icon, w)) }))
    .filter((x) => x.ranks.every(Boolean))
    .map((x) => ({ name: x.name, rank: x.ranks.reduce((a, b) => a + b, 0) }))
    .sort((a, b) => +(b.name === query) - +(a.name === query) || a.rank - b.rank || (words.length ? a.name.length - b.name.length : 0) || a.name.localeCompare(b.name))
    .map((x) => `mdi:${x.name}`);
}

let list: Promise<Icon[]> | undefined;
export const loadIcons = (): Promise<Icon[]> =>
  (list ??= fetch("/static/mdi/iconList.json")
    .then((r) => (r.ok ? (r.json() as Promise<Icon[]>) : Promise.reject(new Error(`HTTP ${r.status}`))))
    .catch((err: unknown) => {
      list = undefined; // beim nächsten Öffnen noch einmal versuchen
      throw err;
    }));
