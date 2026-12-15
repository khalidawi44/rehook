// Publieur : poste une vidéo sur TikTok, Instagram et YouTube avec le navigateur de Rehook.
// Fabrice se connecte une seule fois (bouton « Connecter mes comptes ») : la session reste dans
// data/navigateur-publication. Aucun mot de passe n'est lu ni gardé par Rehook.
// Les pages de ces sites changent souvent : chaque étape cherche plusieurs libellés (français et anglais)
// et, en cas d'échec, une capture d'écran est gardée pour comprendre ce qui a bloqué.
import fs from "node:fs";
import path from "node:path";
import type { BrowserContext, Locator, Page } from "playwright";
import { DATA_DIR } from "../paths.js";

export type Platform = "tiktok" | "instagram" | "youtube";
const PROFILE = path.join(DATA_DIR, "navigateur-publication");
let ctx: BrowserContext | null = null;
let closer: NodeJS.Timeout | null = null;
// Fenêtre visible (connexion ou publication) : quand et pourquoi elle a été ouverte, et publications en cours.
let ctxVisible = false;
let openedAt = 0;
let busy = 0;

async function context(visible = true): Promise<BrowserContext> {
  if (ctx) return ctx;
  const { chromium } = await import("playwright");
  fs.mkdirSync(PROFILE, { recursive: true });
  const opts = { headless: !visible, viewport: { width: 1280, height: 860 }, locale: "fr-FR", args: ["--disable-blink-features=AutomationControlled"] };
  const exe = process.env.PLAYWRIGHT_EXECUTABLE || undefined;
  try {
    // Le vrai Chrome installé d'abord (les sites le reconnaissent mieux), sinon le Chromium de Playwright.
    ctx = exe ? await chromium.launchPersistentContext(PROFILE, { ...opts, executablePath: exe }) : await chromium.launchPersistentContext(PROFILE, { ...opts, channel: "chrome" });
  } catch {
    ctx = await chromium.launchPersistentContext(PROFILE, opts);
  }
  ctxVisible = visible;
  openedAt = Date.now();
  ctx.on("close", () => (ctx = null));
  return ctx;
}
function closeLater(ms = 10 * 60_000) {
  if (closer) clearTimeout(closer);
  closer = setTimeout(() => void ctx?.close().catch(() => {}), ms);
  closer.unref();
}

/**
 * Onglet du navigateur connecté (même profil que la publication), pour lire TikTok comme Fabrice le voit.
 * TikTok renvoie des listes vides à un navigateur anonyme piloté : sans ce profil, la veille et les chiffres restent à 0.
 * Rend null si personne ne s'est encore connecté.
 */
export async function loggedPage(): Promise<Page | null> {
  if (!ctx && !fs.existsSync(path.join(PROFILE, "Default"))) return null;
  // Lire les chiffres ne doit jamais ouvrir de fenêtre. Si la fenêtre visible est ouverte : on attend qu'elle ne
  // serve plus (connexion récente ou publication en cours), puis on la referme pour lire en arrière-plan.
  if (ctx && ctxVisible) {
    if (busy > 0 || Date.now() - openedAt < 15 * 60_000) return null;
    await ctx.close().catch(() => {});
    ctx = null;
  }
  const wasOpen = !!ctx;
  const c = await context(false);
  if (!wasOpen) closeLater();
  return c.newPage();
}

/** Ouvre les trois pages de connexion. Fabrice se connecte à la main, la session est gardée. */
export async function openLoginWindow() {
  const c = await context(true);
  const urls = ["https://www.tiktok.com/login", "https://www.instagram.com/accounts/login/", "https://studio.youtube.com/"];
  const pages = c.pages();
  for (let i = 0; i < urls.length; i++) {
    const p = pages[i] ?? (await c.newPage());
    await p.goto(urls[i], { waitUntil: "domcontentloaded" }).catch(() => {});
  }
  closeLater(30 * 60_000);
}

/** Connecté ou non, d'après les cookies de session gardés dans le profil. */
export async function sessionStatus(): Promise<Record<Platform, boolean> | null> {
  if (!ctx && !fs.existsSync(PROFILE)) return { tiktok: false, instagram: false, youtube: false };
  if (!ctx) return null; // profil fermé : on ne l'ouvre pas juste pour regarder
  const ck = await ctx.cookies();
  const has = (dom: string, names: string[]) => ck.some((c) => c.domain.includes(dom) && names.includes(c.name) && (c.expires === -1 || c.expires * 1000 > Date.now()));
  return { tiktok: has("tiktok.com", ["sessionid", "sessionid_ss"]), instagram: has("instagram.com", ["sessionid"]), youtube: has("youtube.com", ["SID", "__Secure-3PSID", "LOGIN_INFO"]) };
}

type Job = { file: string; text: string; title: string; visible: boolean; shotsDir: string };
type Log = (l: string) => void;

async function clickText(page: Page, labels: (string | RegExp)[], timeout = 15_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    for (const l of labels) {
      const loc = page.getByRole("button", { name: l }).or(page.getByText(l, { exact: typeof l === "string" })).first();
      if (await loc.isVisible().catch(() => false)) {
        await loc.click();
        return true;
      }
    }
    await page.waitForTimeout(500);
  }
  throw new Error(`bouton introuvable : ${labels.map(String).join(" / ")}`);
}
async function typeInto(page: Page, target: string | Locator, text: string) {
  const box = typeof target === "string" ? page.locator(target).first() : target;
  await box.waitFor({ state: "visible", timeout: 60_000 });
  await box.click();
  await page.keyboard.press("Control+A");
  await page.keyboard.press("Delete");
  // insertText garde les accents, les émojis et les retours à la ligne.
  for (const [i, line] of text.split("\n").entries()) {
    if (i) await page.keyboard.press("Shift+Enter");
    if (line) await page.keyboard.insertText(line);
  }
}
async function shot(page: Page, dir: string, name: string) {
  fs.mkdirSync(dir, { recursive: true });
  const f = `${name}-${Date.now()}.png`;
  await page.screenshot({ path: path.join(dir, f), fullPage: false }).catch(() => {});
  return f;
}

async function tiktok(page: Page, j: Job, log: Log) {
  await page.goto("https://www.tiktok.com/tiktokstudio/upload?from=webapp", { waitUntil: "domcontentloaded" });
  if (/\/login/.test(page.url())) throw new Error("pas connecté à TikTok : clique « Connecter mes comptes »");
  log("envoi du fichier");
  await page.locator('input[type="file"]').first().setInputFiles(j.file, { timeout: 60_000 });
  // Légende (éditeur riche de TikTok Studio), limitée à 4000 caractères par TikTok.
  await typeInto(page, '.public-DraftEditor-content, [contenteditable="true"]', j.text.slice(0, 3900));
  log("légende posée, attente de la fin de l'envoi");
  const post = page.locator('button[data-e2e="post_video_button"]').or(page.getByRole("button", { name: /^(Publier|Post)$/ })).first();
  await post.waitFor({ state: "visible", timeout: 120_000 });
  const end = Date.now() + 10 * 60_000;
  while (Date.now() < end && ((await post.isDisabled().catch(() => true)) || (await post.getAttribute("aria-disabled")) === "true")) await page.waitForTimeout(2000);
  await post.click();
  // TikTok peut demander « Publier maintenant » si la vérification du contenu n'est pas finie.
  await page.getByRole("button", { name: /Publier maintenant|Post now/ }).click({ timeout: 8000 }).catch(() => {});
  await page.waitForURL(/tiktokstudio\/content|\/manage/, { timeout: 120_000 }).catch(() => {});
  return { url: "https://www.tiktok.com/@" + (process.env.MIFTAH_TIKTOK || "miftahcoran"), detail: "publié depuis TikTok Studio" };
}

async function instagram(page: Page, j: Job, log: Log) {
  await page.goto("https://www.instagram.com/", { waitUntil: "domcontentloaded" });
  if (/accounts\/login/.test(page.url())) throw new Error("pas connecté à Instagram : clique « Connecter mes comptes »");
  await page.locator('svg[aria-label="Nouvelle publication"], svg[aria-label="New post"], svg[aria-label="Créer"], svg[aria-label="Create"]').first().click({ timeout: 30_000 });
  // Sous-menu « Publication » quand il apparaît.
  await page.getByText(/^(Publication|Post)$/).first().click({ timeout: 4000 }).catch(() => {});
  log("envoi du fichier");
  await page.locator('input[type="file"]').first().setInputFiles(j.file, { timeout: 60_000 });
  await page.getByRole("button", { name: /^OK$/ }).click({ timeout: 6000 }).catch(() => {}); // « Les vidéos sont partagées en reels »
  await clickText(page, ["Suivant", "Next"], 60_000);
  await clickText(page, ["Suivant", "Next"], 30_000);
  await typeInto(page, 'div[aria-label^="Écrivez une légende"], div[aria-label^="Write a caption"], div[contenteditable="true"]', j.text.slice(0, 2200));
  await clickText(page, ["Partager", "Share"], 30_000);
  await page.getByText(/(réel|reel|publication|post).*(a été partagé|has been shared)/i).first().waitFor({ timeout: 10 * 60_000 });
  return { url: "https://www.instagram.com/" + (process.env.MIFTAH_INSTAGRAM || "miftahcoran"), detail: "reel partagé" };
}

async function youtube(page: Page, j: Job, log: Log) {
  await page.goto("https://studio.youtube.com/", { waitUntil: "domcontentloaded" });
  if (/accounts\.google\.com/.test(page.url())) throw new Error("pas connecté à YouTube : clique « Connecter mes comptes »");
  await page.locator("#create-icon, ytcp-button#create-icon").first().click({ timeout: 30_000 });
  await page.locator("#text-item-0").first().click({ timeout: 15_000 });
  log("envoi du fichier");
  await page.locator('input[type="file"]').first().setInputFiles(j.file, { timeout: 60_000 });
  const boxes = page.locator("#textbox");
  await boxes.first().waitFor({ timeout: 120_000 });
  await typeInto(page, boxes.nth(0), j.title.slice(0, 100));
  await typeInto(page, boxes.nth(1), j.text.slice(0, 4900));
  await page.locator('tp-yt-paper-radio-button[name="VIDEO_MADE_FOR_KIDS_NOT_MFK"]').click({ timeout: 15_000 });
  for (let i = 0; i < 3; i++) await page.locator("#next-button").click({ timeout: 30_000 });
  await page.locator('tp-yt-paper-radio-button[name="PUBLIC"]').click({ timeout: 30_000 });
  // Attendre la fin de l'envoi avant « Publier ».
  const done = page.locator("#done-button");
  const end = Date.now() + 15 * 60_000;
  while (Date.now() < end && (await done.getAttribute("aria-disabled").catch(() => "true")) === "true") await page.waitForTimeout(2000);
  const link = await page.locator("a.ytcp-video-info, .video-url-fadeable a").first().getAttribute("href", { timeout: 10_000 }).catch(() => null);
  await done.click();
  await page.locator("ytcp-video-share-dialog, #close-button").first().waitFor({ timeout: 120_000 }).catch(() => {});
  return { url: link ?? "https://studio.youtube.com/", detail: "Short publié" };
}

export async function publishTo(pf: Platform, j: Job, log: Log): Promise<{ url: string; detail: string }> {
  if (!fs.existsSync(j.file)) throw new Error("fichier introuvable : " + j.file);
  busy++;
  if (ctx && !ctxVisible && j.visible) {
    // Profil ouvert en arrière-plan pour lire des chiffres : on le rouvre en fenêtre pour publier sous tes yeux.
    await ctx.close().catch(() => {});
    ctx = null;
  }
  const c = await context(j.visible);
  const page = await c.newPage();
  try {
    const r = pf === "tiktok" ? await tiktok(page, j, log) : pf === "instagram" ? await instagram(page, j, log) : await youtube(page, j, log);
    await page.waitForTimeout(3000);
    return r;
  } catch (e) {
    const err = e as Error & { capture?: string };
    err.capture = await shot(page, j.shotsDir, pf);
    throw err;
  } finally {
    await page.close().catch(() => {});
    busy--;
    closeLater();
  }
}

/**
 * Chiffres Instagram du compte (abonnés, publications, et pour les derniers posts : vues, j'aime, commentaires),
 * lus en arrière-plan avec la session Instagram de « Connecter mes comptes ». null si pas de session ou si refusé.
 */
export async function instagramStats(handle: string, log: Log): Promise<{ followers: number; following: number; posts: number; items: { id: string; url: string; caption: string; postedAt: number | null; views: number; likes: number; comments: number; shares: number }[] } | null> {
  const page = await loggedPage();
  if (!page) {
    log("Instagram : navigateur connecté indisponible (fenêtre de connexion ou publication en cours, ou jamais connecté).");
    return null;
  }
  try {
    await page.goto("https://www.instagram.com/", { waitUntil: "domcontentloaded", timeout: 45_000 });
    const r = await page.evaluate(async (u: string) => {
      const res = await fetch(`https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(u)}`, { headers: { "x-ig-app-id": "936619743392459" }, credentials: "include" });
      return { status: res.status, body: res.ok ? await res.json() : null };
    }, handle);
    if (!r.body?.data?.user) {
      log(`Instagram : profil @${handle} non lu (réponse ${r.status}). Vérifie que tu es connecté à Instagram dans « Connecter mes comptes ».`);
      return null;
    }
    const u = r.body.data.user;
    type Edge = { node: { id: string; shortcode: string; taken_at_timestamp?: number; is_video?: boolean; video_view_count?: number; video_play_count?: number; edge_liked_by?: { count: number }; edge_media_preview_like?: { count: number }; edge_media_to_comment?: { count: number }; edge_media_to_caption?: { edges: { node: { text: string } }[] } } };
    const edges: Edge[] = u.edge_owner_to_timeline_media?.edges ?? [];
    return {
      followers: u.edge_followed_by?.count ?? 0,
      following: u.edge_follow?.count ?? 0,
      posts: u.edge_owner_to_timeline_media?.count ?? edges.length,
      items: edges.map(({ node: n }) => ({
        id: n.id,
        url: `https://www.instagram.com/p/${n.shortcode}/`,
        caption: (n.edge_media_to_caption?.edges?.[0]?.node.text ?? "").slice(0, 160),
        postedAt: n.taken_at_timestamp ?? null,
        views: n.video_play_count ?? n.video_view_count ?? 0,
        likes: n.edge_liked_by?.count ?? n.edge_media_preview_like?.count ?? 0,
        comments: n.edge_media_to_comment?.count ?? 0,
        shares: 0,
      })),
    };
  } catch (e) {
    log(`Instagram : ${(e as Error).message.slice(0, 160)}`);
    return null;
  } finally {
    await page.close().catch(() => {});
  }
}
