// Packs de démarrage : comptes à suivre, hashtags, et quelques vidéos à importer
// pour que la veille ait de la matière dès le premier lancement.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { db, getSettings, saveSettings, setFollow, upsertAccount } from "../db.js";
import { fetchTikTokProfile } from "../providers/tiktok-page.js";
import { importUrls } from "../collector.js";
import { removeDemo } from "../providers/demo.js";

const here = path.dirname(fileURLToPath(import.meta.url));

export type Pack = { name: string; title: string; description: string; accounts: string[]; youtube?: { handle: string; channelId: string; title: string }[]; topic?: string[]; hashtags: string[]; keywords?: string[]; videos: string[] };

const uniq = (xs: string[]) => [...new Set(xs.map((x) => x.trim().toLowerCase()).filter(Boolean))];

export function listPacks(): Pack[] {
  return fs
    .readdirSync(here)
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(fs.readFileSync(path.join(here, f), "utf8")) as Pack);
}

export function getPack(name: string): Pack | null {
  return listPacks().find((p) => p.name === name) ?? null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Charge un pack. `replace` : remplace hashtags et mots-clés au lieu de les ajouter aux existants. */
/** Charge un pack dans UNE chaîne (par défaut la chaîne active au moment de l'appel). La chaîne est fixée dès le début :
 * changer de chaîne pendant le chargement (ou une autre tâche qui le fait) ne fait plus atterrir les comptes ailleurs
 * (Fabrice, 20/12/2026 : comptes GTA 6 retrouvés dans « Galerie des conneries »). */
export async function loadPack(name: string, log: (l: string) => void, replace = false, channelId?: string): Promise<{ accounts: number; videos: number; errors: string[] }> {
  const pack = getPack(name);
  if (!pack) throw new Error("Pack inconnu : " + name);
  removeDemo();
  const s0 = getSettings();
  const target = channelId && s0.channels.some((c) => c.id === channelId) ? channelId : s0.activeChannel;
  const tch = s0.channels.find((c) => c.id === target)!;
  const before = { hashtags: tch.hashtags ?? [], keywords: tch.keywords ?? [], topic: tch.topic ?? [], packLoaded: tch.packLoaded ?? "" };
  let accounts = 0;
  for (const handle of pack.accounts) {
    let info: Parameters<typeof upsertAccount>[0] = { handle };
    try {
      info = await fetchTikTokProfile(handle);
    } catch (e) {
      log(`pack : profil @${handle} : ${(e as Error).message}`);
    }
    const acc = upsertAccount(info);
    setFollow(acc.id, target, true);
    accounts++;
    await sleep(700);
  }
  // Chaînes YouTube du pack (identifiants vérifiés, pas d'appel réseau nécessaire).
  for (const yt of pack.youtube ?? []) {
    const acc = upsertAccount({ handle: yt.handle, nickname: yt.title }, "youtube");
    db.prepare("UPDATE accounts SET external_id = ? WHERE id = ?").run(yt.channelId, acc.id);
    setFollow(acc.id, target, true);
    accounts++;
  }
  {
    const s = getSettings();
    const ch = s.channels.find((c) => c.id === target);
    if (ch) {
      ch.hashtags = replace ? uniq(pack.hashtags) : uniq([...before.hashtags, ...pack.hashtags]);
      ch.keywords = replace ? uniq(pack.keywords ?? []) : uniq([...before.keywords, ...(pack.keywords ?? [])]);
      ch.topic = pack.topic ?? (replace ? [] : before.topic);
      ch.packLoaded = replace || !before.packLoaded ? name : uniq([...before.packLoaded.split(","), name]).join(",");
      saveSettings({ channels: s.channels });
    }
  }
  const r = await importUrls(pack.videos, target);
  log(`pack ${name} : ${accounts} compte(s) suivi(s), ${r.ok} vidéo(s) importée(s)`);
  return { accounts, videos: r.ok, errors: r.errors };
}
