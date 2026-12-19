// Cloisonnement des chaînes pour tout ce qui n'est pas dans la base : sons, enregistrements d'écran,
// projets et rendus de montage. Chaque élément porte l'identifiant de sa chaîne (data/channel-tags.json).
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./paths.js";
import { getSettings } from "./db.js";

export type ScopeKind = "music" | "capture" | "project" | "montage" | "visage";
const FILE = path.join(DATA_DIR, "channel-tags.json");
let tags: Record<string, string> | null = null;

function load(): Record<string, string> {
  if (!tags) {
    try {
      tags = JSON.parse(fs.readFileSync(FILE, "utf8")) as Record<string, string>;
    } catch {
      tags = {};
    }
  }
  return tags;
}
const save = () => fs.writeFileSync(FILE, JSON.stringify(load()));
const key = (kind: ScopeKind, id: string) => `${kind}:${id}`;
export const activeChannel = () => getSettings().activeChannel;

/** Range un élément dans une chaîne (par défaut la chaîne active). */
export function tagItem(kind: ScopeKind, id: string, channel = activeChannel()) {
  load()[key(kind, id)] = channel;
  save();
}
export function untagItem(kind: ScopeKind, id: string) {
  delete load()[key(kind, id)];
  save();
}
export const channelOf = (kind: ScopeKind, id: string): string | undefined => load()[key(kind, id)];

/** Ne garde que les éléments de la chaîne active. Un élément encore jamais vu vient d'être créé : il prend la chaîne active. */
export function inActiveChannel<T>(kind: ScopeKind, items: T[], idOf: (t: T) => string): T[] {
  const t = load();
  const active = activeChannel();
  let changed = false;
  const out = items.filter((i) => {
    const k = key(kind, idOf(i));
    if (!t[k]) {
      t[k] = active;
      changed = true;
    }
    return t[k] === active;
  });
  if (changed) save();
  return out;
}

/** Une seule fois : tout ce qui existait avant le cloisonnement est rangé dans la chaîne la plus ancienne. */
export function tagLegacy(kind: ScopeKind, ids: string[], channel: string) {
  const t = load();
  for (const id of ids) t[key(kind, id)] ??= channel;
  save();
}

/** Chaîne supprimée : ses éléments reviennent à la chaîne donnée plutôt que de disparaître. */
export function retagChannel(from: string, to: string) {
  const t = load();
  for (const k of Object.keys(t)) if (t[k] === from) t[k] = to;
  save();
}
