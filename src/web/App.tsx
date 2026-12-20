import React, { useCallback, useEffect, useState, useRef } from "react";
import { AvatarPanel } from "./components/AvatarPanel";
import { ImportsPanel } from "./components/ImportsPanel";
import { api, fmtClock, fmtNum, timeAgo, type Alert, type Job, type Stats, type VideoCard as Card } from "./api";
import { AlertsPanel } from "./components/AlertsPanel";
import { RecorderPanel } from "./components/RecorderPanel";
import { MontagePanel } from "./components/MontagePanel";
import { TrendsPanel } from "./components/TrendsPanel";
import { IdeasPanel } from "./components/IdeasPanel";
import { FeedPanel } from "./components/FeedPanel";
import { ChannelSwitcher } from "./components/ChannelSwitcher";
import { StudioPanel } from "./components/StudioPanel";
import { VoixPanel } from "./components/VoixPanel";
import { MiftahPanel } from "./components/MiftahPanel";
import { EquipePanel } from "./components/EquipePanel";
import { FacebookPanel } from "./components/FacebookPanel";
import { HomePanel } from "./components/HomePanel";
import { IS_STATIC } from "./staticApi";
import { PlanningPanel } from "./components/PlanningPanel";
import { VideoCard } from "./components/VideoCard";
import { VideoModal } from "./components/VideoModal";
import { RecreateModal } from "./components/RecreateModal";
import { JobsPanel } from "./components/JobsPanel";
import { TasksButton } from "./components/TasksButton";
import { AccountsPanel } from "./components/AccountsPanel";
import { SettingsModal } from "./components/SettingsModal";
import { ImportModal } from "./components/ImportModal";

type Tab = "feed" | "viral" | "all" | "saved" | "followed" | "accounts" | "jobs" | "alerts" | "recorder" | "montage" | "planning" | "studio" | "home" | "imports" | "miftah" | "equipe" | "voix" | "avatar" | "facebook";

const PERIODS = [
  { k: "24h", l: "24 h" },
  { k: "3d", l: "3 jours" },
  { k: "7d", l: "7 jours" },
  { k: "all", l: "Tout" },
];

export const App: React.FC = () => {
  const [tab, setTab] = useState<Tab>("home");
  const [period, setPeriod] = useState("7d");
  const [duration, setDuration] = useState("all");
  const [sort, setSort] = useState("views");
  const [unfollowed, setUnfollowed] = useState(true);
  const [favOnly, setFavOnly] = useState(false);
  const [accountId, setAccountId] = useState<number | null>(null);
  const [followedAccounts, setFollowedAccounts] = useState<{ id: number; handle: string; avatar_url: string | null; videos: number }[]>([]);
  useEffect(() => {
    const h = (e: Event) => {
      const id = (e as CustomEvent<number | null>).detail ?? null;
      setAccountId(id);
      setTab("followed");
    };
    window.addEventListener("rehook:goto-followed", h);
    return () => window.removeEventListener("rehook:goto-followed", h);
  }, []);
  const [q, setQ] = useState("");
  const [stats, setStats] = useState<Stats | null>(null);
  const [cards, setCards] = useState<Card[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<Card | null>(null);
  const [recreate, setRecreate] = useState<Card | null>(null);
  const [recreateTwist, setRecreateTwist] = useState("");
  const [zoomCard, setZoomCard] = useState<Card | null>(null);
  const [zoom, setZoom] = useState<number>(() => Number(localStorage.getItem("rehook.zoom") ?? 2));
  const setZoomSaved = (z: number) => {
    setZoom(z);
    localStorage.setItem("rehook.zoom", String(z));
  };
  const [showSettings, setShowSettings] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [channelName, setChannelName] = useState("");
  useEffect(() => {
    api.channels().then((r) => setChannelName(r.channels.find((c) => c.id === r.active)?.name ?? "")).catch(() => {});
  }, []);
  const [notifPermission, setNotifPermission] = useState<string>(typeof Notification !== "undefined" ? Notification.permission : "unsupported");
  const [toast, setToast] = useState<string | null>(null);
  const [updating, setUpdating] = useState<{ log: string[]; phase: string; error: string | null } | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  // Sur l'ordinateur, l'import a son écran (« Mes imports ») ; dans la version en ligne, une fenêtre.
  const openImport = () => {
    if (IS_STATIC) return setShowImport(true);
    setTab("imports");
    window.scrollTo(0, 0);
  };
  // Interface mise à jour sans redémarrage du programme : la page se recharge seule, sauf pendant un enregistrement d'écran.
  const seenBuild = useRef("");
  const [newBuild, setNewBuild] = useState(false);
  useEffect(() => {
    const b = stats?.update.uiBuild ?? "";
    if (!b) return;
    if (!seenBuild.current) seenBuild.current = b;
    else if (seenBuild.current !== b) setNewBuild(true);
  }, [stats?.update.uiBuild]);
  useEffect(() => {
    if (!newBuild) return;
    const t = setInterval(() => {
      if (!(window as unknown as { rehookRecording?: boolean }).rehookRecording) location.reload();
    }, 1500);
    return () => clearInterval(t);
  }, [newBuild]);

  const startUpdate = async () => {
    try {
      await api.updateApply();
      setUpdating({ log: [], phase: "updating", error: null });
    } catch (e) {
      notify((e as Error).message);
    }
  };
  const checkUpdateNow = async () => {
    setCheckingUpdate(true);
    try {
      const r = await api.updateCheck();
      if (r.error) notify("Vérification impossible : " + r.error);
      else notify(r.available ? `Mise à jour disponible (${r.changes.length} changement(s))` : "Rehook est à jour");
      loadStats();
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setCheckingUpdate(false);
    }
  };
  // Mise à jour automatique lancée par le serveur : on affiche le suivi, la page se rechargera toute seule.
  useEffect(() => {
    const ph = stats?.update.phase;
    if (!updating && (ph === "updating" || ph === "restarting")) setUpdating({ log: [], phase: ph, error: null });
  }, [stats?.update.phase, updating]);
  // Pendant une mise à jour : suivre le journal, puis attendre le retour du serveur et recharger.
  useEffect(() => {
    if (!updating) return;
    let gone = false;
    const t = setInterval(async () => {
      try {
        const st = await api.updateState();
        if (gone) {
          clearInterval(t);
          location.reload();
          return;
        }
        setUpdating({ log: st.log, phase: st.phase, error: st.error });
        if (st.phase === "error") clearInterval(t);
        // Mise à jour de l'interface seule : le programme n'a pas redémarré, on ferme le suivi (la page se recharge d'elle-même).
        if (st.phase === "idle") {
          clearInterval(t);
          setUpdating(null);
          loadStats();
        }
      } catch {
        gone = true; // serveur en train de redémarrer
      }
    }, 1500);
    return () => clearInterval(t);
  }, [updating]);

  const notify = useCallback((m: string) => {
    setToast(m);
    setTimeout(() => setToast(null), 4000);
  }, []);

  useEffect(() => {
    const h = () => setTab("montage");
    window.addEventListener("rehook:goto-montage", h);
    return () => window.removeEventListener("rehook:goto-montage", h);
  }, []);

  const loadStats = useCallback(() => api.stats().then(setStats).catch((e: Error) => setError(e.message)), []);
  const loadJobs = useCallback(() => api.jobs().then(setJobs).catch(() => {}), []);
  const lastAlertId = React.useRef<number | null>(null);
  const loadAlerts = useCallback(
    () =>
      api
        .alerts()
        .then((list) => {
          setAlerts(list);
          const newest = list[0]?.id ?? null;
          if (lastAlertId.current !== null && newest !== null && newest > lastAlertId.current) {
            const fresh = list.filter((a) => a.id > (lastAlertId.current ?? 0) && !a.seen);
            for (const a of fresh.slice(0, 3)) {
              if (typeof Notification !== "undefined" && Notification.permission === "granted") {
                const n = new Notification("Rehook : ça explose", { body: a.message, tag: `rehook-${a.id}` });
                n.onclick = () => window.open(a.video.url, "_blank");
              }
            }
            if (fresh.length) {
              notify(fresh[0].message);
              beep();
            }
          }
          lastAlertId.current = newest;
        })
        .catch(() => {}),
    [notify],
  );
  const askNotif = () => {
    if (typeof Notification === "undefined") return;
    Notification.requestPermission().then(setNotifPermission);
  };

  const loadVideos = useCallback(() => {
    if (tab !== "viral" && tab !== "all" && tab !== "saved" && tab !== "followed") return;
    setLoading(true);
    if (tab === "followed") api.accounts().then((as) => setFollowedAccounts(as.filter((a) => a.followed).map((a) => ({ id: a.id, handle: a.handle, avatar_url: a.avatar_url, videos: a.videos })))).catch(() => {});
    const params: Record<string, string> =
      tab === "followed"
        ? { view: "all", period: "all", duration, sort: sort === "views" ? "recent" : sort, unfollowed: "1", followed: "1", q, ...(accountId ? { accountId: String(accountId) } : {}) }
        : { view: tab === "saved" ? "favorites" : favOnly ? "favorites" : tab, period: tab === "saved" ? "all" : period, duration, sort, unfollowed: tab === "saved" ? "1" : unfollowed ? "1" : "0", q };
    api
      .videos(params)
      .then((v) => {
        setCards(tab === "viral" && favOnly ? v.filter((c) => c.metrics.viral) : v);
        setError(null);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [tab, period, duration, sort, unfollowed, favOnly, q, accountId]);

  useEffect(() => {
    loadVideos();
  }, [loadVideos]);

  useEffect(() => {
    loadStats();
    loadJobs();
    loadAlerts();
    const t = setInterval(() => {
      loadStats();
      loadJobs();
      loadAlerts();
    }, 5000);
    return () => clearInterval(t);
  }, [loadStats, loadJobs, loadAlerts]);

  // Quand un relevé se termine, on recharge la grille.
  const wasRunning = React.useRef(false);
  useEffect(() => {
    const running = !!stats?.run.running;
    if (wasRunning.current && !running) {
      loadVideos();
      notify("Relevé terminé : " + (stats?.lastRun?.summary ?? ""));
    }
    wasRunning.current = running;
  }, [stats, loadVideos, notify]);

  const activeJobs = jobs.filter((j) => j.status === "queued" || j.status === "running").length;

  const refresh = async () => {
    try {
      const r = await api.refresh();
      notify(r.started ? "Relevé lancé" : "Un relevé est déjà en cours");
      loadStats();
    } catch (e) {
      notify((e as Error).message);
    }
  };

  const toggleFav = async (c: Card) => {
    const r = await api.favorite(c.id);
    setCards((cs) => cs.map((x) => (x.id === c.id ? { ...x, favorite: r.favorite } : x)));
    if (detail?.id === c.id) setDetail({ ...detail, favorite: r.favorite });
  };

  return (
    <div className="min-h-screen overflow-x-hidden pb-24 sm:pb-20 lg:[overflow-x:clip]">
      <header className="sticky top-0 z-20 lg:static border-b border-zinc-800 bg-zinc-950/90 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center gap-2 px-3 py-2 sm:flex-wrap sm:gap-4 sm:px-4 sm:py-3">
          <div className="flex items-center gap-2">
            <img src="icons/rehook.svg" alt="Accueil" title="Accueil" onClick={() => setTab("home")} className="h-8 w-8 cursor-pointer rounded-lg sm:h-10 sm:w-10 sm:rounded-xl" />
            <span className="brand-word hidden text-2xl uppercase text-white min-[420px]:inline">Rehook</span>
          </div>
          <div className="hidden flex-wrap gap-2 sm:flex">
            <Stat value={stats?.viralToday} label="virales aujourd'hui" accent />
            <Stat value={stats?.total} label="vidéos relevées" />
            <Stat value={stats?.followed} label="comptes suivis" />
          </div>
          <div className="ml-auto flex items-center gap-2">
            <ChannelSwitcher notify={notify} />
            {!IS_STATIC ? <TasksButton /> : null}
            <button onClick={openImport} className="hidden rounded-lg border border-zinc-700 px-3 py-2 text-sm hover:bg-zinc-800 sm:block">
              + Importer une URL
            </button>
            <button onClick={() => setShowSettings(true)} hidden={IS_STATIC} className="hidden rounded-lg border border-zinc-700 px-3 py-2 text-sm hover:bg-zinc-800 sm:block" aria-label="Réglages">
              Réglages
            </button>
            <button
              onClick={refresh}
              hidden={IS_STATIC}
              disabled={stats?.run.running}
              aria-label="Actualiser"
              className="rounded-lg bg-zinc-100 px-3 py-2 text-sm font-semibold text-black hover:bg-white disabled:opacity-50"
            >
              <span className="sm:hidden">{stats?.run.running ? "…" : "↻"}</span>
              <span className="hidden sm:inline">{stats?.run.running ? "Relevé en cours…" : "Actualiser"}</span>
            </button>
          </div>
        </div>
        <div className="mx-auto hidden max-w-7xl flex-wrap items-center gap-2 px-3 pb-2 text-xs text-zinc-400 sm:flex sm:px-4">
          <span className={`h-2 w-2 rounded-full ${stats?.run.running ? "animate-pulse bg-amber-400" : "bg-emerald-500"}`} />
          {stats?.run.running ? (
            <span>Relevé en cours : {stats.run.step || "démarrage"}</span>
          ) : stats?.lastRun?.finished_at ? (
            <span>
              Actualisé {timeAgo(stats.lastRun.finished_at, stats.now)}.
              {stats.nextRefresh ? ` Prochaine actualisation vers ${fmtClock(stats.nextRefresh)}.` : " Actualisation automatique désactivée."}
            </span>
          ) : (
            <span>Aucun relevé pour l'instant. Cliquez sur Actualiser.</span>
          )}
          {stats ? (
            <span className="ml-2 text-zinc-500">
              {stats.run.watch.running
                ? "Veille : relevé en cours…"
                : stats.settings.watchMinutes > 0
                  ? `Veille toutes les ${stats.settings.watchMinutes} min${stats.run.watch.lastAt ? `, dernier relevé ${timeAgo(stats.run.watch.lastAt, stats.now)} (${stats.run.watch.lastCount} vidéos)` : ""}.`
                  : "Veille désactivée."}
            </span>
          ) : null}
          {stats?.providers.autoExit ? <span className="text-zinc-500">Fermer cet onglet arrête Rehook.</span> : null}
          {stats?.providers.updatable ? (
            stats.update.available ? (
              <button onClick={startUpdate} className="rounded bg-green-500 px-2 py-0.5 text-xs font-semibold text-black hover:bg-green-400" title={stats.update.changes.join("\n")}>
                ⬆️ Mise à jour disponible : installer sans fermer
              </button>
            ) : (
              <button onClick={checkUpdateNow} disabled={checkingUpdate} className="text-zinc-500 hover:text-zinc-300" title={`Version ${stats.update.current}`}>
                {checkingUpdate ? "Vérification…" : `v. ${stats.update.current || "?"} · vérifier les mises à jour`}
              </button>
            )
          ) : null}
          {stats && !stats.providers.anthropic ? (
            <span className="ml-2 rounded bg-amber-500/15 px-2 py-0.5 text-amber-300">ANTHROPIC_API_KEY manquante : la recréation ne marchera pas</span>
          ) : null}
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-3 pt-3 sm:px-4 sm:pt-4">
        {/* Téléphone : résumé d'une ligne, la navigation est en bas de l'écran. */}
        <div className="mb-2 flex items-center gap-2 text-xs text-zinc-400 sm:hidden">
          <span className={`h-2 w-2 shrink-0 rounded-full ${stats?.run.running ? "animate-pulse bg-amber-400" : "bg-emerald-500"}`} />
          <span className="truncate">
            {stats?.run.running ? `Relevé : ${stats.run.step || "démarrage"}` : `${fmtNum(stats?.viralToday ?? 0)} virales · ${fmtNum(stats?.total ?? 0)} vidéos · ${fmtNum(stats?.followed ?? 0)} suivis`}
          </span>
          {stats?.update.available ? (
            <button onClick={startUpdate} className="ml-auto shrink-0 rounded bg-green-500 px-2 py-0.5 font-semibold text-black">⬆️ Mise à jour</button>
          ) : null}
        </div>
        <nav className="scrollbar-thin -mx-3 hidden items-center gap-1 overflow-x-auto whitespace-nowrap border-b border-zinc-800 px-3 text-sm sm:mx-0 sm:flex sm:flex-wrap sm:px-0">
          <TabBtn active={tab === "home"} onClick={() => setTab("home")}>
            🏠 Accueil
          </TabBtn>
          <TabBtn active={tab === "feed"} onClick={() => setTab("feed")}>
            📺 Fil
          </TabBtn>
          <TabBtn active={tab === "viral"} onClick={() => setTab("viral")}>
            🔥 Viral <Count n={stats?.viralAll} />
          </TabBtn>
          <TabBtn active={tab === "all"} onClick={() => setTab("all")}>
            Toutes les vidéos <Count n={stats?.total} />
          </TabBtn>
          <TabBtn active={tab === "followed"} onClick={() => setTab("followed")}>
            👥 Suivis
          </TabBtn>
          <TabBtn active={tab === "saved"} onClick={() => setTab("saved")}>
            💾 Enregistrées
          </TabBtn>
          <TabBtn active={tab === "accounts"} onClick={() => setTab("accounts")}>
            Comptes <Count n={stats?.accounts} />
          </TabBtn>
          <TabBtn active={tab === "alerts"} onClick={() => { setTab("alerts"); api.alertsSeen().then(loadStats).catch(() => {}); }}>
            🚨 Alertes {stats?.unseenAlerts ? <span className="ml-1 rounded-full bg-red-500 px-2 text-xs font-bold text-white">{stats.unseenAlerts}</span> : <Count n={alerts.length} />}
          </TabBtn>
          <TabBtn hidden={IS_STATIC} active={tab === "imports"} onClick={() => setTab("imports")}>
            📥 Mes imports
          </TabBtn>
          <TabBtn hidden={IS_STATIC} active={tab === "miftah"} onClick={() => setTab("miftah")}>
            🌙 Miftâh
          </TabBtn>
          <TabBtn hidden={IS_STATIC} active={tab === "avatar"} onClick={() => setTab("avatar")}>
            🧑 Avatars
          </TabBtn>
          <TabBtn hidden={IS_STATIC} active={tab === "voix"} onClick={() => setTab("voix")}>
            🗣️ Voix
          </TabBtn>
          <TabBtn hidden={IS_STATIC} active={tab === "equipe"} onClick={() => setTab("equipe")}>
            🤝 Équipe
          </TabBtn>
          <TabBtn hidden={IS_STATIC} active={tab === "facebook"} onClick={() => setTab("facebook")}>
            📘 Facebook
          </TabBtn>
          <TabBtn active={tab === "studio"} onClick={() => setTab("studio")}>
            🎙️ Studio
          </TabBtn>
          <TabBtn hidden={IS_STATIC} active={tab === "recorder"} onClick={() => setTab("recorder")}>
            🎥 Enregistreur
          </TabBtn>
          <TabBtn hidden={IS_STATIC} active={tab === "montage"} onClick={() => setTab("montage")}>
            ✂️ Montage
          </TabBtn>
          <TabBtn hidden={IS_STATIC} active={tab === "planning"} onClick={() => setTab("planning")}>
            📅 Planning
          </TabBtn>
          <TabBtn hidden={IS_STATIC} active={tab === "jobs"} onClick={() => setTab("jobs")}>
            🎬 Recréations {activeJobs ? <span className="ml-1 rounded-full bg-green-500 px-2 text-xs font-bold text-black">{activeJobs}</span> : <Count n={jobs.length} />}
          </TabBtn>
        </nav>

        {tab === "feed" ? (
          <FeedPanel
            notify={notify}
            onOpen={(c) => setDetail(c)}
            onRecreate={(c) => setRecreate(c)}
            onChanged={() => {
              loadStats();
            }}
          />
        ) : null}
        {tab === "viral" || tab === "all" || tab === "saved" || tab === "followed" ? (
          <>
            {tab === "followed" ? (
              <div className="scrollbar-thin mt-3 flex items-center gap-1 overflow-x-auto whitespace-nowrap pb-1 text-xs">
                <button onClick={() => setAccountId(null)} className={`rounded-full border px-3 py-1 ${accountId === null ? "border-green-500 bg-green-500/15 text-green-300" : "border-zinc-700 hover:bg-zinc-800"}`}>Tous les comptes suivis</button>
                {followedAccounts.map((a) => (
                  <button key={a.id} onClick={() => setAccountId(a.id)} className={`flex items-center gap-1 rounded-full border px-2 py-1 ${accountId === a.id ? "border-green-500 bg-green-500/15 text-green-300" : "border-zinc-700 hover:bg-zinc-800"}`}>
                    {a.avatar_url ? <img src={a.avatar_url} alt="" className="h-4 w-4 rounded-full" /> : null}@{a.handle}
                    <span className="text-zinc-500">{a.videos}</span>
                  </button>
                ))}
                <span className="ml-2 text-zinc-500">Toutes les vidéos relevées des comptes suivis, sans filtre de viralité. Le nombre par compte se règle dans Réglages.</span>
              </div>
            ) : null}
            {tab === "viral" ? <TrendsPanel /> : null}
            {tab === "viral" ? (
              <IdeasPanel
                notify={notify}
                hasModel={!!stats?.providers.anthropic}
                onRecreate={(id, twist) =>
                  api
                    .video(id)
                    .then((v) => {
                      setRecreateTwist(twist);
                      setRecreate(v);
                    })
                    .catch((e: Error) => notify(e.message))
                }
              />
            ) : null}
            <div className="scrollbar-thin -mx-3 my-3 flex items-center gap-2 overflow-x-auto whitespace-nowrap px-3 text-sm sm:mx-0 sm:my-4 sm:flex-wrap sm:overflow-visible sm:whitespace-normal sm:px-0">
              {tab === "viral" || tab === "all" ? <div className="flex overflow-hidden rounded-lg border border-zinc-700">
                {PERIODS.map((p) => (
                  <button
                    key={p.k}
                    onClick={() => setPeriod(p.k)}
                    className={`px-3 py-1.5 ${period === p.k ? "bg-zinc-100 text-black" : "hover:bg-zinc-800"}`}
                  >
                    {p.l}
                  </button>
                ))}
              </div> : null}
              <select value={duration} onChange={(e) => setDuration(e.target.value)} className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5">
                <option value="all">Toutes durées</option>
                <option value="short">Moins de 15 s</option>
                <option value="medium">15 s à 1 min</option>
                <option value="long">1 à 3 min</option>
                <option value="xlong">Plus de 3 min</option>
              </select>
              <select value={sort} onChange={(e) => setSort(e.target.value)} className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5">
                <option value="views">Les plus vues</option>
                <option value="vph">Vues par heure</option>
                <option value="growth">Croissance</option>
                <option value="engagement">Engagement</option>
                <option value="score">Score viral</option>
                <option value="recent">Les plus récentes</option>
              </select>
              {tab === "viral" || tab === "all" ? (
                <>
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-zinc-700 px-3 py-1.5">
                    <input type="checkbox" checked={unfollowed} onChange={(e) => setUnfollowed(e.target.checked)} className="accent-green-500" />
                    Comptes non suivis
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-zinc-700 px-3 py-1.5">
                    <input type="checkbox" checked={favOnly} onChange={(e) => setFavOnly(e.target.checked)} className="accent-green-500" />
                    ⭐ Favoris
                  </label>
                </>
              ) : null}
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Rechercher (légende, compte, hashtag)"
                className="min-w-44 flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 sm:min-w-60"
              />
              <div className="hidden items-center gap-1 rounded-lg border border-zinc-700 px-2 py-1 sm:flex" title="Taille des miniatures">
                <span className="text-xs text-zinc-500">Miniatures</span>
                {[1, 2, 3, 4].map((z) => (
                  <button key={z} onClick={() => setZoomSaved(z)} className={`rounded px-2 py-0.5 text-xs ${zoom === z ? "bg-zinc-100 text-black" : "hover:bg-zinc-800"}`}>
                    {["S", "M", "L", "XL"][z - 1]}
                  </button>
                ))}
              </div>
            </div>

            {error ? <p className="mb-4 rounded-lg bg-red-500/10 p-3 text-sm text-red-300">{error}</p> : null}
            {loading && !cards.length ? <p className="text-zinc-400">Chargement…</p> : null}
            {!loading && !cards.length ? (
              <div className="rounded-xl border border-dashed border-zinc-700 p-10 text-center text-zinc-400">
                <p className="text-lg font-semibold text-zinc-200">Rien à afficher avec ces filtres</p>
                <p className="mt-2 text-sm">
                  {tab === "viral"
                    ? "Une vidéo est « virale » si elle a moins de 7 jours et dépasse les seuils des réglages. Les nouvelles vidéos des comptes suivis arrivent à chaque découverte."
                    : tab === "saved"
                      ? "Rien d'enregistré pour l'instant. Dans le fil ou sur une fiche vidéo, clique sur « Enregistrer » pour garder une vidéo ici."
                      : "Élargissez la période, ajoutez des hashtags ou des comptes dans les réglages, importez une URL TikTok, ou lancez un relevé."}
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2 text-sm">
                  {period !== "all" ? (
                    <button onClick={() => setPeriod("all")} className="rounded-lg border border-zinc-600 px-3 py-1.5 hover:bg-zinc-800">
                      Voir toute la période
                    </button>
                  ) : null}
                  {tab === "viral" ? (
                    <button onClick={() => setTab("all")} className="rounded-lg border border-zinc-600 px-3 py-1.5 hover:bg-zinc-800">
                      Toutes les vidéos relevées
                    </button>
                  ) : null}
                  <button onClick={refresh} className="rounded-lg bg-green-500 px-3 py-1.5 font-semibold text-black hover:bg-green-400">
                    Lancer une découverte
                  </button>
                </div>
              </div>
            ) : null}
            <div className={`grid gap-4 grid-zoom-${zoom}`} style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${[160, 220, 300, 400][zoom - 1]}px), 1fr))` }}>
              {cards.map((c) => (
                <VideoCard
                  key={c.id}
                  card={c}
                  now={stats?.now}
                  onOpen={() => setDetail(c)}
                  onRecreate={() => setRecreate(c)}
                  onFavorite={() => toggleFav(c)}
                  onZoom={() => setZoomCard(c)}
                />
              ))}
            </div>
          </>
        ) : null}

        {tab === "accounts" ? <AccountsPanel notify={notify} onChanged={loadStats} /> : null}
        {tab === "jobs" ? <JobsPanel jobs={jobs} reload={loadJobs} notify={notify} /> : null}
        {tab === "recorder" ? <RecorderPanel notify={notify} /> : null}
        {tab === "studio" ? <StudioPanel notify={notify} /> : null}
        {tab === "miftah" ? <MiftahPanel notify={notify} /> : null}
        {tab === "voix" ? <VoixPanel notify={notify} /> : null}
        {tab === "avatar" ? <AvatarPanel notify={notify} /> : null}
        {tab === "equipe" ? <EquipePanel notify={notify} /> : null}
        {tab === "facebook" ? <FacebookPanel notify={notify} /> : null}
        {tab === "imports" ? <ImportsPanel notify={notify} onChanged={loadStats} onOpenVideo={(id) => api.video(id).then((v) => setDetail(v)).catch((e: Error) => notify(e.message))} /> : null}
        {tab === "home" ? (
          <HomePanel
            channel={channelName}
            counts={{ viral: stats?.viralAll, total: stats?.total, followed: stats?.followed, alerts: stats?.unseenAlerts, jobs: jobs.length }}
            go={(t) => {
              if (t === "import") return openImport();
              setTab(t);
              window.scrollTo(0, 0);
              if (t === "alerts") api.alertsSeen().then(loadStats).catch(() => {});
            }}
          />
        ) : null}
        {tab === "montage" ? <MontagePanel notify={notify} /> : null}
        {tab === "planning" ? <PlanningPanel notify={notify} /> : null}
        {tab === "alerts" ? (
          <AlertsPanel
            alerts={alerts}
            reload={() => {
              loadAlerts();
              loadStats();
            }}
            onOpenVideo={(id) => api.video(id).then((v) => setDetail(v)).catch((e: Error) => notify(e.message))}
            notifPermission={notifPermission}
            askNotif={askNotif}
          />
        ) : null}
      </main>

      {/* Téléphone : barre de navigation en bas, comme une appli. */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-zinc-800 bg-zinc-950/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:hidden">
        {(
          [
            ["home", "🏠", "Accueil"],
            ["feed", "📺", "Fil"],
            ["viral", "🔥", "Viral"],
            IS_STATIC ? ["saved", "💾", "Gardées"] : ["montage", "✂️", "Montage"],
          ] as [Tab, string, string][]
        ).map(([k, icon, label]) => (
          <button key={k} onClick={() => { setTab(k); setShowMore(false); }} className={`flex flex-col items-center gap-0.5 py-2 text-[11px] ${tab === k && !showMore ? "text-green-400" : "text-zinc-400"}`}>
            <span className="text-xl leading-none">{icon}</span>
            {label}
          </button>
        ))}
        <button onClick={() => setShowMore(!showMore)} className={`relative flex flex-col items-center gap-0.5 py-2 text-[11px] ${showMore || !["home", "feed", "viral", IS_STATIC ? "saved" : "montage"].includes(tab) ? "text-green-400" : "text-zinc-400"}`}>
          <span className="text-xl leading-none">☰</span>
          Plus
          {stats?.unseenAlerts ? <span className="absolute right-4 top-1 h-2.5 w-2.5 rounded-full bg-red-500" /> : null}
        </button>
      </nav>
      {showMore ? (
        <div className="fixed inset-0 z-20 bg-black/70 sm:hidden" onClick={() => setShowMore(false)}>
          <div className="absolute inset-x-0 bottom-0 rounded-t-2xl border-t border-zinc-700 bg-zinc-900 p-4 pb-24" onClick={(e) => e.stopPropagation()}>
            <div className="grid grid-cols-3 gap-2 text-sm">
              {(
                [
                  ["followed", "👥", "Suivis"],
                  ["all", "🎞️", "Toutes les vidéos"],
                  ["saved", "💾", "Enregistrées"],
                  ["accounts", "📇", "Comptes"],
                  ["alerts", "🚨", "Alertes"],
                  ["miftah", "🌙", "Studio Miftâh"],
                  ["equipe", "🤝", "Équipe Miftâh"],
                  ["facebook", "📘", "Facebook"],
                  ["studio", "🎙️", "Studio son et écran"],
                  ["recorder", "🎥", "Enregistreur"],
                  ["planning", "📅", "Planning"],
                  ["jobs", "🎬", "Recréations"],
                ] as [Tab, string, string][]
              ).filter(([k]) => !IS_STATIC || !["recorder", "planning", "jobs", "saved", "facebook"].includes(k)).map(([k, icon, label]) => (
                <button key={k} onClick={() => { setTab(k); setShowMore(false); if (k === "alerts") api.alertsSeen().then(loadStats).catch(() => {}); }} className={`flex flex-col items-center gap-1 rounded-xl border p-3 ${tab === k ? "border-green-500 text-green-300" : "border-zinc-700"}`}>
                  <span className="text-2xl leading-none">{icon}</span>
                  <span className="text-center text-xs">{label}</span>
                </button>
              ))}
              <button onClick={() => { openImport(); setShowMore(false); }} className="flex flex-col items-center gap-1 rounded-xl border border-zinc-700 p-3">
                <span className="text-2xl leading-none">🔗</span>
                <span className="text-center text-xs">Importer une URL</span>
              </button>
              <button hidden={IS_STATIC} onClick={() => { setShowSettings(true); setShowMore(false); }} className="flex flex-col items-center gap-1 rounded-xl border border-zinc-700 p-3">
                <span className="text-2xl leading-none">⚙️</span>
                <span className="text-center text-xs">Réglages</span>
              </button>
              {stats?.providers.updatable ? (
                <button onClick={() => { setShowMore(false); if (stats.update.available) startUpdate(); else checkUpdateNow(); }} disabled={checkingUpdate} className={`flex flex-col items-center gap-1 rounded-xl border p-3 ${stats.update.available ? "border-green-500 text-green-300" : "border-zinc-700"}`}>
                  <span className="text-2xl leading-none">⬆️</span>
                  <span className="text-center text-xs">{stats.update.available ? "Installer la mise à jour" : checkingUpdate ? "Vérification…" : "Chercher une mise à jour"}</span>
                </button>
              ) : null}
            </div>
            {IS_STATIC ? <p className="mt-3 rounded bg-zinc-800 p-2 text-xs text-zinc-300">Version en ligne : veille, favoris, import d'une vidéo par son lien, chaînes. Montage, recréation et publication se font dans Rehook sur l'ordinateur.</p> : stats && !stats.providers.anthropic ? <p className="mt-3 rounded bg-amber-500/15 p-2 text-xs text-amber-300">Clé Anthropic absente : la recréation et les idées ne marcheront pas.</p> : null}
          </div>
        </div>
      ) : null}

      {detail ? (
        <VideoModal
          card={detail}
          onClose={() => setDetail(null)}
          onRecreate={() => {
            setRecreate(detail);
            setDetail(null);
          }}
          onFavorite={() => toggleFav(detail)}
          onFollowed={() => {
            notify(`@${detail.account.handle} est maintenant suivi.`);
            loadVideos();
            loadStats();
          }}
          onDeleted={() => {
            setDetail(null);
            loadVideos();
            loadStats();
          }}
        />
      ) : null}
      {zoomCard ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4" onClick={() => setZoomCard(null)}>
          <div className="flex max-h-full flex-col items-center gap-3" onClick={(e) => e.stopPropagation()}>
            <img src={zoomCard.cover ?? ""} alt="" className="max-h-[80vh] rounded-xl object-contain" />
            <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
              <span className="text-zinc-400">@{zoomCard.account.handle} · {fmtNum(zoomCard.metrics.views)} vues</span>
              <button
                onClick={() => {
                  setDetail(zoomCard);
                  setZoomCard(null);
                }}
                className="rounded-lg bg-zinc-100 px-3 py-1.5 font-semibold text-black hover:bg-white"
              >
                ▶ Lire la vidéo
              </button>
              <button
                onClick={() => {
                  setRecreate(zoomCard);
                  setZoomCard(null);
                }}
                className="rounded-lg bg-green-500 px-3 py-1.5 font-semibold text-black hover:bg-green-400"
              >
                ↻ Recréer
              </button>
              <button onClick={() => setZoomCard(null)} className="rounded-lg border border-zinc-600 px-3 py-1.5 hover:bg-zinc-800">
                Fermer
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {recreate ? (
        <RecreateModal
          card={recreate}
          initialTwist={recreateTwist}
          onClose={() => {
            setRecreate(null);
            setRecreateTwist("");
          }}
          onQueued={() => {
            setRecreate(null);
            setRecreateTwist("");
            setTab("jobs");
            loadJobs();
            notify("Recréation lancée");
          }}
        />
      ) : null}
      {showSettings ? (
        <SettingsModal
          stats={stats}
          onClose={() => {
            setShowSettings(false);
            loadStats();
            loadVideos();
          }}
          notify={notify}
        />
      ) : null}
      {showImport ? (
        <ImportModal
          onClose={() => setShowImport(false)}
          onImported={(n) => {
            setShowImport(false);
            notify(`${n} vidéo(s) importée(s)`);
            loadVideos();
            loadStats();
          }}
        />
      ) : null}
      {updating ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/80 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-zinc-700 bg-zinc-950 p-5">
            <div className="mb-2 flex items-center gap-2 text-lg font-semibold">
              {updating.phase === "error" ? "❌ Mise à jour échouée" : "⬆️ Mise à jour en cours"}
              {updating.phase !== "error" ? <span className="h-3 w-3 animate-pulse rounded-full bg-green-500" /> : null}
            </div>
            <p className="text-sm text-zinc-400">{updating.phase === "error" ? updating.error : "Téléchargement et construction de l'interface. Rien à fermer : la page se recharge toute seule (une à trois minutes)."}</p>
            <pre className="mt-3 max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-zinc-900 p-2 text-xs text-zinc-300">{updating.log.join("\n") || "…"}</pre>
            {updating.phase === "error" ? <button onClick={() => setUpdating(null)} className="mt-3 rounded-lg border border-zinc-700 px-3 py-1.5 text-sm hover:bg-zinc-800">Fermer</button> : null}
          </div>
        </div>
      ) : null}
      {toast ? <div className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-zinc-100 px-4 py-2 text-sm font-medium text-black shadow-xl">{toast}</div> : null}
    </div>
  );
};

function beep() {
  try {
    const ctx = new AudioContext();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = 880;
    g.gain.value = 0.08;
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.18);
  } catch {
    // pas de son disponible
  }
}

const Stat: React.FC<{ value: number | undefined; label: string; accent?: boolean }> = ({ value, label, accent }) => (
  <div className="rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-1.5">
    <div className={`stat-num text-2xl leading-tight ${accent ? "text-green-400" : ""}`}>{value === undefined ? "…" : fmtNum(value)}</div>
    <div className="text-[11px] text-zinc-400">{label}</div>
  </div>
);

const TabBtn: React.FC<{ active: boolean; onClick: () => void; children: React.ReactNode; hidden?: boolean }> = ({ active, onClick, children, hidden }) => (
  <button hidden={hidden}
    onClick={onClick}
    className={`-mb-px flex items-center gap-1 border-b-2 px-3 py-2 ${active ? "border-green-500 text-white" : "border-transparent text-zinc-400 hover:text-zinc-200"}`}
  >
    {children}
  </button>
);

const Count: React.FC<{ n: number | undefined }> = ({ n }) => (n === undefined ? null : <span className="ml-1 text-xs text-zinc-500">{n}</span>);
