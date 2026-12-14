import React, { useEffect, useMemo, useRef, useState } from "react";
import { inputCls } from "./Modal";

// Studio Miftâh : un épisode complet aux règles de la chaîne (voix du grand-père, aucune musique,
// images NASA sans être vivant, verset récité d'un seul tenant, question, hadith, épisode suivant).

type Clip = { url: string; kind: "video" | "image"; title?: string; thumb?: string | null };
type Beat = { word: string; clip: Clip | null };
type Scene = { text: string; onScreen: string; query: string; clip: Clip | null; beats?: Beat[] };
type Form = {
  series: string;
  episode: number;
  title: string;
  subtitle: string;
  voice: string;
  sourate: number;
  from: number;
  to: number;
  reciter: string;
  verseIntro: string;
  verseQuery: string;
  scenes: Scene[];
  question: string;
  next: string;
  subject: string;
  /** Voix importées : passage (scene-1…, verset, question, hadith, suite, site) vers fichier. */
  imports: Record<string, string>;
  /** Fond sonore sans musique : auto, un fichier, sourate:<récitateur>:<n°> ou aucun. */
  fond: string;
};
type VoixFile = { name: string; url: string; size: number };
type ClipFile = { name: string; url: string; title?: string; source?: string };
type Hit = { id: string; title: string; kind: "video" | "image"; thumb: string | null; url: string; living: boolean };
type Job = {
  id: number;
  createdAt: number;
  status: string;
  step: string;
  progress: number;
  log: string[];
  request: Form;
  video?: string;
  cover?: string;
  description?: string;
  exportedTo?: string;
  error?: string;
  credits?: string[];
};
type Presets = { voices: Record<string, string>; reciters: Record<string, string>; hadith: { text: string; ref: string }; rubberband: boolean; piper: boolean; miftahDir: string | null; claude: boolean };

const KEY = "rehook-miftah-form";
const empty = (): Scene => ({ text: "", onScreen: "", query: "", clip: null });
const START: Form = {
  series: "Science et Coran",
  episode: 3,
  title: "Les montagnes",
  subtitle: "",
  voice: "naturelle",
  sourate: 78,
  from: 6,
  to: 7,
  reciter: "Hani_Rifai_192kbps",
  verseIntro: "Écoute ce que dit le Coran.",
  verseQuery: "",
  scenes: [empty(), empty(), empty(), empty()],
  question: "",
  next: "",
  subject: "",
  imports: {},
  fond: "auto",
};

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { headers: { "Content-Type": "application/json" }, ...init });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((b as { error?: string }).error ?? `Erreur ${r.status}`);
  return b as T;
}

const Btn: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: "go" | "stop" | "plain" }> = ({ tone = "plain", className = "", ...p }) => (
  <button
    {...p}
    className={`rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-40 ${tone === "go" ? "bg-green-500 text-black hover:bg-green-400" : tone === "stop" ? "bg-red-600 text-white hover:bg-red-500" : "border border-zinc-700 bg-zinc-900 hover:border-zinc-500"} ${className}`}
  />
);

const Field: React.FC<{ label: string; children: React.ReactNode; hint?: string }> = ({ label, children, hint }) => (
  <label className="flex flex-col gap-1 text-sm">
    <span className="font-semibold text-zinc-300">{label}</span>
    {children}
    {hint ? <span className="text-xs text-zinc-500">{hint}</span> : null}
  </label>
);

export const MiftahPanel: React.FC<{ notify: (m: string) => void }> = ({ notify }) => {
  const [f, setF] = useState<Form>(() => {
    try {
      const saved = { ...START, ...(JSON.parse(localStorage.getItem(KEY) || "null") ?? {}) } as Form;
      // L'ancienne voix Yves était trop robotique : on passe à la voix naturelle.
      if (saved.voice === "grand-pere" || saved.voice === "grand-pere-doux") saved.voice = "naturelle";
      return { ...saved, imports: saved.imports ?? {}, fond: saved.fond ?? "auto" };
    } catch {
      return START;
    }
  });
  const [hist, setHist] = useState<Form[]>([]);
  const [redo, setRedo] = useState<Form[]>([]);
  const [presets, setPresets] = useState<Presets | null>(null);
  const [sura, setSura] = useState<{ name: string; verses: number } | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [hits, setHits] = useState<Record<number, Hit[]>>({});
  const [showLiving, setShowLiving] = useState(false);
  const [busy, setBusy] = useState("");
  const [voiceUrl, setVoiceUrl] = useState("");
  const [draftInfo, setDraftInfo] = useState<{ sources: string[]; warnings: string } | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [voix, setVoix] = useState<VoixFile[]>([]);
  const [clips, setClips] = useState<ClipFile[]>([]);
  const [clipsFor, setClipsFor] = useState<number | null>(null);
  const [beatFor, setBeatFor] = useState<string | null>(null);
  const [fonds, setFonds] = useState<{ name: string; url: string | null }[]>([]);
  const [fondSura, setFondSura] = useState(1);
  const loadFonds = () => call<{ files: { name: string; url: string | null }[] }>("/api/miftah/fonds").then((r) => setFonds(r.files)).catch(() => {});
  useEffect(() => { loadFonds(); }, []);
  const uploadFond = async (file: File) => {
    setBusy("fond");
    try {
      const r = await fetch(`/api/miftah/fonds?name=${encodeURIComponent(file.name)}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file });
      const j = (await r.json()) as { name?: string; error?: string };
      if (!r.ok || !j.name) throw new Error(j.error || `Erreur ${r.status}`);
      await loadFonds();
      set({ fond: j.name });
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const clipOf = (c: ClipFile): Clip => ({ url: location.origin + c.url, kind: "video", title: c.source ? `${c.title ?? c.name} : ${c.source}` : c.title ?? c.name, thumb: null });
  const setBeat = (i: number, k: number, patch: Partial<Beat>) => setScene(i, { beats: (f.scenes[i].beats ?? []).map((b, j) => (j === k ? { ...b, ...patch } : b)) });
  const loadClips = () => call<{ files: ClipFile[] }>("/api/miftah/clips").then((r) => setClips(r.files)).catch(() => {});
  useEffect(() => { loadClips(); }, []);
  const pickClip = (i: number, c: ClipFile) => setScene(i, { clip: { url: location.origin + c.url, kind: "video", title: c.source ? `${c.title ?? c.name} : ${c.source}` : c.title ?? c.name, thumb: null } });
  const uploadClip = async (i: number, file: File) => {
    const source = prompt("D'où vient cette vidéo ? (ex. tournée par moi, NASA domaine public + adresse)", "Tournée par moi") ?? "";
    setBusy("clip" + i);
    try {
      const r = await fetch(`/api/miftah/clips?name=${encodeURIComponent(file.name)}&source=${encodeURIComponent(source)}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file });
      const j = (await r.json()) as { name?: string; url?: string; error?: string };
      if (!r.ok || !j.name || !j.url) throw new Error(j.error || `Erreur ${r.status}`);
      await loadClips();
      pickClip(i, { name: j.name, url: j.url, title: j.name, source });
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const loadVoix = () => call<{ files: VoixFile[] }>("/api/miftah/voix").then((r) => setVoix(r.files)).catch(() => {});
  useEffect(() => { loadVoix(); }, []);
  const setImport = (k: string, name: string) => {
    const imports = { ...(f.imports ?? {}) };
    if (name) imports[k] = name;
    else delete imports[k];
    set({ imports });
  };
  const uploadVoix = async (k: string, file: File) => {
    setBusy("voix-" + k);
    try {
      const r = await fetch(`/api/miftah/voix?name=${encodeURIComponent(file.name)}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file });
      const j = (await r.json()) as { name?: string; error?: string };
      if (!r.ok || !j.name) throw new Error(j.error || `Erreur ${r.status}`);
      await loadVoix();
      setImport(k, j.name);
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const voixRow = (k: string, label: string) => {
    const cur = f.imports?.[k] ?? "";
    const url = voix.find((v) => v.name === cur)?.url;
    return (
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-zinc-400">{label} :</span>
        <select className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1" value={cur} onChange={(e) => setImport(k, e.target.value)}>
          <option value="">Voix choisie plus haut</option>
          {voix.map((v) => (
            <option key={v.name} value={v.name}>
              {v.name}
            </option>
          ))}
        </select>
        <label className="cursor-pointer rounded-lg border border-zinc-700 px-2 py-1 hover:border-zinc-500">
          {busy === "voix-" + k ? "Envoi…" : "Importer un son"}
          <input type="file" accept="audio/*,.mp3,.wav,.m4a,.ogg,.webm" className="hidden" onChange={(e) => { const fl = e.target.files?.[0]; e.target.value = ""; if (fl) uploadVoix(k, fl); }} />
        </label>
        {url ? <audio src={url} controls className="h-8" /> : null}
        {cur ? <Btn onClick={() => setImport(k, "")}>Retirer</Btn> : null}
      </div>
    );
  };

  const set = (patch: Partial<Form>) => {
    setHist((h) => [...h.slice(-49), f]);
    setRedo([]);
    setF((x) => ({ ...x, ...patch }));
  };
  const setScene = (i: number, patch: Partial<Scene>) => set({ scenes: f.scenes.map((s, k) => (k === i ? { ...s, ...patch } : s)) });
  const undo = () => {
    const last = hist[hist.length - 1];
    if (!last) return;
    setRedo((r) => [...r, f]);
    setHist((h) => h.slice(0, -1));
    setF(last);
  };
  const doRedo = () => {
    const n = redo[redo.length - 1];
    if (!n) return;
    setHist((h) => [...h, f]);
    setRedo((r) => r.slice(0, -1));
    setF(n);
  };

  useEffect(() => localStorage.setItem(KEY, JSON.stringify(f)), [f]);
  useEffect(() => {
    call<Presets>("/api/miftah/presets").then(setPresets).catch((e) => notify(e.message));
  }, [notify]);
  useEffect(() => {
    call<{ name: string; verses: number }>(`/api/miftah/sourate/${f.sourate}`).then(setSura).catch(() => setSura(null));
  }, [f.sourate]);
  useEffect(() => {
    const load = () => call<Job[]>("/api/miftah/jobs").then(setJobs).catch(() => {});
    load();
    const t = setInterval(load, 2500);
    return () => clearInterval(t);
  }, []);
  // Raccourcis : Ctrl+Z, Ctrl+Y, Suppr sur la scène sélectionnée (hors champ de saisie)
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const inField = /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !inField) {
        e.preventDefault();
        undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y" && !inField) {
        e.preventDefault();
        doRedo();
      } else if (e.key === "Delete" && !inField && sel !== null && f.scenes.length > 1) {
        set({ scenes: f.scenes.filter((_, k) => k !== sel) });
        setSel(null);
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  const [beatQ, setBeatQ] = useState("");
  const [beatHits, setBeatHits] = useState<Hit[]>([]);
  const searchFree = async (q: string): Promise<Hit[]> => {
    const [a, b] = await Promise.all([
      call<Hit[]>(`/api/miftah/nasa?kind=video&q=${encodeURIComponent(q)}`).catch(() => [] as Hit[]),
      call<{ hits: (Hit & { license: string; source: string })[] }>(`/api/miftah/commons?q=${encodeURIComponent(q)}`).then((r) => r.hits.map((h) => ({ ...h, title: `${h.title}, ${h.license} : ${h.source}` }))).catch(() => [] as Hit[]),
    ]);
    return [...b, ...a];
  };
  const search = async (i: number, kind: "video" | "image" | "libre" = "video") => {
    const q = f.scenes[i].query || f.title;
    if (!q) return notify("Écris d'abord une recherche (en anglais, ex : mountains from space)");
    setBusy("nasa" + i);
    try {
      setHits((h) => ({ ...h, [i]: [] }));
      const r = kind === "libre" ? await searchFree(q) : await call<Hit[]>(`/api/miftah/nasa?kind=${kind}&q=${encodeURIComponent(q)}`);
      setHits((h) => ({ ...h, [i]: r }));
      if (!r.length) notify("Aucun résultat NASA pour cette recherche");
    } catch (e) {
      notify((e as Error).message);
    }
    setBusy("");
  };

  const testVoice = async () => {
    setBusy("voix");
    try {
      const text = f.scenes.find((s) => s.text.trim())?.text || undefined;
      const r = await call<{ url: string }>("/api/miftah/voice-test", { method: "POST", body: JSON.stringify({ voice: f.voice, text }) });
      setVoiceUrl(r.url + "?t=" + Date.now());
      setTimeout(() => audioRef.current?.play().catch(() => {}), 100);
    } catch (e) {
      notify((e as Error).message);
    }
    setBusy("");
  };

  const draft = async () => {
    if (!f.subject.trim()) return notify("Écris le sujet de l'épisode (ex : les montagnes comme des piquets)");
    setBusy("brouillon");
    try {
      const d = await call<{ title: string; subtitle: string; scenes: { text: string; onScreen: string; query: string }[]; verseIntro: string; verseQuery: string; question: string; next: string; sources: string[]; warnings: string }>(
        "/api/miftah/draft",
        { method: "POST", body: JSON.stringify({ subject: f.subject, series: f.series, episode: f.episode, sourate: f.sourate, from: f.from, to: f.to, next: f.next }) },
      );
      set({ title: d.title, subtitle: d.subtitle, verseIntro: d.verseIntro, verseQuery: d.verseQuery, question: d.question, next: f.next || d.next, scenes: d.scenes.map((s) => ({ ...s, clip: null })) });
      setDraftInfo({ sources: d.sources, warnings: d.warnings });
      notify("Brouillon prêt : relis et vérifie chaque fait avant de créer la vidéo");
    } catch (e) {
      notify((e as Error).message);
    }
    setBusy("");
  };

  const render = async () => {
    const scenes = f.scenes.filter((s) => s.text.trim());
    if (!f.title.trim() || !scenes.length || !f.question.trim()) return notify("Il faut au moins un titre, une scène avec du texte et la question de fin");
    setBusy("rendu");
    try {
      await call<Job>("/api/miftah/render", {
        method: "POST",
        body: JSON.stringify({ ...f, scenes: scenes.map((s) => ({ text: s.text, onScreen: s.onScreen, query: s.query, clip: s.clip ? { url: s.clip.url, kind: s.clip.kind, title: s.clip.title } : null, beats: (s.beats ?? []).filter((b) => b.word.trim() && b.clip).map((b) => ({ word: b.word.trim(), clip: { url: b.clip!.url, kind: b.clip!.kind, title: b.clip!.title } })) })) }),
      });
      notify("Création lancée : suis l'avancement en bas de la page");
      setJobs(await call<Job[]>("/api/miftah/jobs"));
    } catch (e) {
      notify((e as Error).message);
    }
    setBusy("");
  };

  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= f.scenes.length) return;
    const s = [...f.scenes];
    [s[i], s[j]] = [s[j], s[i]];
    set({ scenes: s });
    setSel(j);
  };

  const verses = sura?.verses ?? 286;
  const words = useMemo(() => f.scenes.reduce((a, s) => a + s.text.split(/\s+/).filter(Boolean).length, 0) + f.question.split(/\s+/).length, [f]);

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5 pb-24">
      <div className="rounded-2xl border border-amber-500/30 bg-gradient-to-br from-indigo-950 to-zinc-950 p-4">
        <h2 className="text-xl font-bold text-amber-300">🌙 Studio Miftâh</h2>
        <p className="mt-1 text-sm text-zinc-300">
          Un épisode complet aux règles de la chaîne : la couverture en première image, la voix du grand-père du début à la fin, aucune musique (grondements graves et nappe grave sans paroles), des images NASA sans être vivant, le verset récité sans coupure avec le mot à mot, puis la question, le hadith, l'épisode suivant et miftahcoran.fr.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Btn onClick={undo} disabled={!hist.length} title="Ctrl+Z">↶ Annuler</Btn>
          <Btn onClick={doRedo} disabled={!redo.length} title="Ctrl+Y">↷ Rétablir</Btn>
          <Btn
            tone="stop"
            onClick={() => {
              if (confirm("Vider le formulaire pour un nouvel épisode ?")) set({ ...START, series: f.series, episode: f.episode + 1, voice: f.voice, reciter: f.reciter, title: "", scenes: [empty(), empty(), empty(), empty()], question: "", next: "", subject: "", verseIntro: START.verseIntro });
            }}
          >
            Nouvel épisode
          </Btn>
        </div>
        {presets && !presets.miftahDir ? <p className="mt-2 text-xs text-amber-200/80">Dossier Miftâh du PC introuvable : la vidéo reste dans E:\REHOOK\data\renders. Pour le rangement automatique, mettre MIFTAH_DIR=E:\pro\10_Miftah dans E:\REHOOK\.env.</p> : null}
        {presets && !presets.claude ? <p className="mt-1 text-xs text-zinc-400">Sans clé Anthropic : pas de brouillon automatique, et le contrôle « aucun être vivant » se fait seulement par les mots-clés. Regarde toujours les vignettes.</p> : null}
      </div>

      <section className="grid gap-3 rounded-2xl border border-zinc-800 p-4 sm:grid-cols-4">
        <Field label="Série">
          <input className={inputCls} value={f.series} onChange={(e) => set({ series: e.target.value })} />
        </Field>
        <Field label="Épisode n°">
          <input className={inputCls} type="number" min={1} value={f.episode} onChange={(e) => set({ episode: Number(e.target.value) || 1 })} />
        </Field>
        <Field label="Titre (couverture)">
          <input className={inputCls} value={f.title} onChange={(e) => set({ title: e.target.value })} />
        </Field>
        <Field label="Sous-titre (couverture)">
          <input className={inputCls} value={f.subtitle} onChange={(e) => set({ subtitle: e.target.value })} />
        </Field>
      </section>

      <section className="grid gap-3 rounded-2xl border border-zinc-800 p-4 sm:grid-cols-[1fr_auto]">
        <Field label="Voix (la même du début à la fin)" hint={presets && !presets.rubberband ? "Grave obtenu sans le module rubberband : son un peu moins naturel." : undefined}>
          <select className={inputCls} value={f.voice} onChange={(e) => set({ voice: e.target.value })}>
            {Object.entries(presets?.voices ?? { "grand-pere": "Grand-père" }).map(([k, v]) => (
              <option key={k} value={k} disabled={k === "tom" && !presets?.piper}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <div className="flex items-end gap-2">
          <Btn tone="go" onClick={testVoice} disabled={busy === "voix"}>
            {busy === "voix" ? "Voix en cours…" : "▶ Écouter la voix"}
          </Btn>
          {voiceUrl ? <audio ref={audioRef} src={voiceUrl} controls className="h-10" /> : null}
        </div>
      </section>

      <section className="grid gap-3 rounded-2xl border border-zinc-800 p-4 sm:grid-cols-5">
        <Field label="Sourate" hint={sura ? `${sura.name}, ${sura.verses} versets` : ""}>
          <select className={inputCls} value={f.sourate} onChange={(e) => set({ sourate: Number(e.target.value), from: 1, to: 1 })}>
            {Array.from({ length: 114 }, (_, i) => (
              <option key={i + 1} value={i + 1}>
                {i + 1}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Du verset">
          <input className={inputCls} type="number" min={1} max={verses} value={f.from} onChange={(e) => { const v = Math.min(verses, Math.max(1, Number(e.target.value) || 1)); set({ from: v, to: Math.max(v, f.to) }); }} />
        </Field>
        <Field label="Au verset">
          <input className={inputCls} type="number" min={f.from} max={verses} value={f.to} onChange={(e) => set({ to: Math.min(verses, Math.max(f.from, Number(e.target.value) || f.from)) })} />
        </Field>
        <Field label="Récitateur">
          <select className={inputCls} value={f.reciter} onChange={(e) => set({ reciter: e.target.value })}>
            {Object.entries(presets?.reciters ?? { Hani_Rifai_192kbps: "Hani Ar-Rifai" }).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Image du verset (NASA, en anglais)">
          <input className={inputCls} value={f.verseQuery} placeholder="vide = dernière image" onChange={(e) => set({ verseQuery: e.target.value })} />
        </Field>
        <div className="sm:col-span-5">
          <Field label="Phrase qui annonce le verset (voix du grand-père)">
            <input className={inputCls} value={f.verseIntro} onChange={(e) => set({ verseIntro: e.target.value })} />
          </Field>
        </div>
        <p className="text-xs text-zinc-500 sm:col-span-5">Texte arabe, mot à mot et traduction de Rachid Maach tirés de miftahcoran.fr, sans modification. Aucun son derrière la récitation.</p>
      </section>

      <section className="rounded-2xl border border-zinc-800 p-4">
        <div className="mb-2 flex flex-wrap items-end gap-2">
          <div className="min-w-[240px] flex-1">
            <Field label="Brouillon automatique : le sujet de l'épisode" hint="Le texte proposé est à relire : chaque fait doit être vérifié avec ses sources avant de créer la vidéo.">
              <input className={inputCls} value={f.subject} placeholder="ex : les montagnes, enracinées comme des piquets" onChange={(e) => set({ subject: e.target.value })} />
            </Field>
          </div>
          <Btn onClick={draft} disabled={busy === "brouillon" || !presets?.claude}>{busy === "brouillon" ? "Écriture…" : "✎ Écrire un brouillon"}</Btn>
        </div>
        {draftInfo ? (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-100">
            <b>À vérifier :</b> {draftInfo.warnings || "rien de signalé"}
            <br />
            <b>Sources proposées :</b>
            <ul className="ml-4 list-disc">{draftInfo.sources.map((s, i) => <li key={i}>{s}</li>)}</ul>
          </div>
        ) : null}
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold">Scènes ({f.scenes.length}) · environ {Math.round(words / 2.1)} s de voix</h3>
          <label className="flex items-center gap-2 text-xs text-zinc-400">
            <input type="checkbox" checked={showLiving} onChange={(e) => setShowLiving(e.target.checked)} /> Montrer aussi les clips signalés « être vivant possible »
          </label>
        </div>
        {f.scenes.map((s, i) => (
          <div key={i} onClick={() => setSel(i)} className={`rounded-2xl border p-3 ${sel === i ? "border-green-500 bg-green-500/5" : "border-zinc-800"}`}>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <b className="text-amber-300">Scène {i + 1}</b>
              <span className="flex-1" />
              <Btn onClick={() => move(i, -1)} disabled={i === 0}>↑ Monter</Btn>
              <Btn onClick={() => move(i, 1)} disabled={i === f.scenes.length - 1}>↓ Descendre</Btn>
              <Btn onClick={() => set({ scenes: [...f.scenes.slice(0, i + 1), { ...s, clip: s.clip }, ...f.scenes.slice(i + 1)] })}>Dupliquer</Btn>
              <Btn tone="stop" disabled={f.scenes.length < 2} onClick={() => { set({ scenes: f.scenes.filter((_, k) => k !== i) }); setSel(null); }}>Supprimer</Btn>
            </div>
            <div className="grid gap-2 sm:grid-cols-[2fr_1fr]">
              <Field label="Texte lu par la voix off">
                <textarea className={inputCls} rows={3} value={s.text} onChange={(e) => setScene(i, { text: e.target.value })} />
              </Field>
              <div className="flex flex-col gap-2">
                <Field label="Titre à l'écran (court)">
                  <input className={inputCls} value={s.onScreen} onChange={(e) => setScene(i, { onScreen: e.target.value })} />
                </Field>
                <Field label="Image NASA (recherche en anglais)">
                  <div className="flex gap-1">
                    <input className={inputCls} value={s.query} placeholder="mountains from space" onChange={(e) => setScene(i, { query: e.target.value })} onKeyDown={(e) => e.key === "Enter" && search(i)} />
                    <Btn onClick={() => search(i)} disabled={busy === "nasa" + i}>Vidéos NASA</Btn>
                    <Btn onClick={() => search(i, "libre")} disabled={busy === "nasa" + i}>Vidéos libres</Btn>
                    <Btn onClick={() => setClipsFor(clipsFor === i ? null : i)}>Mes vidéos</Btn>
                  </div>
                </Field>
              </div>
            </div>
            <div className="mt-2">
              {voixRow(`scene-${i + 1}`, "Voix de cette scène")}
            </div>
            <div className="mt-2 flex flex-col gap-1 rounded-lg border border-zinc-800 p-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <b className="text-zinc-300">Plans sur les mots</b>
                <span className="flex-1 text-zinc-500">Quand la voix dit ce mot (fleurs, rivière, pluie…), la vidéo passe à celle choisie.</span>
                <Btn onClick={() => setScene(i, { beats: [...(s.beats ?? []), { word: "", clip: null }] })}>+ Plan sur un mot</Btn>
              </div>
              {(s.beats ?? []).map((b, k) => (
                <div key={k} className="flex flex-col gap-1 rounded bg-zinc-900 p-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <input className="rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1" placeholder="mot dit (ex. rivière)" value={b.word} onChange={(e) => setBeat(i, k, { word: e.target.value })} />
                    <span className="text-zinc-400">{b.clip ? `Vidéo : ${(b.clip.title ?? "").split(" : ")[0]}` : "Aucune vidéo choisie"}</span>
                    {b.word.trim() && !s.text.toLowerCase().includes(b.word.trim().toLowerCase().split(/\s+/)[0]) ? <span className="text-red-400">Ce mot n'est pas dans le texte.</span> : null}
                    <span className="flex-1" />
                    <Btn onClick={() => setBeatFor(beatFor === `${i}-${k}` ? null : `${i}-${k}`)}>Choisir la vidéo</Btn>
                    <Btn tone="stop" onClick={() => setScene(i, { beats: (s.beats ?? []).filter((_, j) => j !== k) })}>Supprimer</Btn>
                  </div>
                  {beatFor === `${i}-${k}` ? (
                    <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap gap-1">
                      <input className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1" placeholder="recherche en anglais (river, flowers, rain…)" value={beatQ} onChange={(e) => setBeatQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && searchFree(beatQ).then(setBeatHits)} />
                      <Btn onClick={() => { setBusy("beat"); searchFree(beatQ || b.word).then((r) => { setBeatHits(r); if (!r.length) notify("Aucune vidéo libre trouvée"); }).finally(() => setBusy("")); }} disabled={busy === "beat"}>Chercher (NASA + Wikimedia, domaine public)</Btn>
                    </div>
                    {beatHits.length ? (
                      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                        {beatHits.filter((h) => showLiving || !h.living).map((h) => (
                          <button key={h.id} onClick={() => { setBeat(i, k, { clip: { url: h.url, kind: "video", title: h.title, thumb: h.thumb } }); setBeatFor(null); }} className={`overflow-hidden rounded-lg border text-left text-[11px] ${h.living ? "border-red-600" : "border-zinc-800 hover:border-zinc-500"}`} title={h.title}>
                            {h.thumb ? <img src={h.thumb} loading="lazy" className="aspect-video w-full object-cover" /> : <div className="aspect-video w-full bg-zinc-800" />}
                            <div className="line-clamp-2 p-1">{h.living ? "Être vivant possible · " : ""}{h.title}</div>
                          </button>
                        ))}
                      </div>
                    ) : null}
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                      {clips.map((c) => (
                        <button key={c.name} onClick={() => { setBeat(i, k, { clip: clipOf(c) }); setBeatFor(null); }} className={`overflow-hidden rounded-lg border text-left text-[11px] ${b.clip?.url.endsWith(c.url) ? "border-green-500" : "border-zinc-800 hover:border-zinc-500"}`} title={c.source ?? c.name}>
                          <video src={c.url + "#t=2"} muted preload="metadata" className="aspect-video w-full bg-zinc-900 object-cover" />
                          <div className="line-clamp-2 p-1">{c.name.replace(/\.[^.]+$/, "")}</div>
                        </button>
                      ))}
                    </div>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
            {s.clip ? (
              <div className="mt-2 flex items-center gap-3 rounded-lg bg-zinc-900 p-2 text-sm">
                {s.clip.thumb ? <img src={s.clip.thumb} className="h-14 w-24 rounded object-cover" /> : null}
                <span className="flex-1">
                  Choisi : {s.clip.title} ({s.clip.kind === "video" ? "vidéo" : "photo"})
                </span>
                <Btn tone="stop" onClick={() => setScene(i, { clip: null })}>Retirer</Btn>
              </div>
            ) : (
              <p className="mt-1 text-xs text-zinc-500">Uniquement des vidéos, jamais d'images fixes. Sans choix, Rehook prend la première vidéo NASA de la recherche qui passe le contrôle « aucun être vivant ».</p>
            )}
            {clipsFor === i ? (
              <div className="mt-2 rounded-lg border border-zinc-800 p-2">
                <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                  <span className="flex-1">Vidéos rangées dans E:\REHOOK\data\public\miftah-clips. Jamais d'image fixe, jamais d'être vivant.</span>
                  <label className="cursor-pointer rounded-lg border border-zinc-700 px-2 py-1 hover:border-zinc-500">
                    {busy === "clip" + i ? "Envoi…" : "Importer une vidéo"}
                    <input type="file" accept="video/*,.mp4,.mov,.webm" className="hidden" onChange={(e) => { const fl = e.target.files?.[0]; e.target.value = ""; if (fl) uploadClip(i, fl); }} />
                  </label>
                </div>
                {!clips.length ? <p className="text-xs text-zinc-500">Aucune vidéo pour l'instant.</p> : null}
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                  {clips.map((c) => (
                    <button key={c.name} onClick={() => { pickClip(i, c); setClipsFor(null); }} className={`overflow-hidden rounded-lg border text-left text-[11px] ${s.clip?.url.endsWith(c.url) ? "border-green-500" : "border-zinc-800 hover:border-zinc-500"}`} title={c.source ?? c.name}>
                      <video src={c.url + "#t=2"} muted preload="metadata" className="aspect-video w-full bg-zinc-900 object-cover" />
                      <div className="line-clamp-2 p-1">{c.name.replace(/\.[^.]+$/, "")}</div>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {hits[i]?.length ? (
              <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
                {hits[i]
                  .filter((h) => showLiving || !h.living)
                  .map((h) => (
                    <button
                      key={h.id}
                      onClick={() => setScene(i, { clip: { url: h.url, kind: h.kind, title: h.title, thumb: h.thumb } })}
                      className={`overflow-hidden rounded-lg border text-left text-[11px] ${s.clip?.url === h.url ? "border-green-500" : h.living ? "border-red-600" : "border-zinc-800 hover:border-zinc-500"}`}
                      title={h.title}
                    >
                      {h.thumb ? <img src={h.thumb} loading="lazy" className="aspect-video w-full object-cover" /> : <div className="aspect-video w-full bg-zinc-800" />}
                      <div className="line-clamp-2 p-1">{h.living ? "Être vivant possible · " : ""}{h.title}</div>
                    </button>
                  ))}
              </div>
            ) : null}
          </div>
        ))}
        <Btn onClick={() => set({ scenes: [...f.scenes, empty()] })}>+ Ajouter une scène</Btn>
      </section>

      <section className="grid gap-3 rounded-2xl border border-zinc-800 p-4 sm:grid-cols-2">
        <Field label="Question de fin (fait réfléchir, ni difficile ni bête)">
          <input className={inputCls} value={f.question} onChange={(e) => set({ question: e.target.value })} />
        </Field>
        <Field label="Épisode suivant (annoncé à la fin)">
          <input className={inputCls} value={f.next} onChange={(e) => set({ next: e.target.value })} />
        </Field>
        <p className="text-xs text-zinc-400 sm:col-span-2">
          Appel au partage, toujours le même : « {presets?.hadith.text ?? "Celui qui indique un bien a la même récompense que celui qui le fait."} » ({presets?.hadith.ref ?? "Muslim 1893"}), puis l'écran miftahcoran.fr. Pas de boutons à l'écran.
        </p>
      </section>

      <section className="flex flex-col gap-2 rounded-2xl border border-zinc-800 p-4">
        <b>Fond sonore sous la narration (jamais de musique)</b>
        <p className="text-xs text-zinc-400">« Automatique » prend un fond différent de l'épisode précédent. Rien ne joue sous le verset récité.</p>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <select className={inputCls} value={f.fond.startsWith("sourate:") ? "sourate" : f.fond} onChange={(e) => set({ fond: e.target.value === "sourate" ? `sourate:${f.reciter}:${fondSura}` : e.target.value })}>
            <option value="auto">Automatique (change à chaque épisode)</option>
            {fonds.map((x) => (
              <option key={x.name} value={x.name}>
                {x.name.replace(/\.[^.]+$/, "")}
              </option>
            ))}
            <option value="sourate">Une sourate récitée, très bas</option>
            <option value="aucun">Aucun fond</option>
          </select>
          {f.fond.startsWith("sourate:") ? (
            <label className="flex items-center gap-1">
              Sourate n°
              <input type="number" min={1} max={114} className={inputCls + " w-20"} value={fondSura} onChange={(e) => { const n = Math.max(1, Math.min(114, Number(e.target.value) || 1)); setFondSura(n); set({ fond: `sourate:${f.reciter}:${n}` }); }} />
              (récitateur choisi plus haut)
            </label>
          ) : null}
          {fonds.find((x) => x.name === f.fond)?.url ? <audio src={fonds.find((x) => x.name === f.fond)!.url!} controls className="h-8" /> : null}
          <label className="cursor-pointer rounded-lg border border-zinc-700 px-2 py-1 text-xs hover:border-zinc-500">
            {busy === "fond" ? "Envoi…" : "Importer un fond"}
            <input type="file" accept="audio/*,.mp3,.wav,.m4a,.ogg" className="hidden" onChange={(e) => { const fl = e.target.files?.[0]; e.target.value = ""; if (fl) uploadFond(fl); }} />
          </label>
        </div>
      </section>

      <section className="flex flex-col gap-2 rounded-2xl border border-zinc-800 p-4">
        <b>Voix importées (facultatif)</b>
        <p className="text-xs text-zinc-400">
          Tu peux remplacer la voix de synthèse par ton propre enregistrement ou par une voix faite ailleurs (ElevenLabs, téléphone…), passage par passage. Les silences du début et de la fin sont coupés et le volume est égalisé. Les fichiers sont rangés dans E:\REHOOK\data\public\miftah-voix.
        </p>
        {voixRow("verset", "Phrase avant le verset")}
        {voixRow("question", "Question de fin")}
        {voixRow("hadith", "Hadith")}
        {voixRow("suite", "Épisode suivant")}
        {voixRow("site", "Écran miftahcoran.fr")}
      </section>

      <Btn tone="go" className="py-3 text-base" onClick={render} disabled={busy === "rendu"}>
        🎬 Créer la vidéo de l'épisode
      </Btn>

      <section className="flex flex-col gap-3">
        <h3 className="text-lg font-bold">Vidéos Miftâh</h3>
        {!jobs.length ? <p className="text-sm text-zinc-500">Aucune pour l'instant.</p> : null}
        {jobs.map((j) => (
          <div key={j.id} className="rounded-2xl border border-zinc-800 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <b>
                {j.request.series} · ép. {j.request.episode} · {j.request.title}
              </b>
              <span className={`rounded-full px-2 text-xs ${j.status === "terminé" ? "bg-green-600" : j.status === "erreur" ? "bg-red-600" : "bg-amber-600"}`}>{j.status}</span>
              <span className="flex-1" />
              {j.status === "terminé" ? (
                <Btn onClick={() => call(`/api/equipe/queue/${j.id}`, { method: "POST" }).then(() => notify("Envoyée à l'équipe : onglet 🤝 Équipe, à valider.")).catch((e) => notify(e.message))}>Envoyer à l'équipe</Btn>
              ) : null}
              <Btn onClick={() => { setF({ ...START, ...j.request, fond: j.request.fond ?? "auto", voice: j.request.voice === "grand-pere" || j.request.voice === "grand-pere-doux" ? "naturelle" : j.request.voice, imports: j.request.imports ?? {}, subject: f.subject }); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Reprendre ce texte</Btn>
              <Btn tone="stop" disabled={j.status === "en cours"} onClick={() => confirm("Supprimer cette vidéo de la liste ?") && call(`/api/miftah/jobs/${j.id}`, { method: "DELETE" }).then(() => setJobs((x) => x.filter((y) => y.id !== j.id))).catch((e) => notify(e.message))}>
                Supprimer
              </Btn>
            </div>
            {j.status !== "terminé" ? (
              <div className="mt-2">
                <div className="h-2 overflow-hidden rounded bg-zinc-800">
                  <div className="h-2 bg-green-500" style={{ width: `${Math.round(j.progress * 100)}%` }} />
                </div>
                <p className="mt-1 text-xs text-zinc-400">{j.error ? "Erreur : " + j.error : j.step}</p>
              </div>
            ) : null}
            {j.video ? (
              <div className="mt-3 grid gap-3 sm:grid-cols-[260px_1fr]">
                <video src={`/renders/${j.video}`} controls className="w-full rounded-lg" poster={j.cover ? `/renders/${j.cover}` : undefined} />
                <div className="flex flex-col gap-2 text-sm">
                  <div className="flex flex-wrap gap-2">
                    <a className="rounded-lg bg-green-500 px-3 py-2 font-semibold text-black" href={`/renders/${j.video}`} download>
                      Télécharger la vidéo
                    </a>
                    {j.cover ? (
                      <a className="rounded-lg border border-zinc-700 px-3 py-2" href={`/renders/${j.cover}`} download>
                        Télécharger la couverture
                      </a>
                    ) : null}
                    <Btn onClick={() => navigator.clipboard.writeText(j.description ?? "").then(() => notify("Description copiée"))}>Copier la description</Btn>
                  </div>
                  {j.exportedTo ? <p className="text-xs text-green-300">Rangée dans {j.exportedTo}</p> : null}
                  <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-zinc-900 p-2 text-xs">{j.description}</pre>
                </div>
              </div>
            ) : null}
            <details className="mt-2 text-xs text-zinc-500">
              <summary>Journal et sources des images</summary>
              <pre className="whitespace-pre-wrap">{[...(j.log ?? []), "", ...(j.credits ?? [])].join("\n")}</pre>
            </details>
          </div>
        ))}
      </section>
    </div>
  );
};
