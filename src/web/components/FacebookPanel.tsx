import React, { useCallback, useEffect, useMemo, useState } from "react";
import { inputCls } from "./Modal";

// Onglet Facebook : statistiques de la Page Facebook de la chaîne active (API officielle de Meta).

type Post = { id: string; kind: "publication" | "reel"; text: string; createdAt: number; url: string; picture: string | null; reactions: number | null; comments: number | null; shares: number | null; plays: number | null; reach: number | null };
type Insight = { name: string; label: string; total: number; days: { day: string; value: number }[] };
type Etat = {
  chaine: { id: string; name: string };
  appli?: boolean;
  connected: boolean;
  error?: string;
  page?: { id: string; name: string; link: string; picture: string | null; followers: number | null; fans: number | null; instagram: { username: string; followers: number | null; posts: number | null } | null };
  posts?: Post[];
  insights?: Insight[];
  history?: { at: number; followers: number | null; fans: number | null }[];
  warnings?: string[];
  at?: number;
};

const j = async <T,>(url: string, init?: RequestInit): Promise<T> => {
  const r = await fetch(url, { headers: { "Content-Type": "application/json" }, ...init });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((body as { error?: string }).error ?? `Erreur ${r.status}`);
  return body as T;
};
const n = (x: number | null | undefined) => (x == null ? "-" : x >= 10000 ? (x / 1000).toFixed(x >= 100000 ? 0 : 1).replace(".", ",") + " k" : String(x));
const date = (t: number) => (t ? new Date(t).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }) : "");

type Tri = "date" | "plays" | "reactions" | "comments" | "shares";

const Courbe: React.FC<{ points: { x: string; y: number }[]; couleur?: string }> = ({ points, couleur = "#22c55e" }) => {
  if (points.length < 2) return <div className="text-xs text-zinc-500">Pas encore assez de relevés pour une courbe.</div>;
  const W = 600, H = 120, max = Math.max(...points.map((p) => p.y), 1), min = Math.min(...points.map((p) => p.y), 0);
  const xy = points.map((p, i) => [(i / (points.length - 1)) * W, H - ((p.y - min) / (max - min || 1)) * (H - 10) - 5]);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-28 w-full">
      <polyline fill="none" stroke={couleur} strokeWidth="2.5" points={xy.map(([x, y]) => `${x},${y}`).join(" ")} />
      {xy.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="2.5" fill={couleur}>
          <title>{`${points[i].x} : ${points[i].y}`}</title>
        </circle>
      ))}
    </svg>
  );
};


type RItem = { id: string; caption: string; date: number; permalink: string; thumb: string | null; status: string; url?: string; error?: string; at?: number };
type REtat = { connected: boolean; enabled: boolean; heure: string; parJour: number; igUser?: string; items: RItem[]; reste?: number; faitsAujourdhui?: number; error?: string };
const COUL: Record<string, string> = { "à publier": "text-zinc-300", "en cours": "text-amber-300", publié: "text-green-400", erreur: "text-red-400", ignoré: "text-zinc-500", "déjà sur Facebook": "text-green-600" };

const Republication: React.FC<{ notify: (m: string) => void }> = ({ notify }) => {
  const [r, setR] = useState<REtat | null>(null);
  const [occupe, setOccupe] = useState<string | null>(null);
  const [voirTout, setVoirTout] = useState(false);
  const load = useCallback(() => j<REtat>("/api/facebook/republication").then(setR).catch((e: Error) => notify(e.message)), [notify]);
  useEffect(() => {
    load();
  }, [load]);
  const regle = async (b: Partial<Pick<REtat, "enabled" | "heure" | "parJour">>) => {
    await j("/api/facebook/republication/reglages", { method: "POST", body: JSON.stringify(b) });
    load();
  };
  const action = async (id: string, a: "publier" | "ignorer" | "remettre") => {
    if (a === "publier" && !confirm("Publier ce reel sur la Page Facebook maintenant ?")) return;
    setOccupe(id);
    try {
      const x = await j<{ ok?: boolean; rien?: boolean; result?: { status: string; error?: string; url?: string } }>(`/api/facebook/republication/${id}/${a}`, { method: "POST" });
      if (a === "publier") notify(x.rien ? "Rien à publier : tous les reels sont déjà sur la Page." : x.ok ? "Reel publié sur la Page Facebook." : `Refusé par Facebook : ${x.result?.error ?? "erreur"}`);
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setOccupe(null);
      load();
    }
  };
  if (!r) return <div className="text-sm text-zinc-400">Lecture des reels Instagram…</div>;
  const visibles = voirTout ? r.items : r.items.filter((i) => i.status === "à publier" || i.status === "erreur" || i.status === "en cours").concat(r.items.filter((i) => !(i.status === "à publier" || i.status === "erreur" || i.status === "en cours")).slice(-3));
  return (
    <div className="space-y-3 rounded-xl border border-zinc-700 bg-zinc-900/60 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">🔁 Republier mes reels Instagram sur la Page</span>
        {r.igUser ? <span className="text-sm text-zinc-400">depuis @{r.igUser}, du plus ancien au plus récent</span> : null}
      </div>
      {r.error ? <div className="rounded-lg border border-red-700 bg-red-950/40 p-2 text-sm">{r.error}. Vérifie que la clé a les droits <code>instagram_basic</code>, <code>pages_manage_posts</code> et <code>publish_video</code>.</div> : null}
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <button onClick={() => regle({ enabled: !r.enabled })} className={`rounded-lg px-4 py-2 font-semibold ${r.enabled ? "bg-red-700" : "bg-green-600"}`}>
          {r.enabled ? "⏸ Arrêter la republication" : "▶ Démarrer la republication"}
        </button>
        <label className="flex items-center gap-1">
          chaque jour à
          <input type="time" value={r.heure} onChange={(e) => regle({ heure: e.target.value })} className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1" />
        </label>
        <label className="flex items-center gap-1">
          <select value={r.parJour} onChange={(e) => regle({ parJour: Number(e.target.value) })} className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1">
            {[1, 2, 3].map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
          reel(s) par jour
        </label>
        <button disabled={!!occupe || !r.reste} onClick={() => action("suivant", "publier")} className="rounded-lg border border-zinc-600 px-3 py-2 hover:bg-zinc-800 disabled:opacity-50">
          {occupe === "suivant" ? "Publication…" : "Publier le suivant maintenant"}
        </button>
      </div>
      <div className="text-xs text-zinc-400">
        {r.reste ?? 0} reel(s) à republier · {r.faitsAujourdhui ?? 0} publié(s) aujourd'hui · {r.enabled ? `en marche, prochain à ${r.heure} (Rehook doit être ouvert)` : "à l'arrêt"}. Un reel déjà présent sur la Page (même texte) est sauté. La republication s'arrête seule quand tout est en ligne.
      </div>
      <div className="space-y-2">
        {visibles.map((i) => (
          <div key={i.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-zinc-800 p-2 sm:flex-nowrap">
            {i.thumb ? <img src={i.thumb} alt="" className="h-16 w-12 rounded object-cover" /> : <div className="flex h-16 w-12 items-center justify-center rounded bg-zinc-800">🎬</div>}
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm">{i.caption.split("\n")[0] || "Reel sans texte"}</div>
              <div className="text-xs text-zinc-500">
                Instagram, {date(i.date)} · <span className={COUL[i.status] ?? ""}>{i.status}</span>
                {i.error ? <span className="text-red-400"> : {i.error}</span> : null}
              </div>
            </div>
            <div className="flex gap-2 text-xs">
              {i.url ? <a href={i.url} target="_blank" rel="noreferrer" className="rounded border border-green-700 px-2 py-1 text-green-300">Voir sur Facebook</a> : null}
              {i.status === "à publier" || i.status === "erreur" ? (
                <>
                  <button disabled={!!occupe} onClick={() => action(i.id, "publier")} className="rounded border border-zinc-600 px-2 py-1 hover:bg-zinc-800 disabled:opacity-50">{occupe === i.id ? "…" : "Publier"}</button>
                  <button disabled={!!occupe} onClick={() => action(i.id, "ignorer")} className="rounded border border-zinc-700 px-2 py-1 text-zinc-400 hover:bg-zinc-800">Ignorer</button>
                </>
              ) : i.status === "ignoré" ? (
                <button onClick={() => action(i.id, "remettre")} className="rounded border border-zinc-700 px-2 py-1 hover:bg-zinc-800">Remettre</button>
              ) : null}
            </div>
          </div>
        ))}
      </div>
      {r.items.length > visibles.length || voirTout ? (
        <button onClick={() => setVoirTout(!voirTout)} className="text-sm text-green-400 underline">{voirTout ? "Voir moins" : `Voir les ${r.items.length} reels`}</button>
      ) : null}
    </div>
  );
};

export const FacebookPanel: React.FC<{ notify: (m: string) => void }> = ({ notify }) => {
  const [etat, setEtat] = useState<Etat | null>(null);
  const [charge, setCharge] = useState(false);
  const [cle, setCle] = useState("");
  const [choix, setChoix] = useState<{ id: string; name: string }[] | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [tri, setTri] = useState<Tri>("date");
  const [filtre, setFiltre] = useState<"tout" | "reel" | "publication">("tout");
  const [courbe, setCourbe] = useState<string>("abonnes");

  const load = useCallback(async () => {
    setCharge(true);
    try {
      setEtat(await j<Etat>("/api/facebook"));
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setCharge(false);
    }
  }, [notify]);
  useEffect(() => {
    load();
  }, [load]);

  const envoyer = async (page?: string) => {
    setEnvoi(true);
    try {
      const r = await j<{ ok?: boolean; page?: string; longue?: boolean; choose?: { id: string; name: string }[] }>("/api/facebook/token", { method: "POST", body: JSON.stringify({ token: cle, page }) });
      if (r.choose) {
        setChoix(r.choose);
        return;
      }
      setChoix(null);
      setCle("");
      notify(`Page « ${r.page} » reliée à cette chaîne${r.longue ? " (clé longue durée)" : ""}.`);
      await load();
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setEnvoi(false);
    }
  };
  const delier = async () => {
    if (!confirm("Retirer la clé Facebook de cette chaîne ?")) return;
    await j("/api/facebook/token", { method: "DELETE" });
    load();
  };

  const posts = useMemo(() => {
    const l = (etat?.posts ?? []).filter((p) => filtre === "tout" || p.kind === filtre);
    const v = (p: Post) => (tri === "date" ? p.createdAt : (p[tri] ?? -1));
    return [...l].sort((a, b) => v(b) - v(a));
  }, [etat, tri, filtre]);
  const totaux = useMemo(() => {
    const l = etat?.posts ?? [];
    const s = (k: keyof Post) => l.reduce((a, p) => a + (typeof p[k] === "number" ? (p[k] as number) : 0), 0);
    return { nb: l.length, reels: l.filter((p) => p.kind === "reel").length, plays: s("plays"), reactions: s("reactions"), comments: s("comments"), shares: s("shares") };
  }, [etat]);
  const pointsCourbe = useMemo(() => {
    if (!etat) return [];
    if (courbe === "abonnes") return (etat.history ?? []).filter((h) => h.followers != null).map((h) => ({ x: new Date(h.at).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit" }), y: h.followers as number }));
    const ins = etat.insights?.find((i) => i.name === courbe);
    return (ins?.days ?? []).map((d) => ({ x: d.day, y: d.value }));
  }, [etat, courbe]);

  if (!etat) return <div className="p-4 text-zinc-400">{charge ? "Chargement…" : ""}</div>;

  const Reglage = (
    <div className="space-y-3 rounded-xl border border-zinc-700 bg-zinc-900/60 p-4">
      <div className="text-sm font-semibold">Relier la Page Facebook de « {etat.chaine.name} »</div>
      <ol className="list-decimal space-y-1 pl-5 text-sm text-zinc-300">
        <li>
          Sur <a className="text-green-400 underline" href="https://developers.facebook.com/apps" target="_blank" rel="noreferrer">developers.facebook.com/apps</a>, crée une application de type Entreprise (une seule suffit pour toutes tes chaînes).
        </li>
        <li>
          Ouvre l'<a className="text-green-400 underline" href="https://developers.facebook.com/tools/explorer/" target="_blank" rel="noreferrer">Explorateur de l'API Graph</a>, choisis ton application, ajoute les droits <code>pages_show_list</code>, <code>pages_read_engagement</code>, <code>read_insights</code> et <code>instagram_basic</code> (et, pour que Rehook republie tes reels sur la Page, <code>pages_manage_posts</code> et <code>publish_video</code>), puis demande la clé de ta Page.
        </li>
        <li>Copie la clé et colle-la ci-dessous. Elle est rangée dans E:\REHOOK\.env, jamais affichée ni envoyée ailleurs.</li>
        <li>
          Pour une clé qui n'expire pas : avant de la coller, mets dans E:\REHOOK\.env les deux lignes <code>FB_APP_ID=</code> et <code>FB_APP_SECRET=</code> (Paramètres › Général de ton application), puis relance Rehook. Sinon la clé de l'Explorateur expire au bout de quelques heures.
          {etat.appli ? <span className="ml-1 text-green-400">Application renseignée : la clé sera longue durée.</span> : null}
        </li>
      </ol>
      <p className="text-xs text-zinc-500">Les noms des menus de Meta peuvent varier un peu.</p>
      <div className="flex flex-wrap gap-2">
        <input value={cle} onChange={(e) => setCle(e.target.value)} placeholder="Coller la clé Facebook ici" className={inputCls + " flex-1"} type="password" autoComplete="off" />
        <button disabled={!cle || envoi} onClick={() => envoyer()} className="rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold disabled:opacity-50">
          {envoi ? "Vérification…" : "Relier"}
        </button>
      </div>
      {choix ? (
        <div className="space-y-2">
          <div className="text-sm">Plusieurs Pages : laquelle va avec « {etat.chaine.name} » ?</div>
          <div className="flex flex-wrap gap-2">
            {choix.map((p) => (
              <button key={p.id} onClick={() => envoyer(p.id)} className="rounded-lg border border-zinc-600 px-3 py-1.5 text-sm hover:border-green-500">
                {p.name}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );

  if (!etat.connected) return <div className="mx-auto max-w-3xl space-y-4 p-4"><h2 className="text-lg font-semibold">📘 Facebook</h2>{Reglage}</div>;

  const p = etat.page;
  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold">📘 Facebook</h2>
        <span className="text-sm text-zinc-400">chaîne « {etat.chaine.name} »</span>
        <div className="ml-auto flex gap-2">
          <button onClick={load} disabled={charge} className="rounded-lg border border-zinc-600 px-3 py-1.5 text-sm hover:bg-zinc-800">{charge ? "Lecture…" : "↻ Actualiser"}</button>
          <button onClick={delier} className="rounded-lg border border-red-700 px-3 py-1.5 text-sm text-red-300 hover:bg-red-950">Retirer la clé</button>
        </div>
      </div>
      {etat.error ? (
        <div className="space-y-3">
          <div className="rounded-lg border border-red-700 bg-red-950/40 p-3 text-sm">{etat.error}. Si la clé a expiré, colle une nouvelle clé.</div>
          {Reglage}
        </div>
      ) : null}
      {p ? (
        <>
          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-zinc-700 bg-zinc-900/60 p-4">
            {p.picture ? <img src={p.picture} alt="" className="h-14 w-14 rounded-full" /> : null}
            <div>
              <a href={p.link} target="_blank" rel="noreferrer" className="text-base font-semibold hover:underline">{p.name}</a>
              {p.instagram ? <div className="text-xs text-zinc-400">Reliée à Instagram @{p.instagram.username} : {n(p.instagram.followers)} abonnés, {n(p.instagram.posts)} publications</div> : <div className="text-xs text-zinc-500">Aucun compte Instagram relié à cette Page.</div>}
            </div>
            <div className="ml-auto grid grid-cols-2 gap-4 text-center sm:grid-cols-4">
              <div><div className="text-2xl font-bold">{n(p.followers)}</div><div className="text-xs text-zinc-400">abonnés</div></div>
              <div><div className="text-2xl font-bold">{n(p.fans)}</div><div className="text-xs text-zinc-400">mentions J'aime</div></div>
              <div><div className="text-2xl font-bold">{totaux.nb}</div><div className="text-xs text-zinc-400">publications lues</div></div>
              <div><div className="text-2xl font-bold">{n(totaux.plays)}</div><div className="text-xs text-zinc-400">lectures des reels</div></div>
            </div>
          </div>
          {totaux.nb === 0 ? (
            <div className="rounded-lg border border-amber-700 bg-amber-950/30 p-3 text-sm">
              La Page n'a encore aucune publication. Pour que tes prochains reels Instagram arrivent tout seuls sur Facebook : dans Instagram, Espace Comptes › Partage entre profils › ton compte › active « Tes reels Instagram ».
            </div>
          ) : null}

          {etat.insights?.length ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {etat.insights.map((i) => (
                <button key={i.name} onClick={() => setCourbe(i.name)} className={`rounded-xl border p-3 text-left ${courbe === i.name ? "border-green-500" : "border-zinc-700"}`}>
                  <div className="text-xl font-bold">{n(i.total)}</div>
                  <div className="text-xs text-zinc-400">{i.label} (28 j)</div>
                </button>
              ))}
            </div>
          ) : null}
          <div className="rounded-xl border border-zinc-700 bg-zinc-900/60 p-4">
            <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold">Évolution</span>
              <select value={courbe} onChange={(e) => setCourbe(e.target.value)} className="min-w-0 max-w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1">
                <option value="abonnes">Abonnés (relevés de Rehook)</option>
                {(etat.insights ?? []).map((i) => <option key={i.name} value={i.name}>{i.label}, par jour</option>)}
              </select>
            </div>
            <Courbe points={pointsCourbe} />
          </div>

          <div className="rounded-xl border border-zinc-700 bg-zinc-900/60 p-4">
            <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold">Publications</span>
              <span className="text-zinc-400">{totaux.reels} reel(s) · {n(totaux.reactions)} réactions · {n(totaux.comments)} commentaires · {n(totaux.shares)} partages</span>
              <div className="flex w-full gap-2 sm:ml-auto sm:w-auto">
                <select value={filtre} onChange={(e) => setFiltre(e.target.value as typeof filtre)} className="min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-1">
                  <option value="tout">Tout</option>
                  <option value="reel">Reels</option>
                  <option value="publication">Autres publications</option>
                </select>
                <select value={tri} onChange={(e) => setTri(e.target.value as Tri)} className="min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-1">
                  <option value="date">Plus récentes</option>
                  <option value="plays">Plus vues</option>
                  <option value="reactions">Plus de réactions</option>
                  <option value="comments">Plus commentées</option>
                  <option value="shares">Plus partagées</option>
                </select>
              </div>
            </div>
            <div className="space-y-2">
              {posts.map((x) => (
                <a key={x.id} href={x.url} target="_blank" rel="noreferrer" className="flex flex-wrap items-center gap-3 rounded-lg border border-zinc-800 p-2 hover:border-zinc-600 sm:flex-nowrap">
                  {x.picture ? <img src={x.picture} alt="" className="h-16 w-12 rounded object-cover" /> : <div className="flex h-16 w-12 items-center justify-center rounded bg-zinc-800 text-xl">{x.kind === "reel" ? "🎬" : "📝"}</div>}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm">{x.text || (x.kind === "reel" ? "Reel sans texte" : "Publication sans texte")}</div>
                    <div className="text-xs text-zinc-500">{x.kind === "reel" ? "Reel" : "Publication"} · {date(x.createdAt)}</div>
                  </div>
                  <div className="grid w-full grid-cols-4 gap-3 text-center text-xs sm:w-auto">
                    <div><div className="font-semibold">{n(x.plays)}</div><div className="text-zinc-500">vues</div></div>
                    <div><div className="font-semibold">{n(x.reactions)}</div><div className="text-zinc-500">réactions</div></div>
                    <div><div className="font-semibold">{n(x.comments)}</div><div className="text-zinc-500">comm.</div></div>
                    <div><div className="font-semibold">{n(x.shares)}</div><div className="text-zinc-500">partages</div></div>
                  </div>
                </a>
              ))}
            </div>
          </div>
          <Republication notify={notify} />
          {etat.warnings?.length ? <div className="space-y-1 text-xs text-amber-300">{etat.warnings.map((w, i) => <div key={i}>⚠️ {w}</div>)}</div> : null}
          <div className="text-xs text-zinc-500">Lu le {etat.at ? new Date(etat.at).toLocaleString("fr-FR") : ""} avec l'API officielle de Meta. « - » : chiffre que Meta ne donne pas pour cette publication.</div>
        </>
      ) : null}
    </div>
  );
};
