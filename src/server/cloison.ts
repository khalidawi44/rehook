import { db, getSettings, now, parseChannels, saveSettings } from "./db.js";
import { listPacks } from "./packs/index.js";

// 20/12/2026 (Fabrice : « les comptes suivis ne sont pas cloisonnés ») : les comptes du pack GTA 6 étaient suivis dans
// « Galerie des conneries », et son compte perso aussi dans GTA 6. Chaque compte d'un pack revient dans SA chaîne seule,
// le compte perso seulement dans « Galerie des conneries », et leurs vidéos suivent. Une fois.
export const CLOISON = "cloisonnement-comptes-20261220";
export function cloisonnementComptes(log: (l: string) => void): string[] {
  const s = getSettings();
  saveSettings({ done: [...s.done, CLOISON] });
  const has = (id: string) => s.channels.some((c) => c.id === id);
  const perso = s.channels.find((c) => c.name.toLowerCase() === "galerie des conneries")?.id;
  const home: Record<string, string | undefined> = { gta6: "gta-6", miftah: "miftah", "humour-fr": perso, "sexy-femme": perso, "musique-viking": perso };
  const want = new Map<string, string>(); // "plateforme:pseudo" -> chaîne
  for (const p of listPacks()) {
    const ch = home[p.name];
    if (!ch || !has(ch)) continue;
    for (const h of p.accounts) want.set("tiktok:" + h.toLowerCase(), ch);
    for (const y of p.youtube ?? []) want.set("youtube:" + y.handle.toLowerCase(), ch);
  }
  const mine = (process.env.NICHE_MY_HANDLE ?? "galeriedesconneries").replace(/^@/, "").toLowerCase();
  if (perso) want.set("tiktok:" + mine, perso);
  const out: string[] = [];
  for (const a of db.prepare("SELECT id, platform, handle, channels FROM accounts WHERE followed = 1").all() as { id: number; platform: string; handle: string; channels: string }[]) {
    const ch = want.get(a.platform + ":" + a.handle.toLowerCase());
    if (!ch) continue;
    const cur = parseChannels(a.channels);
    if (cur.length === 1 && cur[0] === ch) continue;
    db.prepare("UPDATE accounts SET channels = ?, followed = 1, updated_at = ? WHERE id = ?").run(JSON.stringify([ch]), now(), a.id);
    const n = Number(db.prepare("UPDATE videos SET channel_id = ? WHERE account_id = ? AND channel_id <> ?").run(ch, a.id, ch).changes);
    out.push(`@${a.handle} (${a.platform}) : ${cur.join(", ") || "aucune"} -> ${ch}${n ? `, ${n} vidéo(s)` : ""}`);
  }
  // Réglages : le pack GTA 6 avait aussi écrit ses hashtags, recherches et sujet dans les autres chaînes (le chargement
  // écrivait dans la chaîne active à la fin, pas dans celle du début). On les retire partout sauf dans GTA 6.
  const gta = listPacks().find((p) => p.name === "gta6");
  if (gta) {
    const lc = (x: string) => x.toLowerCase();
    const H = new Set(gta.hashtags.map(lc)), K = new Set((gta.keywords ?? []).map(lc)), T = new Set((gta.topic ?? []).map(lc));
    const s2 = getSettings();
    for (const c of s2.channels) {
      if (c.id === "gta-6") continue;
      const h = c.hashtags.filter((x) => !H.has(lc(x))), k = (c.keywords ?? []).filter((x) => !K.has(lc(x))), t = (c.topic ?? []).filter((x) => !T.has(lc(x)));
      const pk = (c.packLoaded ?? "").split(",").filter((x) => x && x !== "gta6").join(",");
      if (h.length !== c.hashtags.length || k.length !== (c.keywords ?? []).length || t.length !== (c.topic ?? []).length || pk !== (c.packLoaded ?? "")) {
        out.push(`réglages de « ${c.name} » : ${c.hashtags.length - h.length} hashtag(s), ${(c.keywords ?? []).length - k.length} recherche(s) et ${(c.topic ?? []).length - t.length} mot(s) du sujet GTA retirés`);
        c.hashtags = h;
        c.keywords = k;
        c.topic = t;
        c.packLoaded = pk;
      }
    }
    saveSettings({ channels: s2.channels });
  }
  log(`cloisonnement des comptes suivis : ${out.length} compte(s) remis dans leur chaîne` + (out.length ? " : " + out.join(" ; ") : ""));
  return out;
}

