// Équipe Miftâh : une petite équipe réseaux sociaux qui travaille dans Rehook.
// - Veilleur : ce qui marche cette semaine autour du Coran et de l'arabe (pages publiques TikTok).
// - Analyste : les chiffres de @miftahcoran, vidéo par vidéo, et les heures qui marchent le mieux pour CE compte.
// - Stratège : propose les prochains sujets (Claude), à valider.
// - Relecteur : bloque tout ce qui enfreint les règles en dur de Fabrice.
// - Planificateur : met chaque épisode terminé dans la file, au prochain créneau libre.
// - Publieur : à l'heure prévue, et seulement après validation de Fabrice, poste avec le navigateur de Rehook.
import fs from "node:fs";
import path from "node:path";
import express, { type Express } from "express";
import Anthropic from "@anthropic-ai/sdk";
import { DATA_DIR, RENDERS_DIR, renderFile } from "../paths.js";
import { miftahEvents, miftahJobs, type MiftahJob } from "./index.js";
import { browserCollectAccount, browserCollectHashtag } from "../providers/tiktok-browser.js";
import { fetchTikTokProfile } from "../providers/tiktok-page.js";
import { instagramStats, openLoginWindow, publishTo, sessionStatus, type Platform } from "./publier.js";

const DIR = path.join(DATA_DIR, "miftah", "equipe");
const FILE = path.join(DIR, "equipe.json");
const TZ = "Europe/Paris";
export const PLATFORMS: Platform[] = ["tiktok", "instagram", "youtube"];

export type PostStatus = "à valider" | "validé" | "en cours" | "publié" | "partiel" | "bloqué" | "erreur";
export type Post = {
  id: number;
  jobId: number;
  title: string;
  series: string;
  episode: number;
  createdAt: number;
  video: string;
  cover: string | null;
  plannedAt: number;
  platforms: Platform[];
  texts: { tiktok: string; instagram: string; youtubeTitle: string; youtube: string };
  status: PostStatus;
  checks: { ok: boolean; problems: string[]; at: number };
  results: Partial<Record<Platform, { status: "ok" | "erreur"; url?: string; detail: string; at: number; capture?: string }>>;
  validatedAt?: number;
};
type VideoStat = { id: string; url: string; caption: string; postedAt: number | null; views: number; likes: number; comments: number; shares: number; at: number };
type Report = { at: number; text: string };
type State = {
  settings: { handle: string; slots: string[]; days: number[]; platforms: Platform[]; spacingH: number; visible: boolean };
  posts: Post[];
  stats: { at: number; followers: number | null; videos: VideoStat[]; instagram?: { followers: number; following: number; posts: number; items: VideoStat[] } | null }[];
  journal: { at: number; agent: string; text: string }[];
  reports: { veille?: Report; analyse?: Report; strategie?: Report };
  lastRun: Record<string, number>;
};

const DEFAULT: State = {
  // Créneau de départ, sans valeur prouvée pour ce compte : l'analyste propose les vraies heures dès qu'il y a assez de vidéos.
  settings: { handle: "miftahcoran", slots: ["19:00"], days: [0, 1, 2, 3, 4, 5, 6], platforms: ["tiktok", "instagram", "youtube"], spacingH: 20, visible: true },
  posts: [],
  stats: [],
  journal: [],
  reports: {},
  lastRun: {},
};

let st: State = load();
function load(): State {
  try {
    const s = JSON.parse(fs.readFileSync(FILE, "utf8")) as State;
    return { ...DEFAULT, ...s, settings: { ...DEFAULT.settings, ...s.settings }, reports: s.reports ?? {}, lastRun: s.lastRun ?? {} };
  } catch {
    return structuredClone(DEFAULT);
  }
}
function save() {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(FILE + ".tmp", JSON.stringify(st, null, 1));
  fs.renameSync(FILE + ".tmp", FILE);
}
function journal(agent: string, text: string) {
  st.journal.unshift({ at: Date.now(), agent, text });
  st.journal = st.journal.slice(0, 300);
  save();
}

// ---------- heure de Paris ----------
function parisParts(t: number) {
  const f = new Intl.DateTimeFormat("fr-FR", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  const wd = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."].indexOf(p.weekday);
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, wd };
}
/** Instant UTC correspondant à une date et une heure de Paris. */
function parisTime(y: number, m: number, d: number, h: number, mi: number) {
  let t = Date.UTC(y, m - 1, d, h, mi);
  for (let i = 0; i < 2; i++) {
    const p = parisParts(t);
    t += (Date.UTC(y, m - 1, d, h, mi) - Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi));
  }
  return t;
}
export function nextSlot(after = Date.now() + 30 * 60_000, ignoreId?: number): number {
  const slots = [...st.settings.slots].sort();
  const taken = st.posts.filter((p) => p.id !== ignoreId && !["publié", "erreur"].includes(p.status)).map((p) => p.plannedAt);
  const gap = st.settings.spacingH * 3600_000;
  for (let k = 0; k < 60; k++) {
    const day = parisParts(after + k * 86400_000);
    if (!st.settings.days.includes(day.wd)) continue;
    for (const s of slots) {
      const [h, mi] = s.split(":").map(Number);
      const t = parisTime(day.y, day.m, day.d, h, mi);
      if (t < after) continue;
      if (taken.some((x) => Math.abs(x - t) < gap)) continue;
      return t;
    }
  }
  return after + 86400_000;
}

// ---------- textes par réseau ----------
function textsFor(job: MiftahJob): Post["texts"] {
  const d = (job.description ?? "").trim();
  const r = job.request;
  return {
    tiktok: d,
    instagram: d.replace(/https:\/\/miftahcoran\.fr/g, "lien dans la bio (miftahcoran.fr)"),
    youtubeTitle: `${r.title} : ${r.series} ép. ${r.episode} #Shorts`.slice(0, 100),
    youtube: d + (d.includes("#Shorts") ? "" : " #Shorts"),
  };
}

// ---------- relecteur ----------
const APOSTROPHE = /\b(mon|ma|mes)\s+(enfant|enfants|petit|petite|petits|fils|fille|chéri|cher)\b/i;
export async function review(p: Post): Promise<Post["checks"]> {
  const problems: string[] = [];
  const job = miftahJobs().find((j) => j.id === p.jobId);
  if (!fs.existsSync(p.video)) problems.push("Fichier vidéo introuvable : " + p.video);
  if (job) {
    const r = job.request;
    r.scenes.forEach((s, i) => {
      if (s.clip?.kind === "image" || (!s.clip && !s.query.trim())) problems.push(`Scène ${i + 1} : pas une vidéo (image fixe interdite).`);
      if (APOSTROPHE.test(s.text)) problems.push(`Scène ${i + 1} : apostrophe interdite (« mon enfant »…).`);
    });
    if (/\/image\//.test(r.verseQuery)) problems.push("Plan du verset : image fixe interdite.");
    if ((job.credits ?? []).some((c) => /images-assets\.nasa\.gov\/image\/|~large\.jpg|\.jpe?g\b/i.test(c))) problems.push("Une image fixe figure dans les sources de la vidéo.");
    for (const t of [r.question, r.verseIntro, r.next]) if (APOSTROPHE.test(t)) problems.push("Apostrophe interdite dans la fin ou l'intro.");
  } else problems.push("Rendu d'origine introuvable : impossible de vérifier les plans.");
  const all = [p.texts.tiktok, p.texts.instagram, p.texts.youtube, p.texts.youtubeTitle].join("\n");
  if (/[—–]/.test(all)) problems.push("Tiret long dans un texte.");
  if (APOSTROPHE.test(all)) problems.push("Apostrophe interdite dans un texte (« mon enfant »…).");
  if (!/Muslim 1893/.test(p.texts.tiktok)) problems.push("Hadith de fin sans sa source (Muslim 1893).");
  if (!/https:\/\/miftahcoran\.fr/.test(p.texts.tiktok)) problems.push("Lien https://miftahcoran.fr absent.");
  if (!/#coran/.test(p.texts.tiktok)) problems.push("Hashtags absents.");
  for (const [res, txt] of Object.entries(p.texts)) if (typeof txt === "string" && (txt.match(/#[\p{L}\p{N}_]+/gu) || []).length > 5) problems.push(`Plus de 5 hashtags (${res}).`);
  if (/\b(IA|intelligence artificielle|Claude|ChatGPT)\b/.test(all)) problems.push("Mention d'une IA dans les textes.");
  if (!p.platforms.length) problems.push("Aucun réseau choisi.");
  // Relecture par Claude : ton, règles religieuses (sans pouvoir garantir les faits).
  if (process.env.ANTHROPIC_API_KEY && job) {
    try {
      const workspace = process.env.ANTHROPIC_WORKSPACE_ID;
      const client = new Anthropic(workspace ? { defaultHeaders: { "anthropic-workspace-id": workspace } } : {});
      const r = await client.messages.create({
        model: process.env.MIFTAH_REVIEW_MODEL || "claude-sonnet-5-5",
        max_tokens: 600,
        system:
          "Tu es le relecteur d'une chaîne qui fait connaître une appli pour apprendre l'arabe du Coran. Règles : aucun hadith sans source ni degré, ne pas attribuer au Prophète ﷺ une parole de savant, sujets discutés (miracle scientifique) présentés sans trancher, aucune apostrophe « mon enfant », pas de tiret long, pas de formule d'IA, aucune mention d'IA. Réponds uniquement par OK, ou par une liste de problèmes précis (une ligne chacun, commençant par « - »).",
        messages: [{ role: "user", content: `Narration :\n${job.request.scenes.map((s) => s.text).join("\n")}\n${job.request.verseIntro}\nQuestion : ${job.request.question}\n\nDescription :\n${p.texts.tiktok}` }],
      });
      const out = r.content.map((c) => (c.type === "text" ? c.text : "")).join("").trim();
      if (!/^OK\b/i.test(out)) for (const l of out.split("\n").map((x) => x.replace(/^[-•]\s*/, "").trim()).filter(Boolean)) problems.push("Relecteur : " + l);
    } catch (e) {
      problems.push("Relecture par Claude impossible : " + (e as Error).message.slice(0, 120));
    }
  }
  return { ok: problems.length === 0, problems, at: Date.now() };
}

// ---------- planificateur ----------
async function enqueue(job: MiftahJob) {
  if (!job.video || st.posts.some((p) => p.jobId === job.id)) return;
  const r = job.request;
  const id = st.posts.reduce((m, p) => Math.max(m, p.id), 0) + 1;
  const p: Post = {
    id,
    jobId: job.id,
    title: r.title,
    series: r.series,
    episode: r.episode,
    createdAt: Date.now(),
    video: renderFile(job.video),
    cover: job.cover ? renderFile(job.cover) : null,
    plannedAt: nextSlot(),
    platforms: [...st.settings.platforms],
    texts: textsFor(job),
    status: "à valider",
    checks: { ok: false, problems: ["Relecture en cours"], at: Date.now() },
    results: {},
  };
  // Une version plus ancienne du même épisode encore en attente est remplacée.
  st.posts = st.posts.filter((x) => !(x.series === p.series && x.episode === p.episode && ["à valider", "bloqué"].includes(x.status)));
  st.posts.unshift(p);
  save();
  journal("Planificateur", `« ${p.title} » ajouté à la file pour le ${fmt(p.plannedAt)}, en attente de ta validation.`);
  p.checks = await review(p);
  if (!p.checks.ok) p.status = "bloqué";
  save();
  journal("Relecteur", p.checks.ok ? `« ${p.title} » : rien à signaler.` : `« ${p.title} » bloqué : ${p.checks.problems.join(" ; ")}`);
}
const fmt = (t: number) => new Intl.DateTimeFormat("fr-FR", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(new Date(t));

// ---------- publieur ----------
let publishing = false;
async function publish(p: Post) {
  if (publishing) return;
  publishing = true;
  p.status = "en cours";
  save();
  journal("Publieur", `Publication de « ${p.title} » sur ${p.platforms.join(", ")}.`);
  for (const pf of p.platforms) {
    if (p.results[pf]?.status === "ok") continue;
    try {
      const text = pf === "tiktok" ? p.texts.tiktok : pf === "instagram" ? p.texts.instagram : p.texts.youtube;
      const r = await publishTo(pf, { file: p.video, text, title: p.texts.youtubeTitle, visible: st.settings.visible, shotsDir: path.join(DIR, "captures") }, (l) => journal("Publieur", `${pf} : ${l}`));
      p.results[pf] = { status: "ok", url: r.url, detail: r.detail, at: Date.now() };
    } catch (e) {
      const err = e as Error & { capture?: string };
      p.results[pf] = { status: "erreur", detail: err.message.slice(0, 400), at: Date.now(), capture: err.capture };
      journal("Publieur", `${pf} : échec, ${err.message.slice(0, 200)}`);
    }
    save();
  }
  const ok = p.platforms.filter((x) => p.results[x]?.status === "ok").length;
  p.status = ok === p.platforms.length ? "publié" : ok ? "partiel" : "erreur";
  save();
  journal("Publieur", `« ${p.title} » : ${p.status}.`);
  publishing = false;
}

// ---------- analyste ----------
export function bestHours() {
  const last = st.stats[0];
  const vids = (last?.videos ?? []).filter((v) => v.postedAt);
  const by = new Map<number, number[]>();
  for (const v of vids) {
    const h = parisParts(v.postedAt! * 1000).h;
    by.set(h, [...(by.get(h) ?? []), v.views]);
  }
  const med = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
  const hours = [...by.entries()].map(([h, v]) => ({ h, n: v.length, median: med(v) })).sort((a, b) => b.median - a.median);
  return { videos: vids.length, enough: vids.length >= 8 && hours.filter((x) => x.n >= 2).length >= 2, hours };
}
async function runStats() {
  const vids = await browserCollectAccount(st.settings.handle, 60, (l) => journal("Analyste", l), true);
  const videos: VideoStat[] = vids.map((v) => ({ id: v.externalId, url: v.url, caption: v.caption.slice(0, 160), postedAt: v.postedAt ?? null, ...v.stats, at: Date.now() }));
  let followers = vids[0]?.account.followers ?? null;
  // Les abonnés se lisent aussi sur la page publique du profil, sans navigateur.
  if (followers == null) followers = await fetchTikTokProfile(st.settings.handle).then((p) => p.followers).catch(() => null);
  // Instagram : abonnés et derniers posts, avec la session de « Connecter mes comptes ».
  const ig = await instagramStats(st.settings.handle, (l) => journal("Analyste", l));
  const instagram = ig ? { followers: ig.followers, following: ig.following, posts: ig.posts, items: ig.items.map((x) => ({ ...x, at: Date.now() })) } : null;
  st.stats.unshift({ at: Date.now(), followers, videos, instagram });
  st.stats = st.stats.slice(0, 120);
  st.lastRun.stats = Date.now();
  save();
  journal("Analyste", `TikTok : ${videos.length} vidéos relevées sur @${st.settings.handle}${followers != null ? `, ${followers} abonnés` : ""}.`);
  journal("Analyste", ig ? `Instagram : ${ig.followers} abonnés, ${ig.posts} publications, ${ig.items.length} derniers posts relevés.` : "Instagram : chiffres non lus (voir la ligne au-dessus).");
}
async function runAnalyse() {
  if (!st.stats.length) await runStats();
  const b = bestHours();
  const s = st.stats[0];
  const prev = st.stats.find((x) => x.at < Date.now() - 6.5 * 86400_000);
  const top = [...(s?.videos ?? [])].sort((a, b) => b.views - a.views).slice(0, 5);
  const lines = [
    `Abonnés : ${s?.followers ?? "inconnu"}${prev?.followers != null && s?.followers != null ? ` (${s.followers - prev.followers >= 0 ? "+" : ""}${s.followers - prev.followers} en une semaine)` : ""}.`,
    `Vidéos relevées : ${s?.videos.length ?? 0}.`,
    "Meilleures vidéos :",
    ...top.map((v) => `- ${v.views} vues, ${v.likes} j'aime, ${v.comments} commentaires, ${v.shares} partages : ${v.caption.slice(0, 70)}`),
    ...(() => {
      const ig = s?.instagram;
      if (!ig) return ["Instagram : pas de chiffres (connecte Instagram dans « Connecter mes comptes »)."];
      const pig = st.stats.find((x) => x.at < Date.now() - 6.5 * 86400_000 && x.instagram)?.instagram;
      const best = [...ig.items].sort((a, b) => b.views + b.likes * 10 - (a.views + a.likes * 10)).slice(0, 5);
      return [
        `Instagram : ${ig.followers} abonnés${pig ? ` (${ig.followers - pig.followers >= 0 ? "+" : ""}${ig.followers - pig.followers} en une semaine)` : ""}, ${ig.posts} publications.`,
        "Meilleurs posts Instagram :",
        ...best.map((v) => `- ${v.views ? `${v.views} vues, ` : ""}${v.likes} j'aime, ${v.comments} commentaires : ${v.caption.slice(0, 70) || v.url}`),
      ];
    })(),
    b.enough
      ? `Heures de publication qui marchent le mieux pour ce compte (médiane des vues) : ${b.hours.slice(0, 3).map((x) => `${x.h} h (${x.median} vues, ${x.n} vidéos)`).join(", ")}.`
      : `Pas encore assez de vidéos pour choisir les heures à partir de tes chiffres (${b.videos} relevées, il en faut au moins 8 réparties sur plusieurs heures). Le créneau actuel reste un point de départ.`,
  ];
  st.reports.analyse = { at: Date.now(), text: lines.join("\n") };
  st.lastRun.analyse = Date.now();
  save();
  journal("Analyste", "Bilan prêt.");
}

// ---------- veilleur ----------
const VEILLE_TAGS = ["coran", "quran", "apprendrelarabe", "islam", "recitation", "rappelislam"];
async function runVeille() {
  const all: { tag: string; views: number; dur: number | null; caption: string; tags: string[]; url: string }[] = [];
  for (const t of VEILLE_TAGS) {
    try {
      const v = await browserCollectHashtag(t, 25, (l) => {
        if (/listes vides|indisponible|renvoyé/.test(l)) journal("Veilleur", `#${t} : ${l}`);
      });
      journal("Veilleur", `#${t} : ${v.length} vidéo(s).`);
      for (const x of v) all.push({ tag: t, views: x.stats.views, dur: x.durationS ?? null, caption: x.caption.slice(0, 100), tags: x.hashtags, url: x.url });
    } catch (e) {
      journal("Veilleur", `#${t} : ${(e as Error).message.slice(0, 120)}`);
    }
  }
  if (!all.length) {
    journal("Veilleur", "0 vidéo lue : TikTok n'a rien servi au navigateur. Vérifie « Connecter mes comptes » (TikTok connecté, pas de puzzle à l'écran), puis relance.");
    st.lastRun.veille = Date.now();
    save();
    return;
  }
  const recent = all.sort((a, b) => b.views - a.views);
  const tags = new Map<string, number>();
  for (const v of recent.slice(0, 80)) for (const h of v.tags) tags.set(h, (tags.get(h) ?? 0) + 1);
  const generic = new Set(["fyp", "foryou", "pourtoi", "viral", "fy", "foryoupage", "tiktok", "trending", "xyzbca"]);
  const durs = recent.slice(0, 40).map((v) => v.dur).filter((d): d is number => !!d).sort((a, b) => a - b);
  const text = [
    `${all.length} vidéos regardées sur ${VEILLE_TAGS.map((t) => "#" + t).join(" ")}.`,
    `Hashtags qui reviennent dans les plus vues : ${[...tags.entries()].filter(([h]) => !generic.has(h)).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([h]) => "#" + h).join(" ")}.`,
    durs.length ? `Durée médiane des 40 plus vues : ${Math.round(durs[Math.floor(durs.length / 2)])} s.` : "",
    "Les plus vues :",
    ...recent.slice(0, 8).map((v) => `- ${v.views} vues : ${v.caption} (${v.url})`),
  ]
    .filter(Boolean)
    .join("\n");
  st.reports.veille = { at: Date.now(), text };
  st.lastRun.veille = Date.now();
  save();
  journal("Veilleur", "Veille du jour prête.");
}

// ---------- stratège ----------
async function runStrategie() {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("Clé Claude absente du .env");
  const done = miftahJobs().filter((j) => j.status === "terminé").map((j) => `${j.request.series} ép. ${j.request.episode} : ${j.request.title} (sourate ${j.request.sourate}:${j.request.from}-${j.request.to})`);
  const workspace = process.env.ANTHROPIC_WORKSPACE_ID;
  const client = new Anthropic(workspace ? { defaultHeaders: { "anthropic-workspace-id": workspace } } : {});
  const r = await client.messages.create({
    model: process.env.NICHE_MODEL || "claude-opus-5-5",
    max_tokens: 2500,
    system:
      "Tu es le stratège d'une chaîne TikTok, Instagram et YouTube qui fait connaître Miftâh, une appli gratuite pour apprendre l'arabe du Coran. Propose 3 prochains épisodes. Pour chacun : titre court, verset (sourate:verset), fait central, et ce qu'il faudra vérifier avant d'écrire. Ne jamais inventer : si tu n'es pas sûr d'un fait ou d'un numéro de verset, écris « à vérifier ». Sujets discutés : présenter les avis sans trancher. Français simple, pas de tiret long, pas de formule creuse.",
    messages: [{ role: "user", content: `Épisodes déjà faits :\n${done.join("\n") || "aucun"}\n\nVeille :\n${st.reports.veille?.text ?? "pas encore faite"}\n\nChiffres du compte :\n${st.reports.analyse?.text ?? "pas encore relevés"}` }],
  });
  st.reports.strategie = { at: Date.now(), text: r.content.map((c) => (c.type === "text" ? c.text : "")).join("").trim() };
  st.lastRun.strategie = Date.now();
  save();
  journal("Stratège", "Trois idées d'épisodes prêtes, à valider.");
}

// ---------- horloge ----------
const busy = new Set<string>();
async function guard(name: string, fn: () => Promise<void>) {
  if (busy.has(name)) return;
  busy.add(name);
  try {
    await fn();
  } catch (e) {
    journal(name, "Erreur : " + (e as Error).message.slice(0, 300));
  } finally {
    busy.delete(name);
  }
}
function tick() {
  const now = Date.now();
  const due = st.posts.filter((p) => p.status === "validé" && p.plannedAt <= now).sort((a, b) => a.plannedAt - b.plannedAt)[0];
  if (due) void guard("Publieur", () => publish(due));
  const p = parisParts(now);
  const since = (k: string) => now - (st.lastRun[k] ?? 0);
  if (since("stats") > 6 * 3600_000) void guard("Analyste", runStats);
  if (p.h >= 7 && since("veille") > 20 * 3600_000) void guard("Veilleur", runVeille);
  if (p.wd === 1 && p.h >= 8 && since("analyse") > 6 * 86400_000) void guard("Analyste", runAnalyse);
  if (p.wd === 1 && p.h >= 9 && since("strategie") > 6 * 86400_000 && process.env.ANTHROPIC_API_KEY) void guard("Stratège", runStrategie);
}

export function registerEquipe(app: Express) {
  miftahEvents.on("done", (job: MiftahJob) => void guard("Planificateur", () => enqueue(job)));
  setInterval(tick, 60_000).unref();
  setTimeout(tick, 20_000).unref();

  app.get("/api/equipe", async (_req, res) => {
    res.json({ ...st, bestHours: bestHours(), sessions: await sessionStatus().catch(() => null), busy: [...busy], publishing });
  });
  app.put("/api/equipe/settings", express.json(), (req, res) => {
    const b = req.body ?? {};
    const slots = Array.isArray(b.slots) ? b.slots.filter((x: unknown) => typeof x === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(x)) : st.settings.slots;
    if (!slots.length) return res.status(400).json({ error: "Au moins un créneau (HH:MM)" });
    st.settings = {
      ...st.settings,
      slots,
      days: Array.isArray(b.days) ? b.days.filter((d: unknown) => typeof d === "number" && d >= 0 && d <= 6) : st.settings.days,
      platforms: Array.isArray(b.platforms) ? b.platforms.filter((x: Platform) => PLATFORMS.includes(x)) : st.settings.platforms,
      spacingH: Number.isFinite(b.spacingH) ? Math.max(1, Math.min(168, Number(b.spacingH))) : st.settings.spacingH,
      handle: typeof b.handle === "string" && b.handle.trim() ? b.handle.trim().replace(/^@/, "") : st.settings.handle,
      visible: typeof b.visible === "boolean" ? b.visible : st.settings.visible,
    };
    save();
    res.json(st.settings);
  });
  app.post("/api/equipe/queue/:jobId", async (req, res) => {
    const job = miftahJobs().find((j) => j.id === Number(req.params.jobId));
    if (!job || job.status !== "terminé") return res.status(404).json({ error: "Vidéo terminée introuvable" });
    st.posts = st.posts.filter((p) => !(p.jobId === job.id && ["à valider", "bloqué"].includes(p.status)));
    await enqueue(job);
    res.json({ ok: true });
  });
  app.put("/api/equipe/posts/:id", express.json(), async (req, res) => {
    const p = st.posts.find((x) => x.id === Number(req.params.id));
    if (!p) return res.status(404).json({ error: "introuvable" });
    if (p.status === "en cours") return res.status(409).json({ error: "publication en cours" });
    const b = req.body ?? {};
    if (b.texts) p.texts = { ...p.texts, ...b.texts };
    if (Array.isArray(b.platforms)) p.platforms = b.platforms.filter((x: Platform) => PLATFORMS.includes(x));
    if (Number.isFinite(b.plannedAt)) p.plannedAt = Number(b.plannedAt);
    if (b.texts || b.platforms) {
      p.checks = await review(p);
      if (!p.checks.ok) p.status = "bloqué";
      else if (p.status === "bloqué") p.status = "à valider";
    }
    if (b.action === "valider") {
      if (!p.checks.ok) return res.status(400).json({ error: "Le relecteur bloque encore : " + p.checks.problems.join(" ; ") });
      if (p.plannedAt < Date.now() - 60_000) p.plannedAt = nextSlot(Date.now() + 2 * 60_000, p.id);
      p.status = "validé";
      p.validatedAt = Date.now();
      journal("Fabrice", `« ${p.title} » validé pour le ${fmt(p.plannedAt)}.`);
    }
    if (b.action === "maintenant") {
      if (!p.checks.ok) return res.status(400).json({ error: "Le relecteur bloque encore : " + p.checks.problems.join(" ; ") });
      p.plannedAt = Date.now();
      p.status = "validé";
      p.validatedAt = Date.now();
      journal("Fabrice", `« ${p.title} » à publier tout de suite.`);
    }
    if (b.action === "attente" && ["validé", "erreur", "partiel"].includes(p.status)) p.status = "à valider";
    if (b.action === "relire") {
      p.checks = await review(p);
      p.status = p.checks.ok ? (p.status === "bloqué" ? "à valider" : p.status) : "bloqué";
    }
    if (b.action === "creneau") p.plannedAt = nextSlot(Date.now() + 30 * 60_000, p.id);
    save();
    res.json(p);
  });
  app.delete("/api/equipe/posts/:id", (req, res) => {
    const p = st.posts.find((x) => x.id === Number(req.params.id));
    if (!p) return res.status(404).json({ error: "introuvable" });
    if (p.status === "en cours") return res.status(409).json({ error: "publication en cours" });
    st.posts = st.posts.filter((x) => x !== p);
    save();
    res.json({ ok: true });
  });
  app.post("/api/equipe/run/:agent", (req, res) => {
    const a = String(req.params.agent);
    const fn = a === "veille" ? runVeille : a === "stats" ? runStats : a === "analyse" ? runAnalyse : a === "strategie" ? runStrategie : null;
    if (!fn) return res.status(400).json({ error: "agent inconnu" });
    void guard(a === "veille" ? "Veilleur" : a === "strategie" ? "Stratège" : "Analyste", fn);
    res.json({ ok: true });
  });
  app.post("/api/equipe/connexion", async (_req, res) => {
    try {
      await openLoginWindow();
      res.json({ ok: true });
    } catch (e) {
      res.status(500).json({ error: (e as Error).message });
    }
  });
  app.get("/api/equipe/capture/:name", (req, res) => {
    const f = path.join(DIR, "captures", path.basename(req.params.name));
    if (!fs.existsSync(f)) return res.status(404).end();
    res.sendFile(f);
  });
}
