import React, { useEffect, useState } from "react";

// Équipe Miftâh : file de publication (validation de Fabrice avant chaque envoi), agents, chiffres et réglages.

type Platform = "tiktok" | "instagram" | "youtube";
type Post = {
  id: number;
  jobId: number;
  title: string;
  series: string;
  episode: number;
  video: string;
  plannedAt: number;
  platforms: Platform[];
  texts: { tiktok: string; instagram: string; youtubeTitle: string; youtube: string };
  status: string;
  checks: { ok: boolean; problems: string[]; at: number };
  results: Partial<Record<Platform, { status: string; url?: string; detail: string; at: number; capture?: string }>>;
};
type Report = { at: number; text: string };
type VStat = { id: string; url: string; caption: string; postedAt: number | null; views: number; likes: number; comments: number; shares: number };
type State = {
  settings: { handle: string; slots: string[]; days: number[]; platforms: Platform[]; spacingH: number; visible: boolean };
  posts: Post[];
  stats: { at: number; followers: number | null; videos: VStat[]; instagram?: { followers: number; following: number; posts: number; items: VStat[] } | null }[];
  journal: { at: number; agent: string; text: string }[];
  reports: { veille?: Report; analyse?: Report; strategie?: Report };
  bestHours: { videos: number; enough: boolean; hours: { h: number; n: number; median: number }[] };
  sessions: Record<Platform, boolean> | null;
  busy: string[];
  publishing: boolean;
};

const NAMES: Record<Platform, string> = { tiktok: "TikTok", instagram: "Instagram", youtube: "YouTube" };
const DAYS = ["Dim", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam"];
const TONE: Record<string, string> = { "à valider": "bg-amber-600", validé: "bg-blue-600", "en cours": "bg-purple-600", publié: "bg-emerald-600", partiel: "bg-orange-600", bloqué: "bg-red-700", erreur: "bg-red-600" };

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { headers: { "Content-Type": "application/json" }, ...init });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((b as { error?: string }).error ?? `Erreur ${r.status}`);
  return b as T;
}
const Btn: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: "go" | "ok" | "stop" | "plain" }> = ({ tone = "plain", className = "", ...p }) => (
  <button
    {...p}
    className={`rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-40 ${tone === "ok" ? "bg-emerald-500 text-black hover:bg-emerald-400" : tone === "go" ? "bg-green-500 text-black hover:bg-green-400" : tone === "stop" ? "bg-red-600 text-white hover:bg-red-500" : "border border-zinc-700 bg-zinc-900 hover:border-zinc-500"} ${className}`}
  />
);
const inputCls = "rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm";
const when = (t: number) => new Date(t).toLocaleString("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
const toLocalInput = (t: number) => {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

export const EquipePanel: React.FC<{ notify: (m: string) => void }> = ({ notify }) => {
  const [s, setS] = useState<State | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [draft, setDraft] = useState<Post["texts"] | null>(null);
  const [slots, setSlots] = useState("");
  const load = () => call<State>("/api/equipe").then((x) => { setS(x); setSlots((v) => v || x.settings.slots.join(", ")); }).catch((e) => notify(e.message));
  useEffect(() => {
    load();
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, []);
  const act = (p: Post, body: object) => call<Post>(`/api/equipe/posts/${p.id}`, { method: "PUT", body: JSON.stringify(body) }).then(load).catch((e) => notify(e.message));
  const settings = (patch: Partial<State["settings"]>) => call("/api/equipe/settings", { method: "PUT", body: JSON.stringify({ ...s!.settings, ...patch }) }).then(load).catch((e) => notify(e.message));
  const run = (a: string) => call(`/api/equipe/run/${a}`, { method: "POST" }).then(() => { notify("C'est lancé, le résultat arrive dans le journal."); setTimeout(load, 3000); }).catch((e) => notify(e.message));
  if (!s) return <p className="text-sm text-zinc-500">Chargement…</p>;
  const last = s.stats[0];

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-2xl border border-zinc-800 p-4">
        <h2 className="text-xl font-bold">🤝 Équipe Miftâh</h2>
        <p className="mt-1 text-sm text-zinc-400">
          Chaque épisode terminé dans le Studio arrive ici, relu et placé au prochain créneau. Rien ne part sans ton clic sur « Valider ». À l'heure prévue, Rehook poste lui-même avec son navigateur : ton PC et Rehook doivent être allumés.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          {(["tiktok", "instagram", "youtube"] as Platform[]).map((p) => (
            <span key={p} className={`rounded-full px-3 py-1 ${s.sessions?.[p] ? "bg-emerald-700" : "bg-zinc-800"}`}>
              {NAMES[p]} : {s.sessions == null ? "navigateur fermé" : s.sessions[p] ? "connecté" : "non connecté"}
            </span>
          ))}
          <Btn tone="go" onClick={() => call("/api/equipe/connexion", { method: "POST" }).then(() => notify("Connecte-toi dans la fenêtre qui s'ouvre, une seule fois. Rehook garde la session.")).catch((e) => notify(e.message))}>
            Connecter mes comptes
          </Btn>
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="text-lg font-bold">File de publication</h3>
        {!s.posts.length ? <p className="text-sm text-zinc-500">Vide. Les épisodes terminés dans le Studio Miftâh arrivent ici tout seuls.</p> : null}
        {s.posts.map((p) => (
          <div key={p.id} className="rounded-2xl border border-zinc-800 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <b>
                {p.series} · ép. {p.episode} · {p.title}
              </b>
              <span className={`rounded-full px-2 text-xs ${TONE[p.status] ?? "bg-zinc-700"}`}>{p.status}</span>
              <span className="text-sm text-zinc-400">{when(p.plannedAt)}</span>
              <span className="flex-1" />
              {["à valider", "erreur", "partiel"].includes(p.status) ? (
                <Btn tone="ok" disabled={!p.checks.ok} onClick={() => act(p, { action: "valider" })}>
                  Valider
                </Btn>
              ) : null}
              {["à valider", "validé", "erreur", "partiel"].includes(p.status) ? (
                <Btn disabled={!p.checks.ok} onClick={() => confirm(`Publier « ${p.title} » maintenant sur ${p.platforms.map((x) => NAMES[x]).join(", ")} ?`) && act(p, { action: "maintenant" })}>
                  Publier maintenant
                </Btn>
              ) : null}
              {p.status === "validé" ? <Btn onClick={() => act(p, { action: "attente" })}>Remettre en attente</Btn> : null}
              <Btn onClick={() => { setOpen(open === p.id ? null : p.id); setDraft(p.texts); }}>{open === p.id ? "Fermer" : "Modifier"}</Btn>
              <Btn tone="stop" disabled={p.status === "en cours"} onClick={() => confirm("Retirer cette vidéo de la file ?") && call(`/api/equipe/posts/${p.id}`, { method: "DELETE" }).then(load).catch((e) => notify(e.message))}>
                Retirer
              </Btn>
            </div>
            <div className={`mt-2 rounded-lg p-2 text-xs ${p.checks.ok ? "bg-emerald-900/40 text-emerald-300" : "bg-red-900/30 text-red-300"}`}>
              {p.checks.ok ? "Relecteur : rien à signaler." : <ul className="list-disc pl-4">{p.checks.problems.map((x, i) => <li key={i}>{x}</li>)}</ul>}
            </div>
            {Object.entries(p.results).length ? (
              <div className="mt-2 flex flex-wrap gap-2 text-xs">
                {Object.entries(p.results).map(([pf, r]) => (
                  <span key={pf} className={`rounded px-2 py-1 ${r!.status === "ok" ? "bg-emerald-800" : "bg-red-800"}`}>
                    {NAMES[pf as Platform]} : {r!.status === "ok" ? "publié" : "échec"} {r!.url ? <a className="underline" href={r!.url} target="_blank" rel="noreferrer">voir</a> : null} {r!.capture ? <a className="underline" href={`/api/equipe/capture/${r!.capture}`} target="_blank" rel="noreferrer">capture</a> : null}
                    {r!.status !== "ok" ? ` · ${r!.detail}` : ""}
                  </span>
                ))}
              </div>
            ) : null}
            {open === p.id && draft ? (
              <div className="mt-3 grid gap-2">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <label>
                    Heure :{" "}
                    <input type="datetime-local" className={inputCls} value={toLocalInput(p.plannedAt)} onChange={(e) => act(p, { plannedAt: new Date(e.target.value).getTime() })} />
                  </label>
                  <Btn onClick={() => act(p, { action: "creneau" })}>Prochain créneau libre</Btn>
                  {(["tiktok", "instagram", "youtube"] as Platform[]).map((pf) => (
                    <label key={pf} className="flex items-center gap-1">
                      <input type="checkbox" checked={p.platforms.includes(pf)} onChange={(e) => act(p, { platforms: e.target.checked ? [...p.platforms, pf] : p.platforms.filter((x) => x !== pf) })} /> {NAMES[pf]}
                    </label>
                  ))}
                </div>
                <label className="text-xs text-zinc-400">TikTok<textarea className={inputCls + " w-full"} rows={6} value={draft.tiktok} onChange={(e) => setDraft({ ...draft, tiktok: e.target.value })} /></label>
                <label className="text-xs text-zinc-400">Instagram<textarea className={inputCls + " w-full"} rows={6} value={draft.instagram} onChange={(e) => setDraft({ ...draft, instagram: e.target.value })} /></label>
                <label className="text-xs text-zinc-400">Titre YouTube<input className={inputCls + " w-full"} value={draft.youtubeTitle} onChange={(e) => setDraft({ ...draft, youtubeTitle: e.target.value })} /></label>
                <label className="text-xs text-zinc-400">Description YouTube<textarea className={inputCls + " w-full"} rows={6} value={draft.youtube} onChange={(e) => setDraft({ ...draft, youtube: e.target.value })} /></label>
                <div className="flex gap-2">
                  <Btn tone="go" onClick={() => act(p, { texts: draft })}>Enregistrer et faire relire</Btn>
                  <Btn onClick={() => setDraft(p.texts)}>Annuler les changements</Btn>
                </div>
              </div>
            ) : null}
          </div>
        ))}
      </section>

      <section className="grid gap-3 lg:grid-cols-3">
        {(
          [
            ["veille", "🔭 Veilleur", "Ce qui marche cette semaine sur #coran, #quran, #apprendrelarabe… (chaque matin)", s.reports.veille],
            ["analyse", "📈 Analyste", `Les chiffres de @${s.settings.handle} et les heures qui marchent pour ce compte (relevés toutes les 6 h, bilan le lundi)`, s.reports.analyse],
            ["strategie", "🧭 Stratège", "Trois idées d'épisodes à partir de la veille et des chiffres, à vérifier et valider (le lundi)", s.reports.strategie],
          ] as [string, string, string, Report | undefined][]
        ).map(([k, name, what, r]) => (
          <div key={k} className="flex flex-col gap-2 rounded-2xl border border-zinc-800 p-3">
            <div className="flex items-center gap-2">
              <b className="flex-1">{name}</b>
              <Btn onClick={() => run(k)} disabled={s.busy.includes(name.split(" ")[1])}>
                {s.busy.includes(name.split(" ")[1]) ? "Au travail…" : "Lancer maintenant"}
              </Btn>
            </div>
            <p className="text-xs text-zinc-500">{what}</p>
            {r ? (
              <>
                <span className="text-xs text-zinc-500">{when(r.at)}</span>
                <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-lg bg-zinc-900 p-2 text-xs">{r.text}</pre>
              </>
            ) : (
              <p className="text-xs text-zinc-500">Pas encore de rapport.</p>
            )}
          </div>
        ))}
      </section>

      <section className="rounded-2xl border border-zinc-800 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="flex-1 text-lg font-bold">Chiffres de @{s.settings.handle}</h3>
          <Btn onClick={() => run("stats")}>Relever maintenant</Btn>
        </div>
        {last ? (
          <>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <div className="rounded-xl border border-zinc-800 p-3">
                <div className="text-sm font-semibold">📸 Instagram</div>
                {last.instagram ? (
                  <div className="mt-1 flex gap-4 text-sm">
                    <span><b className="text-lg">{last.instagram.followers}</b> abonnés</span>
                    <span><b className="text-lg">{last.instagram.posts}</b> publications</span>
                    <span><b className="text-lg">{last.instagram.items.reduce((a, v) => a + v.likes, 0)}</b> j'aime (derniers posts)</span>
                  </div>
                ) : (
                  <p className="mt-1 text-xs text-zinc-500">Pas lus : connecte Instagram dans « Connecter mes comptes », puis « Relever maintenant ».</p>
                )}
              </div>
              <div className="rounded-xl border border-zinc-800 p-3">
                <div className="text-sm font-semibold">🎵 TikTok</div>
                <div className="mt-1 flex gap-4 text-sm">
                  <span><b className="text-lg">{last.followers ?? "?"}</b> abonnés</span>
                  <span><b className="text-lg">{last.videos.length}</b> vidéos relevées</span>
                  <span><b className="text-lg">{last.videos.reduce((a, v) => a + v.views, 0)}</b> vues</span>
                </div>
              </div>
            </div>
            <p className="mt-1 text-xs text-zinc-500">Relevé le {when(last.at)}</p>
            {last.instagram?.items.length ? (
              <div className="mt-2 max-h-80 overflow-auto">
                <div className="text-sm font-semibold">Derniers posts Instagram</div>
                <table className="w-full text-left text-xs">
                  <thead className="text-zinc-400">
                    <tr><th className="p-1">Publié</th><th className="p-1">Vues</th><th className="p-1">J'aime</th><th className="p-1">Comm.</th><th className="p-1">Post</th></tr>
                  </thead>
                  <tbody>
                    {last.instagram.items.map((v) => (
                      <tr key={v.id} className="border-t border-zinc-800">
                        <td className="p-1">{v.postedAt ? new Date(v.postedAt * 1000).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "?"}</td>
                        <td className="p-1">{v.views || "-"}</td><td className="p-1">{v.likes}</td><td className="p-1">{v.comments}</td>
                        <td className="p-1"><a className="underline" href={v.url} target="_blank" rel="noreferrer">{v.caption.slice(0, 50) || "voir"}</a></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            <div className="mt-2 text-sm font-semibold">Vidéos TikTok</div>
            <p className="mt-2 text-sm">
              {s.bestHours.enough
                ? `Heures qui marchent le mieux : ${s.bestHours.hours.slice(0, 3).map((h) => `${h.h} h (${h.median} vues)`).join(", ")}.`
                : `Pas encore assez de vidéos pour choisir les heures avec tes chiffres (${s.bestHours.videos} relevées, il en faut au moins 8).`}
              {s.bestHours.enough ? (
                <Btn className="ml-2" onClick={() => { const v = s.bestHours.hours.slice(0, 2).map((h) => `${String(h.h).padStart(2, "0")}:00`); setSlots(v.join(", ")); settings({ slots: v }); }}>
                  Utiliser ces heures
                </Btn>
              ) : null}
            </p>
            <div className="mt-2 max-h-80 overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-zinc-400">
                  <tr><th className="p-1">Publiée</th><th className="p-1">Vues</th><th className="p-1">J'aime</th><th className="p-1">Comm.</th><th className="p-1">Partages</th><th className="p-1">Vidéo</th></tr>
                </thead>
                <tbody>
                  {last.videos.map((v) => (
                    <tr key={v.id} className="border-t border-zinc-800">
                      <td className="p-1">{v.postedAt ? new Date(v.postedAt * 1000).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "?"}</td>
                      <td className="p-1">{v.views}</td><td className="p-1">{v.likes}</td><td className="p-1">{v.comments}</td><td className="p-1">{v.shares}</td>
                      <td className="p-1"><a className="underline" href={v.url} target="_blank" rel="noreferrer">{v.caption.slice(0, 50) || "voir"}</a></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <p className="mt-1 text-sm text-zinc-500">Pas encore de relevé.</p>
        )}
      </section>

      <section className="grid gap-3 rounded-2xl border border-zinc-800 p-4 sm:grid-cols-2">
        <h3 className="text-lg font-bold sm:col-span-2">Réglages de l'équipe</h3>
        <label className="flex flex-col gap-1 text-sm">
          Créneaux de publication (heure de Paris, séparés par des virgules)
          <input className={inputCls} value={slots} onChange={(e) => setSlots(e.target.value)} onBlur={() => settings({ slots: slots.split(/[,\s]+/).filter(Boolean) })} />
          <span className="text-xs text-zinc-500">19:00 est un point de départ, pas une heure prouvée pour ton compte : l'analyste te proposera les bonnes heures avec tes chiffres.</span>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Écart minimum entre deux vidéos (heures)
          <input type="number" min={1} max={168} className={inputCls} value={s.settings.spacingH} onChange={(e) => settings({ spacingH: Number(e.target.value) })} />
        </label>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          Jours :
          {DAYS.map((d, i) => (
            <label key={d} className="flex items-center gap-1">
              <input type="checkbox" checked={s.settings.days.includes(i)} onChange={(e) => settings({ days: e.target.checked ? [...s.settings.days, i] : s.settings.days.filter((x) => x !== i) })} /> {d}
            </label>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          Réseaux par défaut :
          {(["tiktok", "instagram", "youtube"] as Platform[]).map((pf) => (
            <label key={pf} className="flex items-center gap-1">
              <input type="checkbox" checked={s.settings.platforms.includes(pf)} onChange={(e) => settings({ platforms: e.target.checked ? [...s.settings.platforms, pf] : s.settings.platforms.filter((x) => x !== pf) })} /> {NAMES[pf]}
            </label>
          ))}
        </div>
        <label className="flex flex-col gap-1 text-sm">
          Compte TikTok suivi
          <input className={inputCls} defaultValue={s.settings.handle} onBlur={(e) => settings({ handle: e.target.value })} />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={s.settings.visible} onChange={(e) => settings({ visible: e.target.checked })} /> Montrer la fenêtre pendant la publication
        </label>
      </section>

      <section className="rounded-2xl border border-zinc-800 p-4">
        <h3 className="text-lg font-bold">Journal de l'équipe</h3>
        <div className="mt-2 max-h-80 overflow-auto text-xs">
          {s.journal.map((j, i) => (
            <div key={i} className="border-t border-zinc-800 py-1">
              <span className="text-zinc-500">{new Date(j.at).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span> <b>{j.agent}</b> : {j.text}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
